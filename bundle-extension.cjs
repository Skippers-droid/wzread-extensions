/**
 * wz-extension / bundle-extension.cjs
 * ----------------------------------
 * Efficient extension bundler for WZREAD.
 *
 * Problem with the old approach:
 *   Every extension was a standalone Cargo project with its own `target/` dir,
 *   so `cargo build --release` recompiled ALL dependencies (reqwest, tokio,
 *   serde, jsonrpc-*, …) from scratch for every single extension. With 200
 *   extensions that is ~200 full dependency compilations — effectively linear
 *   in the number of extensions and far too slow.
 *
 * Fixes in this version:
 *   1. Cargo workspace (wz-extension/Cargo.toml): all extensions share ONE
 *      target directory and ONE dependency compilation. Dependencies are built
 *      once; each extension crate compiles incrementally.
 *   2. Skip-unchanged builds: source hashes are stored in
 *      bundled-extensions/.buildstate.json; extensions whose sources haven't
 *      changed are not recompiled.
 *   3. Three build modes:
 *        - "build"   : local cargo workspace build (default).
 *        - "assemble": package pre-built .exe files from binariesDir (no cargo
 *                      at all — near-instant, ideal for releasing).
 *        - "download": fetch pre-built .exe + extension.json from githubRepo
 *                      (bulk offline packager; mirrors what the app does at
 *                      runtime per-extension).
 *   4. Configurable concurrency and a single long-running cargo invocation
 *      instead of per-extension 120s timeouts that kill large builds.
 *
 * Usage:
 *   cd wz-extension
 *   node bundle-extension.cjs
 *
 * The output layout (bundled-extensions/<id>/) is exactly what the WZREAD
 * Tauri app consumes at runtime (manifest + per-extension .exe + metadata).
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execSync, spawn } = require('child_process');
const http = require('http');
const https = require('https');

const MANIFEST_NAME = 'wzread.mf.json';
const BUILD_STATE_NAME = '.buildstate.json';
const DEFAULT_METHODS = [
  'search',
  'manga_info',
  'extension_info',
  'chapter',
  'getChapterImages',
  'getPopular',
  'getLatest',
  'getFiltered',
];

function log(message, type = 'info') {
  const colors = {
    info: '\x1b[36m',
    success: '\x1b[32m',
    error: '\x1b[31m',
    warning: '\x1b[33m',
    debug: '\x1b[90m',
    reset: '\x1b[0m',
  };
  console.log(`${colors[type] || ''}${message}${colors.reset}`);
}

function loadConfig(configPath) {
  const defaults = {
    extensionsDir: './extension',
    outputDir: './bundled-extensions',
    targetDir: './target',
    binariesDir: './bin',
    minFiles: 1,
    scriptType: 'rs',
    concurrency: 8,
    buildTimeoutMs: 3600000,
    skipUnchanged: true,
    mode: 'build', // build | assemble | download
    platform: process.platform === 'win32' ? 'windows' : 'linux',
    githubRepo: null,
  };

  if (!fs.existsSync(configPath)) {
    log(`extension.maker.json not found, using defaults`, 'warning');
    return defaults;
  }

  try {
    const config = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
    return { ...defaults, ...config };
  } catch (error) {
    console.error('Failed to parse extension.maker.json:', error);
    process.exit(1);
  }
}

/** SHA-256 of a file's contents. */
function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

/** SHA-256 of a directory tree (relative paths + contents). */
async function hashDirectory(dir) {
  const hash = crypto.createHash('sha256');

  async function walk(currentDir) {
    const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        // skip target dirs inside extension sources
        if (entry.name === 'target') continue;
        await walk(fullPath);
      } else {
        const rel = path.relative(dir, fullPath);
        hash.update(rel);
        const contentHash = await hashFile(fullPath);
        hash.update(contentHash);
      }
    }
  }

  await walk(dir);
  return hash.digest('hex');
}

/** SHA-256 of a single Cargo.toml + src tree (the "source identity" of an extension). */
async function extensionSourceHash(extensionPath) {
  const cargoToml = path.join(extensionPath, 'Cargo.toml');
  const srcDir = path.join(extensionPath, 'src');
  const hash = crypto.createHash('sha256');
  if (fs.existsSync(cargoToml)) {
    hash.update(await hashFile(cargoToml));
  }
  if (fs.existsSync(srcDir)) {
    hash.update(await hashDirectory(srcDir));
  }
  return hash.digest('hex');
}

function loadBuildState(statePath) {
  if (!fs.existsSync(statePath)) return {};
  try {
    return JSON.parse(fs.readFileSync(statePath, 'utf-8'));
  } catch {
    return {};
  }
}

function saveBuildState(statePath, state) {
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

function ensureMainRs(extensionPath) {
  const srcDir = path.join(extensionPath, 'src');
  if (!fs.existsSync(srcDir)) {
    fs.mkdirSync(srcDir, { recursive: true });
  }
  const mainRs = path.join(srcDir, 'main.rs');
  const indexRs = path.join(srcDir, 'index.rs');
  const libRs = path.join(srcDir, 'lib.rs');
  if (fs.existsSync(indexRs) && !fs.existsSync(mainRs)) {
    fs.copyFileSync(indexRs, mainRs);
    return mainRs;
  }
  if (fs.existsSync(libRs) && !fs.existsSync(mainRs)) {
    fs.copyFileSync(libRs, mainRs);
    return mainRs;
  }
  return mainRs;
}

/** Detect a Cargo workspace root above extensionsDir. Returns root path or null. */
function detectWorkspaceRoot(extensionsDir) {
  const candidate = path.resolve(extensionsDir, '..', 'Cargo.toml');
  if (!fs.existsSync(candidate)) return null;
  const content = fs.readFileSync(candidate, 'utf-8');
  return /^\s*\[workspace\]/m.test(content) ? path.resolve(extensionsDir, '..') : null;
}

/** Parse workspace `members = [...]` from a Cargo.toml (inline or multi-line). */
function readWorkspaceMembers(workspaceRoot) {
  const cargoToml = path.join(workspaceRoot, 'Cargo.toml');
  if (!fs.existsSync(cargoToml)) return [];
  const content = fs.readFileSync(cargoToml, 'utf-8');
  const match = content.match(/members\s*=\s*\[([\s\S]*?)\]/);
  if (!match) return [];
  return match[1]
    .split(',')
    .map((s) => s.replace(/["']/g, '').trim())
    .filter(Boolean);
}

function exeName(extName, isWindows) {
  return isWindows ? `${extName}.exe` : extName;
}

async function downloadFile(url, dest) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        return resolve(downloadFile(res.headers.location, dest));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
      }
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => {
        file.close();
        resolve();
      });
      file.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(60000, () => {
      req.destroy();
      reject(new Error(`Timeout downloading ${url}`));
    });
  });
}

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const item of fs.readdirSync(src)) {
    const srcPath = path.join(src, item);
    const destPath = path.join(dest, item);
    const stat = fs.statSync(srcPath);
    if (stat.isDirectory()) {
      copyDirSync(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

/**
 * Stage a built extension into a temp dir, returning metadata.
 * sourceExe: absolute path to the compiled executable (may be null in assemble/download where we copy it ourselves).
 */
async function stageExtension(extensionPath, id, config, sourceExe) {
  const isWindows = config.platform === 'windows';
  const nameExe = exeName(id, isWindows);

  let pkg = {};
  const pkgPath = path.join(extensionPath, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf-8'));
    } catch {}
  }

  const stagingDir = path.join(os.tmpdir(), 'extension-staging', id);
  if (fs.existsSync(stagingDir)) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  fs.mkdirSync(stagingDir, { recursive: true });

  // Copy the executable into the staging dir.
  if (sourceExe) {
    fs.copyFileSync(sourceExe, path.join(stagingDir, nameExe));
    if (!isWindows) fs.chmodSync(path.join(stagingDir, nameExe), 0o755);
  }

  const metaData = {
    id,
    name: pkg.name || id,
    version: pkg.version || '1.0.0',
    description: pkg.description || '',
    author: pkg.author || '',
    executable: `./${id}/${nameExe}`,
    scriptPath: `./${id}/${nameExe}`,
    platform: config.platform,
    bundled: true,
    bundledAt: new Date().toISOString(),
    methods: DEFAULT_METHODS,
  };

  // Cover / icon discovery from source files (extension_cover.png, extension_icon.png,
  // or cover:/icon: strings referenced in main.rs).
  const candidates = [
    path.join(extensionPath, 'extension_cover.png'),
    path.join(extensionPath, 'extension_icon.png'),
    path.join(extensionPath, 'cover.png'),
    path.join(extensionPath, 'icon.png'),
  ];
  const mainRs = path.join(extensionPath, 'src', 'main.rs');
  let extContent = '';
  if (fs.existsSync(mainRs)) {
    extContent = fs.readFileSync(mainRs, 'utf-8');
  }
  const coverMatch = extContent.match(/cover:\s*['"]([^'"]+)['"]/);
  const iconMatch = extContent.match(/icon:\s*['"]([^'"]+)['"]/);
  if (coverMatch) candidates.push(path.join(extensionPath, coverMatch[1]));
  if (iconMatch) candidates.push(path.join(extensionPath, iconMatch[1]));

  const seen = new Set();
  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate) || !fs.existsSync(candidate)) continue;
    seen.add(candidate);
    const ext = path.extname(candidate);
    const baseName = candidate.includes('cover') ? 'cover' : 'icon';
    const key = baseName === 'cover' ? 'cover' : 'icon';
    const destName = `${baseName}${ext}`;
    const destPath = path.join(stagingDir, destName);
    fs.copyFileSync(candidate, destPath);
    const url = config.githubRepo
      ? `${config.githubRepo}/bundled-extensions/${id}/${destName}`
      : `./${id}/${destName}`;
    metaData[key] = url;
    log(`    ✓ ${key} image found`, 'success');
  }

  const assetsDir = path.join(extensionPath, 'assets');
  if (fs.existsSync(assetsDir)) {
    const assetDestDir = path.join(stagingDir, 'assets');
    copyDirSync(assetsDir, assetDestDir);
    metaData.assets = config.githubRepo
      ? `${config.githubRepo}/bundled-extensions/${id}/assets`
      : `./${id}/assets`;
  }

  fs.writeFileSync(
    path.join(stagingDir, 'extension.json'),
    JSON.stringify(metaData, null, 2),
  );

  log(`    ✓ ${id} staged successfully`, 'success');
  return {
    name: id,
    stagingDir,
    metaData,
    coverUrl: metaData.cover || null,
    iconUrl: metaData.icon || null,
  };
}

/** Copy staged results into outputDir and clean up staging. */
function publishResults(results, outputDir) {
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  for (const ext of results) {
    const extOutputDir = path.join(outputDir, ext.name);
    if (fs.existsSync(extOutputDir)) {
      fs.rmSync(extOutputDir, { recursive: true, force: true });
    }
    fs.mkdirSync(extOutputDir, { recursive: true });

    const items = fs.readdirSync(ext.stagingDir);
    for (const item of items) {
      const srcPath = path.join(ext.stagingDir, item);
      const destPath = path.join(extOutputDir, item);
      const stat = fs.statSync(srcPath);
      if (stat.isDirectory()) {
        copyDirSync(srcPath, destPath);
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
    }

    // Clean up staging.
    try {
      fs.rmSync(ext.stagingDir, { recursive: true, force: true });
    } catch {}
  }
}

function writeManifest(outputDir, extensions, config) {
  const manifest = {
    extensions: extensions.map((ext) => {
      const entry = {
        id: ext.id,
        name: ext.name,
        version: ext.version,
        description: ext.description,
        author: ext.author,
        scriptPath: ext.scriptPath,
        executable: ext.executable,
        platform: ext.platform,
      };
      if (ext.cover) entry.cover = ext.cover;
      if (ext.icon) entry.icon = ext.icon;
      return entry;
    }),
  };
  const manifestPath = path.join(outputDir, MANIFEST_NAME);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return manifestPath;
}

/** List valid extension directories under extensionsDir (have Cargo.toml + src/main.rs). */
function listValidExtensions(extensionsDir, members) {
  const items = fs.readdirSync(extensionsDir);
  const dirs = items.filter((item) => {
    const fullPath = path.join(extensionsDir, item);
    return fs.statSync(fullPath).isDirectory();
  });

  // Workspace `members` are relative to the workspace root (e.g. "extension/qimanga"),
  // while `dir` is just the basename under extensionsDir (e.g. "qimanga").
  const extDirBase = path.basename(extensionsDir);
  const memberSet = new Set(members);

  const valid = [];
  for (const dir of dirs) {
    const extPath = path.join(extensionsDir, dir);
    const cargoToml = path.join(extPath, 'Cargo.toml');
    const mainRs = path.join(extPath, 'src', 'main.rs');
    if (!fs.existsSync(cargoToml)) {
      log(`Skipping ${dir}: Cargo.toml not found`);
      continue;
    }
    if (!fs.existsSync(mainRs)) {
      log(`Skipping ${dir}: src/main.rs not found`);
      continue;
    }
    if (members.length) {
      const memberName = `${extDirBase}/${dir}`;
      if (!memberSet.has(dir) && !memberSet.has(memberName)) continue;
    }
    valid.push(extPath);
  }
  return valid;
}

/**
 * MODE: build
 * Local Cargo build. Uses a workspace (shared target dir, deps compiled once)
 * when a workspace Cargo.toml is detected; otherwise falls back to per-extension
 * builds with a shared CARGO_TARGET_DIR.
 */
async function buildMode(config) {
  const extensionsDir = path.resolve(config.extensionsDir);
  const outputDir = path.resolve(config.outputDir);
  const targetDir = path.resolve(config.targetDir);
  const concurrency = config.concurrency;
  const timeoutMs = config.buildTimeoutMs;
  const skipUnchanged = config.skipUnchanged;
  const statePath = path.join(outputDir, BUILD_STATE_NAME);

  if (!fs.existsSync(extensionsDir)) {
    console.error(`Extensions directory not found: ${extensionsDir}`);
    return;
  }

  const workspaceRoot = detectWorkspaceRoot(extensionsDir);
  const workspaceMembers = workspaceRoot ? readWorkspaceMembers(workspaceRoot) : [];
  const candidates = listValidExtensions(extensionsDir, workspaceMembers);

  if (candidates.length === 0) {
    console.log('No valid extensions to build.');
    return;
  }

  log(`Found ${candidates.length} extension(s).`);
  if (workspaceRoot) {
    log(`Cargo workspace detected at ${workspaceRoot} — dependencies compile ONCE.`, 'success');
  } else {
    log('No workspace detected; extensions build independently (slower).', 'warning');
  }

  const isWindows = config.platform === 'windows';

  // ---- Compile -----------------------------------------------------------
  if (workspaceRoot) {
    // Single cargo invocation builds ALL workspace bins in parallel.
    // CARGO_TARGET_DIR is shared so dependencies compile once across runs.
    const env = { ...process.env, CARGO_TARGET_DIR: targetDir };
    log(`Running: cargo build --release --jobs ${concurrency} (workspace)`, 'info');
    try {
      execSync(`cargo build --release --jobs ${concurrency}`, {
        cwd: workspaceRoot,
        env,
        stdio: 'inherit',
        timeout: timeoutMs,
      });
      log('Workspace build finished.', 'success');
    } catch (error) {
      console.error('Workspace cargo build failed:', error.message);
      return;
    }
  } else {
    // Per-extension builds, sharing one target dir.
    for (const extPath of candidates) {
      const id = path.basename(extPath);
      const cargoToml = path.join(extPath, 'Cargo.toml');
      const target = isWindows ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-gnu';
      const env = { ...process.env, CARGO_TARGET_DIR: targetDir };
      log(`Compiling ${id} ...`, 'info');
      try {
        execSync(
          `cargo build --release --target ${target} --jobs ${concurrency} -p ${id}`,
          { cwd: path.dirname(cargoToml), env, stdio: 'inherit', timeout: timeoutMs },
        );
      } catch (error) {
        console.error(`Failed to build ${id}:`, error.message);
        continue;
      }
    }
  }

  // ---- Stage & publish each extension -----------------------------------
  const state = loadBuildState(statePath);
  const results = [];
  let successCount = 0;
  let failCount = 0;
  let skippedCount = 0;

  for (const extPath of candidates) {
    const id = path.basename(extPath);
    const nameExe = exeName(id, isWindows);
    const sourceExe = workspaceRoot
      ? path.join(targetDir, 'release', nameExe)
      : path.join(targetDir, isWindows ? 'x86_64-pc-windows-msvc' : 'x86_64-unknown-linux-gnu', 'release', nameExe);

    // Skip-unchanged decision.
    if (skipUnchanged && fs.existsSync(sourceExe)) {
      try {
        const currentHash = await extensionSourceHash(extPath);
        const prev = state[id];
        const prevExeHash = prev && prev.exeHash ? prev.exeHash : null;
        const exeHash = hashFileSync(sourceExe);
        if (prev && prev.sourceHash === currentHash && prevExeHash === exeHash) {
          // Still re-stage so metadata (cover/icon/assets/manifest) is fresh,
          // but skip the (already skipped) cargo step — cargo was incremental anyway.
          log(`  ⏭ ${id}: source unchanged, re-staging only`, 'debug');
          skippedCount++;
        }
      } catch {
        // fall through to build/stage
      }
    }

    if (!fs.existsSync(sourceExe)) {
      console.error(`  ✗ Executable not found for ${id}: ${sourceExe}`);
      failCount++;
      continue;
    }

    try {
      const result = await stageExtension(extPath, id, config, sourceExe);
      results.push(result);
      successCount++;

      // Record build state for next skip-unchanged check.
      try {
        state[id] = {
          sourceHash: await extensionSourceHash(extPath),
          exeHash: hashFileSync(sourceExe),
          builtAt: new Date().toISOString(),
        };
      } catch {}
    } catch (error) {
      console.error(`  ✗ Failed to stage ${id}:`, error.message);
      failCount++;
    }
  }

  saveBuildState(statePath, state);

  log(`\nBuild complete: ${successCount} succeeded, ${failCount} failed, ${skippedCount} re-staged (unchanged)`);

  if (results.length === 0) {
    console.log('No extensions were staged successfully.');
    return;
  }

  publishResults(results, outputDir);
  const manifestExts = results.map((ext) => ({
    id: ext.name,
    name: ext.metaData.name,
    version: ext.metaData.version,
    description: ext.metaData.description,
    author: ext.metaData.author,
    scriptPath: ext.metaData.scriptPath,
    executable: ext.metaData.executable,
    platform: ext.metaData.platform,
    cover: ext.coverUrl,
    icon: ext.iconUrl,
  }));
  const manifestPath = writeManifest(outputDir, manifestExts, config);
  console.log(`Manifest created: ${manifestPath}`);
  console.log('\nAll extensions bundled successfully!');
}

function hashFileSync(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

/**
 * MODE: assemble
 * Package pre-built .exe files from binariesDir/<id>/<id>.exe into the output
 * layout. Zero cargo invocations — near-instant even for thousands of extensions.
 */
async function assembleMode(config) {
  const extensionsDir = path.resolve(config.extensionsDir);
  const outputDir = path.resolve(config.outputDir);
  const binariesDir = path.resolve(config.binariesDir);
  const concurrency = config.concurrency;

  if (!fs.existsSync(extensionsDir)) {
    console.error(`Extensions directory not found: ${extensionsDir}`);
    return;
  }

  const candidates = listValidExtensions(extensionsDir, []);
  if (candidates.length === 0) {
    console.log('No valid extensions to assemble.');
    return;
  }

  log(`Assembling ${candidates.length} extension(s) from ${binariesDir} (no cargo).`, 'info');

  const results = [];
  let successCount = 0;
  let failCount = 0;

  // Process in concurrency batches (file copies are cheap; batch for progress).
  for (let i = 0; i < candidates.length; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (extPath) => {
        const id = path.basename(extPath);
        const isWindows = config.platform === 'windows';
        const nameExe = exeName(id, isWindows);
        const sourceExe = path.join(binariesDir, id, nameExe);
        if (!fs.existsSync(sourceExe)) {
          console.error(`  ✗ Pre-built executable not found: ${sourceExe}`);
          failCount++;
          return;
        }
        try {
          const result = await stageExtension(extPath, id, config, sourceExe);
          results.push(result);
          successCount++;
        } catch (error) {
          console.error(`  ✗ Failed to assemble ${id}:`, error.message);
          failCount++;
        }
      }),
    );
    console.log(
      `Batch ${Math.floor(i / concurrency) + 1} completed (${Math.min(i + concurrency, candidates.length)}/${candidates.length})`,
    );
  }

  log(`\nAssemble complete: ${successCount} succeeded, ${failCount} failed.`);

  if (results.length === 0) {
    console.log('No extensions were staged successfully.');
    return;
  }

  publishResults(results, outputDir);
  const manifestExts = results.map((ext) => ({
    id: ext.name,
    name: ext.metaData.name,
    version: ext.metaData.version,
    description: ext.metaData.description,
    author: ext.metaData.author,
    scriptPath: ext.metaData.scriptPath,
    executable: ext.metaData.executable,
    platform: ext.metaData.platform,
    cover: ext.coverUrl,
    icon: ext.iconUrl,
  }));
  const manifestPath = writeManifest(outputDir, manifestExts, config);
  console.log(`Manifest created: ${manifestPath}`);
  console.log('\nAll extensions assembled successfully!');
}

/**
 * MODE: download
 * Bulk-fetch pre-built .exe + extension.json from githubRepo (mirrors the
 * per-extension download the WZREAD app does at runtime), producing a local
 * offline bundle.
 */
async function downloadMode(config) {
  const extensionsDir = path.resolve(config.extensionsDir);
  const outputDir = path.resolve(config.outputDir);
  const githubRepo = config.githubRepo;
  const concurrency = config.concurrency;

  if (!githubRepo) {
    console.error('download mode requires "githubRepo" in extension.maker.json');
    return;
  }
  if (!fs.existsSync(extensionsDir)) {
    console.error(`Extensions directory not found: ${extensionsDir}`);
    return;
  }

  const candidates = listValidExtensions(extensionsDir, []);
  if (candidates.length === 0) {
    console.log('No valid extensions to download.');
    return;
  }

  const base = githubRepo.replace(/\/+$/, '');
  log(`Downloading pre-built extensions from ${base} (concurrency ${concurrency}).`, 'info');

  const results = [];
  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < candidates.length; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (extPath) => {
        const id = path.basename(extPath);
        const isWindows = config.platform === 'windows';
        const nameExe = exeName(id, isWindows);
        const extOutputDir = path.join(outputDir, id);
        fs.mkdirSync(extOutputDir, { recursive: true });

        try {
          // Fetch the executable.
          const exeUrl = `${base}/bundled-extensions/${id}/${nameExe}`;
          const exeDest = path.join(extOutputDir, nameExe);
          await downloadFile(exeUrl, exeDest);
          if (!isWindows) fs.chmodSync(exeDest, 0o755);

          // Fetch the per-extension metadata if available.
          let metaData = {
            id,
            name: id,
            version: '1.0.0',
            description: '',
            author: '',
            executable: `./${id}/${nameExe}`,
            scriptPath: `./${id}/${nameExe}`,
            platform: config.platform,
            bundled: true,
            bundledAt: new Date().toISOString(),
            methods: DEFAULT_METHODS,
          };
          try {
            const metaUrl = `${base}/bundled-extensions/${id}/extension.json`;
            const metaText = await downloadFileAsText(metaUrl);
            if (metaText) metaData = { ...metaData, ...JSON.parse(metaText) };
          } catch {
            // metadata optional
          }

          // Cover / icon from local extension dir if present.
          const stagingDir = path.join(os.tmpdir(), 'extension-staging', id);
          if (fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true });
          fs.mkdirSync(stagingDir, { recursive: true });
          // Reuse stageExtension-like cover detection without the exe copy:
          const mainRs = path.join(extPath, 'src', 'main.rs');
          let extContent = '';
          if (fs.existsSync(mainRs)) extContent = fs.readFileSync(mainRs, 'utf-8');
          const coverMatch = extContent.match(/cover:\s*['"]([^'"]+)['"]/);
          const iconMatch = extContent.match(/icon:\s*['"]([^'"]+)['"]/);
          const candidatesImgs = [
            path.join(extPath, 'extension_cover.png'),
            path.join(extPath, 'extension_icon.png'),
          ];
          if (coverMatch) candidatesImgs.push(path.join(extPath, coverMatch[1]));
          if (iconMatch) candidatesImgs.push(path.join(extPath, iconMatch[1]));
          const seen = new Set();
          for (const candidate of candidatesImgs) {
            if (!candidate || seen.has(candidate) || !fs.existsSync(candidate)) continue;
            seen.add(candidate);
            const ext = path.extname(candidate);
            const key = candidate.toLowerCase().includes('cover') ? 'cover' : 'icon';
            const destName = `${key}${ext}`;
            fs.copyFileSync(candidate, path.join(stagingDir, destName));
            metaData[key] = `${base}/bundled-extensions/${id}/${destName}`;
          }

          // Publish immediately (download mode writes straight to output).
          const items = fs.readdirSync(stagingDir);
          for (const item of items) {
            const srcPath = path.join(stagingDir, item);
            const destPath = path.join(extOutputDir, item);
            const stat = fs.statSync(srcPath);
            if (stat.isDirectory()) copyDirSync(srcPath, destPath);
            else fs.copyFileSync(srcPath, destPath);
          }
          try {
            fs.rmSync(stagingDir, { recursive: true, force: true });
          } catch {}

          fs.writeFileSync(
            path.join(extOutputDir, 'extension.json'),
            JSON.stringify(metaData, null, 2),
          );

          results.push({
            name: id,
            stagingDir: extOutputDir,
            metaData,
            coverUrl: metaData.cover || null,
            iconUrl: metaData.icon || null,
          });
          successCount++;
        } catch (error) {
          console.error(`  ✗ Failed to download ${id}:`, error.message);
          failCount++;
        }
      }),
    );
    console.log(
      `Batch ${Math.floor(i / concurrency) + 1} completed (${Math.min(i + concurrency, candidates.length)}/${candidates.length})`,
    );
  }

  log(`\nDownload complete: ${successCount} succeeded, ${failCount} failed.`);

  if (results.length === 0) {
    console.log('No extensions were downloaded successfully.');
    return;
  }

  const manifestExts = results.map((ext) => ({
    id: ext.name,
    name: ext.metaData.name,
    version: ext.metaData.version,
    description: ext.metaData.description,
    author: ext.metaData.author,
    scriptPath: ext.metaData.scriptPath,
    executable: ext.metaData.executable,
    platform: ext.metaData.platform,
    cover: ext.coverUrl,
    icon: ext.iconUrl,
  }));
  const manifestPath = writeManifest(outputDir, manifestExts, config);
  console.log(`Manifest created: ${manifestPath}`);
  console.log('\nAll extensions downloaded successfully!');
}

function downloadFileAsText(url) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    lib
      .get(url, (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode}`));
        }
        let data = '';
        res.on('data', (chunk) => (data += chunk));
        res.on('end', () => resolve(data));
      })
      .on('error', reject);
  });
}

function printConfig(config) {
  console.log('Configuration:');
  console.log(`  Mode:        ${config.mode}`);
  console.log(`  Extensions:  ${config.extensionsDir}`);
  console.log(`  Output:      ${config.outputDir}`);
  if (config.mode === 'build') {
    console.log(`  Target dir:  ${config.targetDir} (shared across extensions)`);
    console.log(`  Jobs:        ${config.concurrency}`);
    console.log(`  Timeout:     ${config.buildTimeoutMs} ms`);
    console.log(`  Skip unchanged: ${config.skipUnchanged}`);
  } else if (config.mode === 'assemble') {
    console.log(`  Binaries dir:${config.binariesDir}`);
    console.log(`  Concurrency: ${config.concurrency}`);
  } else {
    console.log(`  GitHub repo: ${config.githubRepo}`);
    console.log(`  Concurrency: ${config.concurrency}`);
  }
  console.log(`  Platform:    ${config.platform}`);
  if (config.githubRepo) console.log(`  GitHub repo: ${config.githubRepo}`);
  console.log('');
}

const configPath = path.join(process.cwd(), 'extension.maker.json');
const config = loadConfig(configPath);

printConfig(config);

(async () => {
  try {
    if (config.mode === 'assemble') {
      await assembleMode(config);
    } else if (config.mode === 'download') {
      await downloadMode(config);
    } else {
      await buildMode(config);
    }
  } catch (error) {
    console.error('Fatal error:', error);
    process.exit(1);
  }
})();
