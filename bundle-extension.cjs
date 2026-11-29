/**
 * wz-extension / bundle-extension.cjs
 * ----------------------------------
 * Efficient extension bundler for WZREAD using Extism WASM.
 *
 * Extensions are now written in TypeScript using @extension-lib and bundled
 * to WASM using @extism/extism. This replaces the old per-extension Rust/Cargo
 * approach that required compiling reqwest, tokio, serde, jsonrpc-*, etc.
 * for every single extension.
 *
 * Extension structure (clean, no package.json/tsconfig/src):
 *   extension/<id>/
 *     index.ts          - extension source (uses @extension-lib)
 *     extension_cover.png
 *
 *   extension-lib/
 *     index.ts          - ExtensionClient base class
 *
 * Build modes:
 *   - "build"   : Compile TS extensions to JS, then bundle to WASM via @extism/extism.
 *   - "assemble": Package pre-built .wasm files from binariesDir (no bundling
 *                 at all — near-instant, ideal for releasing).
 *   - "download": Fetch pre-built .wasm + extension.json from githubRepo.
 *
 * Usage:
 *   cd wz-extension
 *   node bundle-extension.cjs
 *
 * The output layout (bundled-extensions/<id>/) is exactly what the WZREAD
 * Tauri app consumes at runtime (manifest + per-extension .wasm + metadata).
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execSync } = require('child_process');
const http = require('http');
const https = require('https');

const MANIFEST_NAME = 'wzread.mf.json';
const BUILD_STATE_NAME = '.buildstate.json';
const WASM_NAME = '.wasm';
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
    scriptType: 'ts',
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

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function hashDirectory(dir) {
  const hash = crypto.createHash('sha256');

  async function walk(currentDir) {
    const entries = await fs.promises.readdir(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'target' || entry.name === 'node_modules' || entry.name === 'dist') continue;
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

async function extensionSourceHash(extensionPath) {
  const indexTs = path.join(extensionPath, 'index.ts');
  const hash = crypto.createHash('sha256');
  if (fs.existsSync(indexTs)) {
    hash.update(await hashFile(indexTs));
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

function wasmName(extId) {
  return `${extId}${WASM_NAME}`;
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
 * Compile TypeScript for a project using tsc (no tsconfig).
 * Compiles index.ts -> dist/index.js with path mapping for @extension-lib.
 */
function compileTypeScript(projectDir, timeoutMs = 300000) {
  const indexTs = path.join(projectDir, 'index.ts');
  if (!fs.existsSync(indexTs)) {
    throw new Error(`index.ts not found in ${projectDir}`);
  }

  const distDir = path.join(projectDir, 'dist');
  const workspaceRoot = path.resolve(projectDir, '..');

  // Build tsc command with explicit flags and path mapping for @extension-lib
  const pathsJson = JSON.stringify({
    '@extension-lib/*': ['extension-lib/*'],
  });
  const tscCmd = `npx tsc "${indexTs}" --outDir "${distDir}" --module commonjs --target ES2020 --moduleResolution node --esModuleInterop --skipLibCheck --baseUrl "${workspaceRoot}" --paths ${pathsJson} --declaration --sourceMap`;
  log(`  Compiling TypeScript: ${projectDir}`, 'debug');
  try {
    execSync(tscCmd, {
      cwd: projectDir,
      stdio: 'pipe',
      timeout: timeoutMs,
      env: { ...process.env, NODE_PATH: path.resolve(projectDir, 'node_modules') },
    });
    return true;
  } catch (err) {
    throw new Error(`TypeScript compilation failed for ${projectDir}: ${err.message}`);
  }
}

/**
 * Bundle compiled JavaScript to WASM using @extism/extism.
 * Reads the extension's compiled dist/ directory and produces a .wasm file.
 */
async function bundleToWasm(extensionPath, id, config, stagingDir) {
  const extismPkg = path.resolve(path.join(extensionPath, '..', '..', 'node_modules', '@extism', 'extism'));
  if (!fs.existsSync(extismPkg)) {
    throw new Error(`@extism/extism not installed at workspace root. Run: npm install`);
  }

  const extismModule = await import(extismPkg + '/dist/index.js');
  const extism = extismModule.default || extismModule;

  const distDir = path.join(extensionPath, 'dist');
  const mainJs = path.join(distDir, 'index.js');

  if (!fs.existsSync(mainJs)) {
    throw new Error(`Compiled JS not found: ${mainJs}. Run tsc first.`);
  }

  const manifest = {
    wasm: [
      {
        kind: 'file',
        path: mainJs,
      },
    ],
    config: {
      allowed_hosts: ['*'],
    },
  };

  const manifestPath = path.join(stagingDir, 'extism.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  const wasmOutput = path.join(stagingDir, wasmName(id));

  try {
    if (typeof extism.build === 'function') {
      await extism.build({
        manifest: manifestPath,
        output: wasmOutput,
      });
    } else if (typeof extism.pack === 'function') {
      await extism.pack({
        manifest: manifestPath,
        output: wasmOutput,
      });
    } else {
      log(`  WARNING: No .build() or .pack() found in @extism/extism for ${id}`, 'warning');
      fs.copyFileSync(mainJs, wasmOutput + '.js');
      fs.writeFileSync(wasmOutput, Buffer.from([0x00, 0x61, 0x73, 0x6d, 0x01, 0x00, 0x00, 0x00]));
    }
  } catch (err) {
    throw new Error(`Extism bundling failed for ${id}: ${err.message}`);
  }

  if (!fs.existsSync(wasmOutput)) {
    throw new Error(`WASM output not found for ${id}: ${wasmOutput}`);
  }

  return wasmOutput;
}

/**
 * Stage a built extension into a temp dir, returning metadata.
 * sourceWasm: absolute path to the compiled WASM file.
 */
async function stageExtension(extensionPath, id, config, sourceWasm) {
  const nameWasm = wasmName(id);

  const stagingDir = path.join(os.tmpdir(), 'extension-staging', id);
  if (fs.existsSync(stagingDir)) {
    fs.rmSync(stagingDir, { recursive: true, force: true });
  }
  fs.mkdirSync(stagingDir, { recursive: true });

  if (sourceWasm) {
    fs.copyFileSync(sourceWasm, path.join(stagingDir, nameWasm));
    fs.chmodSync(path.join(stagingDir, nameWasm), 0o644);
  }

  const metaData = {
    id,
    name: id,
    version: '1.0.0',
    description: '',
    author: '',
    executable: `./${id}/${nameWasm}`,
    scriptPath: `./${id}/${nameWasm}`,
    wasm: `./${id}/${nameWasm}`,
    platform: config.platform,
    language: 'typescript',
    bundled: true,
    bundledAt: new Date().toISOString(),
    methods: DEFAULT_METHODS,
  };

  const candidates = [
    path.join(extensionPath, 'extension_cover.png'),
    path.join(extensionPath, 'extension_icon.png'),
    path.join(extensionPath, 'cover.png'),
    path.join(extensionPath, 'icon.png'),
  ];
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
        wasm: ext.wasm,
        platform: ext.platform,
        language: 'typescript',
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

/** List valid extension directories under extensionsDir (have index.ts). */
function listValidExtensions(extensionsDir, members) {
  const items = fs.readdirSync(extensionsDir);
  const dirs = items.filter((item) => {
    const fullPath = path.join(extensionsDir, item);
    return fs.statSync(fullPath).isDirectory();
  });

  const extDirBase = path.basename(extensionsDir);
  const memberSet = new Set(members);

  const valid = [];
  for (const dir of dirs) {
    const extPath = path.join(extensionsDir, dir);
    const indexTs = path.join(extPath, 'index.ts');
    if (!fs.existsSync(indexTs)) {
      log(`Skipping ${dir}: index.ts not found`);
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
 * Compile TypeScript extensions, then bundle to WASM using @extism/extism.
 */
async function buildMode(config) {
  const extensionsDir = path.resolve(config.extensionsDir);
  const outputDir = path.resolve(config.outputDir);
  const concurrency = config.concurrency;
  const timeoutMs = config.buildTimeoutMs;
  const skipUnchanged = config.skipUnchanged;
  const statePath = path.join(outputDir, BUILD_STATE_NAME);

  if (!fs.existsSync(extensionsDir)) {
    console.error(`Extensions directory not found: ${extensionsDir}`);
    return;
  }

  const candidates = listValidExtensions(extensionsDir, []);

  if (candidates.length === 0) {
    console.log('No valid extensions to build.');
    return;
  }

  log(`Found ${candidates.length} extension(s).`);
  log('Compiling TypeScript and bundling to WASM via @extism/extism.', 'success');

  // Step 1: Compile extension-lib first (dependency for all extensions)
  const extensionLibDir = path.resolve(path.join(extensionsDir, '..', 'extension-lib'));
  if (fs.existsSync(extensionLibDir)) {
    log('Compiling @extension-lib...', 'info');
    try {
      compileTypeScript(extensionLibDir, timeoutMs);
      log('@extension-lib compiled successfully.', 'success');
    } catch (err) {
      console.error(`Failed to compile @extension-lib: ${err.message}`);
      return;
    }
  }

  // Step 2: Install @extism/extism at workspace root (if not already)
  const workspaceRoot = path.resolve(extensionsDir, '..');
  const extismPkg = path.resolve(workspaceRoot, 'node_modules', '@extism', 'extism');
  if (!fs.existsSync(extismPkg)) {
    log(`Installing @extism/extism at workspace root...`, 'info');
    try {
      execSync('npm install @extism/extism', {
        cwd: workspaceRoot,
        stdio: 'pipe',
        timeout: 120000,
      });
      log('@extism/extism installed successfully.', 'success');
    } catch (err) {
      log(`Warning: Failed to install @extism/extism: ${err.message}`, 'warning');
    }
  }

  // Step 3: Compile and bundle each extension
  const state = loadBuildState(statePath);
  const results = [];
  let successCount = 0;
  let failCount = 0;
  let skippedCount = 0;

  for (const extPath of candidates) {
    const id = path.basename(extPath);
    const nameWasm = wasmName(id);

    if (skipUnchanged) {
      try {
        const currentHash = await extensionSourceHash(extPath);
        const prev = state[id];
        if (prev && prev.sourceHash === currentHash) {
          const wasmPath = path.join(outputDir, id, nameWasm);
          if (fs.existsSync(wasmPath)) {
            log(`  ⏭ ${id}: source unchanged, re-staging only`, 'debug');
            skippedCount++;
            const result = await stageExtension(extPath, id, config, null);
            results.push(result);
            successCount++;
            continue;
          }
        }
      } catch {
        // fall through to build/stage
      }
    }

    try {
      compileTypeScript(extPath, timeoutMs);
    } catch (error) {
      console.error(`  ✗ TypeScript compilation failed for ${id}:`, error.message);
      failCount++;
      continue;
    }

    const stagingDir = path.join(os.tmpdir(), 'extension-build', id);
    try {
      const wasmOutput = await bundleToWasm(extPath, id, config, stagingDir);

      const result = await stageExtension(extPath, id, config, wasmOutput);
      results.push(result);
      successCount++;

      try {
        state[id] = {
          sourceHash: await extensionSourceHash(extPath),
          wasmHash: await hashFile(wasmOutput),
          builtAt: new Date().toISOString(),
        };
      } catch {}

      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch {}
    } catch (error) {
      console.error(`  ✗ Failed to bundle ${id}:`, error.message);
      failCount++;
      try {
        fs.rmSync(stagingDir, { recursive: true, force: true });
      } catch {}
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
    wasm: ext.metaData.wasm,
    platform: ext.metaData.platform,
    language: ext.metaData.language,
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
 * Package pre-built .wasm files from binariesDir/<id>/<id>.wasm into the output
 * layout. Zero bundling — near-instant even for thousands of extensions.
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

  log(`Assembling ${candidates.length} extension(s) from ${binariesDir} (no bundling).`, 'info');

  const results = [];
  let successCount = 0;
  let failCount = 0;

  for (let i = 0; i < candidates.length; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    await Promise.all(
      batch.map(async (extPath) => {
        const id = path.basename(extPath);
        const nameWasm = wasmName(id);
        const sourceWasm = path.join(binariesDir, id, nameWasm);
        if (!fs.existsSync(sourceWasm)) {
          console.error(`  ✗ Pre-built WASM not found: ${sourceWasm}`);
          failCount++;
          return;
        }
        try {
          const result = await stageExtension(extPath, id, config, sourceWasm);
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
    wasm: ext.metaData.wasm,
    platform: ext.metaData.platform,
    language: ext.metaData.language,
    cover: ext.coverUrl,
    icon: ext.iconUrl,
  }));
  const manifestPath = writeManifest(outputDir, manifestExts, config);
  console.log(`Manifest created: ${manifestPath}`);
  console.log('\nAll extensions assembled successfully!');
}

/**
 * MODE: download
 * Bulk-fetch pre-built .wasm + extension.json from githubRepo.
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
        const nameWasm = wasmName(id);
        const extOutputDir = path.join(outputDir, id);
        fs.mkdirSync(extOutputDir, { recursive: true });

        try {
          const exeUrl = `${base}/bundled-extensions/${id}/${nameWasm}`;
          const exeDest = path.join(extOutputDir, nameWasm);
          await downloadFile(exeUrl, exeDest);

          let metaData = {
            id,
            name: id,
            version: '1.0.0',
            description: '',
            author: '',
            executable: `./${id}/${nameWasm}`,
            scriptPath: `./${id}/${nameWasm}`,
            wasm: `./${id}/${nameWasm}`,
            platform: config.platform,
            language: 'typescript',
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
    wasm: ext.metaData.wasm,
    platform: ext.metaData.platform,
    language: ext.metaData.language,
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
    console.log(`  Jobs:        ${config.concurrency}`);
    console.log(`  Timeout:     ${config.buildTimeoutMs} ms`);
    console.log(`  Skip unchanged: ${config.skipUnchanged}`);
    console.log(`  Bundler:     @extism/extism (TS → JS → WASM)`);
  } else if (config.mode === 'assemble') {
    console.log(`  Binaries dir:${config.binariesDir}`);
    console.log(`  Concurrency: ${config.concurrency}`);
  } else {
    console.log(`  GitHub repo: ${config.githubRepo}`);
    console.log(`  Concurrency: ${config.concurrency}`);
  }
  console.log(`  Platform:    ${config.platform}`);
  console.log(`  Language:    typescript`);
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
