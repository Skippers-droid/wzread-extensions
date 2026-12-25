const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const http = require('http');
const https = require('https');

const KIND_DIRS = ['comic', 'novel', 'anime'];
const esbuild = require('esbuild');

const MANIFEST_NAME = 'wzread.mf.json';
const BUILD_STATE_NAME = '.buildstate.json';
const JS_NAME = '.cjs';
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
    concurrency: 8,
    buildTimeoutMs: 3600000,
    skipUnchanged: true,
    mode: 'build',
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

function extractExtensionVersion(extDir) {
  try {
    const indexTsPath = path.join(extDir, 'index.ts');
    if (!fs.existsSync(indexTsPath)) return '1.0.0';
    const src = fs.readFileSync(indexTsPath, 'utf-8');
    const match = src.match(/version:\s*['"]([^'"]+)['"]/);
    return match ? match[1] : '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function extractExtensionSite(extDir) {
  try {
    const indexTs = path.join(extDir, 'index.ts');
    if (!fs.existsSync(indexTs)) return '';
    const src = fs.readFileSync(indexTs, 'utf8');
    const match = src.match(/site:\s*['"]([^'"]+)['"]/);
    return match ? match[1] : '';
  } catch {
    return '';
  }
}

function extractExtensionSites(extDir) {
  try {
    const indexTs = path.join(extDir, 'index.ts');
    if (!fs.existsSync(indexTs)) return [];
    const src = fs.readFileSync(indexTs, 'utf8');
    const match = src.match(/sites:\s*\[([^\]]*)\]/);
    if (!match) return [];
    const inner = match[1];
    const sites = (inner.match(/['"]([^'"]+)['"]/g) || []).map((s) => s.slice(1, -1));
    return sites;
  } catch {
    return [];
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

function hashFileSync(filePath) {
  const hash = crypto.createHash('sha256');
  hash.update(fs.readFileSync(filePath));
  return hash.digest('hex');
}

async function extensionSourceHash(extensionPath, libHash = '') {
  const hash = crypto.createHash('sha256');
  const files = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) walk(full);
      else if (name.endsWith('.ts') && !name.endsWith('.d.ts')) files.push(full);
    }
  };
  if (fs.existsSync(extensionPath)) walk(extensionPath);
  files.sort();
  for (const file of files) hash.update(await hashFile(file));
  if (libHash) hash.update(libHash);
  return hash.digest('hex');
}

function loadBuildState(statePath) {
  if (!fs.existsSync(statePath)) return {};
  try { return JSON.parse(fs.readFileSync(statePath, 'utf-8')); } catch { return {}; }
}

function saveBuildState(statePath, state) {
  const stateDir = path.dirname(statePath);
  if (!fs.existsSync(stateDir)) fs.mkdirSync(stateDir, { recursive: true });
  fs.writeFileSync(statePath, JSON.stringify(state, null, 2));
}

function jsName() { return `index${JS_NAME}`; }

function kindOfExtDir(extensionsDir, extDir) {
  const rel = path.relative(path.resolve(extensionsDir), path.resolve(extDir));
  const first = rel.split(path.sep)[0];
  return KIND_DIRS.includes(first) ? first : 'comic';
}

async function bundleExtensionJs(extDir, id) {
  const entry = path.join(extDir, 'index.ts');
  if (!fs.existsSync(entry)) throw new Error(`Missing entry point: ${entry}`);

  const alias = {};
  const libIndex = path.join(__dirname, 'extension-lib', 'index.ts');
  const fetchShim = path.join(__dirname, 'extension-lib', 'node-fetch-shim.ts');
  if (fs.existsSync(libIndex)) alias['@extension-lib'] = libIndex;
  if (fs.existsSync(fetchShim)) alias['node-fetch'] = fetchShim;

  let result;
  try {
    result = await esbuild.build({
      entryPoints: [entry],
      bundle: true,
      write: false,
      format: 'cjs',
      platform: 'browser',
      target: 'es2020',
      minifySyntax: true,
      minifyWhitespace: true,
      conditions: ['browser'],
      legalComments: 'none',
      alias,
      logLevel: 'silent',
    });
  } catch (error) {
    const details = (error && error.errors ? error.errors : [])
      .map((e) =>
        `${e.location ? `${e.location.file}:${e.location.line}:${e.location.column}: ` : ''}${e.text}`
      )
      .join('\n');
    throw new Error(details || (error && error.message) || String(error));
  }

  const output = result.outputFiles[0];
  return output.text;
}

async function stageExtension(extDir, id, config, bundledJS, kind = 'comic') {
  const nameJS = jsName(id);
  const stagingDir = path.join(os.tmpdir(), 'extension-staging', `${kind}-${id}`);
  if (fs.existsSync(stagingDir)) fs.rmSync(stagingDir, { recursive: true, force: true });
  fs.mkdirSync(stagingDir, { recursive: true });

  if (bundledJS) {
    fs.writeFileSync(path.join(stagingDir, nameJS), bundledJS);
    fs.chmodSync(path.join(stagingDir, nameJS), 0o644);
  }

  const metaData = {
    id, name: id, version: extractExtensionVersion(extDir),
    bundled: true, bundledAt: new Date().toISOString(),
    kind,
  };

  const candidates = [
    path.join(extDir, 'extension_cover.png'),
    path.join(extDir, 'extension_icon.png'),
    path.join(extDir, 'cover.png'),
    path.join(extDir, 'icon.png'),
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
    const coverUrl = config.githubRepo
      ? `${config.githubRepo}/bundled-extensions/${kind}/${id}/${destName}`
      : `./${kind}/${id}/${destName}`;
    metaData[key] = coverUrl;
    log(`    ✓ ${key} image found`, 'success');
  }

  const site = extractExtensionSite(extDir);
  const sites = extractExtensionSites(extDir);
  if (site) metaData.site = site;
  if (sites.length) metaData.sites = sites;

  log(`    ✓ ${id} staged successfully`, 'success');
  return { name: id, kind, stagingDir, metaData, coverUrl: metaData.cover || null, iconUrl: metaData.icon || null };
}

function publishResults(results, outputDir) {
  if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir, { recursive: true });
  for (const ext of results) {
    if (ext.changed === false) {
      try { fs.rmSync(ext.stagingDir, { recursive: true, force: true }); } catch {}
      continue;
    }
    const extOutputDir = path.join(outputDir, ext.kind || 'comic', ext.name);
    if (fs.existsSync(extOutputDir)) fs.rmSync(extOutputDir, { recursive: true, force: true });
    fs.mkdirSync(extOutputDir, { recursive: true });
    const items = fs.readdirSync(ext.stagingDir);
    for (const item of items) {
      const srcPath = path.join(ext.stagingDir, item);
      const destPath = path.join(extOutputDir, item);
      const stat = fs.statSync(srcPath);
      if (stat.isDirectory()) copyDirSync(srcPath, destPath);
      else fs.copyFileSync(srcPath, destPath);
    }
    try { fs.rmSync(ext.stagingDir, { recursive: true, force: true }); } catch {}
  }
}

function copyDirSync(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const item of fs.readdirSync(src)) {
    const srcPath = path.join(src, item);
    const destPath = path.join(dest, item);
    const stat = fs.statSync(srcPath);
    if (stat.isDirectory()) copyDirSync(srcPath, destPath);
    else fs.copyFileSync(srcPath, destPath);
  }
}

function writeManifest(outputDir, extensions, config) {
  const manifest = {
    extensions: extensions.map((ext) => {
      return {
        id: ext.id, name: ext.name, version: ext.version,
        description: ext.description,
        author: ext.author,
        kind: ext.kind ?? 'comic',
        scriptPath: `${ext.kind ?? 'comic'}/${ext.id}/index.cjs`,
        ...(ext.site ? { site: ext.site } : {}),
        ...(ext.sites && ext.sites.length ? { sites: ext.sites } : {}),
        ...(ext.icon ? { icon: ext.icon } : {}),
      };
    }),
  };
  const manifestPath = path.join(outputDir, MANIFEST_NAME);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  return manifestPath;
}

function listValidExtensions(extensionsDir, members) {
  const memberSet = new Set(members);
  const valid = [];
  const consider = (extDir, dir, kind) => {
    const indexTs = path.join(extDir, 'index.ts');
    if (!fs.existsSync(indexTs)) { log(`Skipping ${kind}/${dir}: index.ts not found`); return; }
    if (members && members.length) {
      const memberName = `${kind}/${dir}`;
      if (!memberSet.has(dir) && !memberSet.has(memberName)) return;
    }
    valid.push(extDir);
  };

  for (const kind of KIND_DIRS) {
    const kindDir = path.join(extensionsDir, kind);
    if (!fs.existsSync(kindDir)) continue;
    const dirs = fs.readdirSync(kindDir).filter((item) => fs.statSync(path.join(kindDir, item)).isDirectory());
    for (const dir of dirs) consider(path.join(kindDir, dir), dir, kind);
  }

  if (valid.length === 0 && fs.existsSync(extensionsDir)) {
    const dirs = fs.readdirSync(extensionsDir).filter((item) => fs.statSync(path.join(extensionsDir, item)).isDirectory() && !KIND_DIRS.includes(item));
    for (const dir of dirs) consider(path.join(extensionsDir, dir), dir, 'comic');
  }
  return valid;
}

async function buildMode(config) {
  const extensionsDir = path.resolve(config.extensionsDir);
  const outputDir = path.resolve(config.outputDir);
  const concurrency = config.concurrency;
  const timeoutMs = config.buildTimeoutMs;
  const skipUnchanged = config.skipUnchanged;
  const statePath = path.join(outputDir, BUILD_STATE_NAME);

  if (!fs.existsSync(extensionsDir)) { console.error(`Extensions directory not found: ${extensionsDir}`); return; }

  // Parse command line arguments for specific extensions to build
// Format: node bundle-extension.cjs [extension_id1] [extension_id2] ...
// If no arguments specified, build all extensions
const buildArgs = process.argv.slice(2);
const buildSpecific = buildArgs.length > 0 ? buildArgs : null;

const candidates = listValidExtensions(extensionsDir, buildSpecific);
  if (candidates.length === 0) { console.log('No valid extensions to build.'); return; }

log(`Found ${candidates.length} extension(s).`);
  log('Bundling TypeScript + @extension-lib + npm deps (cheerio) with esbuild...', 'success');

  const extLibDir = path.resolve(path.join(extensionsDir, '..', 'extension-lib'));

  let libHash = '';
  if (fs.existsSync(extLibDir)) {
    const lh = crypto.createHash('sha256');
    const libFiles = fs.readdirSync(extLibDir).filter((n) => n.endsWith('.ts')).sort();
    for (const n of libFiles) lh.update(await hashFile(path.join(extLibDir, n)));
    const pkgPath = path.join(__dirname, 'package.json');
    if (fs.existsSync(pkgPath)) lh.update(await hashFile(pkgPath));
    libHash = lh.digest('hex');
  }

  const state = loadBuildState(statePath);
  const results = [];
  let successCount = 0, failCount = 0, skippedCount = 0;

  const semaphore = (n) => {
    let running = 0;
    const queue = [];
    const release = () => {
      running--;
      if (queue.length) queue.shift()();
    };
    const acquire = (fn) => {
      return new Promise((resolve) => {
        if (running < n) {
          running++;
          fn().then(resolve, resolve).then(release);
        } else {
          queue.push(() => {
            running++;
            fn().then(resolve, resolve).then(release);
          });
        }
      });
    };
    return acquire;
  };

  const runConcurrent = semaphore(concurrency);

  await Promise.all(candidates.map(async (extDir) => {
    await runConcurrent(async () => {
      const id = path.basename(extDir);
      const kind = kindOfExtDir(extensionsDir, extDir);
      const stateKey = `${kind}/${id}`;
      const nameJS = jsName(id);

      if (skipUnchanged) {
        try {
          const currentHash = await extensionSourceHash(extDir, libHash);
          const prev = state[stateKey];
          if (prev && prev.sourceHash === currentHash) {
            const jsPath = path.join(outputDir, kind, id, nameJS);
            if (fs.existsSync(jsPath)) {
              log(`  ⏭ ${id}: source unchanged, re-staging only`, 'debug');
              skippedCount++;
              const existingJS = fs.readFileSync(jsPath, 'utf-8');
              const result = await stageExtension(extDir, id, config, existingJS, kind);
              result.changed = false;
              results.push(result); successCount++;
              return;
            }
          }
        } catch {}
      }

      try {
        const bundledJS = await bundleExtensionJs(extDir, id);

        const stagingDir = path.join(os.tmpdir(), 'extension-build', id);
        fs.mkdirSync(stagingDir, { recursive: true });
        try {
          const jsOutput = path.join(stagingDir, nameJS);
          fs.writeFileSync(jsOutput, bundledJS);

          const result = await stageExtension(extDir, id, config, bundledJS, kind);
          result.changed = true;
          results.push(result); successCount++;

          try { state[stateKey] = { sourceHash: await extensionSourceHash(extDir, libHash), jsHash: await hashFileSync(jsOutput), builtAt: new Date().toISOString() }; } catch {}
          try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
        } catch (error) {
          console.error(`  ✗ Failed to bundle ${id}:`, error.message);
          failCount++;
          try { fs.rmSync(stagingDir, { recursive: true, force: true }); } catch {}
        }
      } catch (error) {
        console.error(`  ✗ Bundling failed for ${id}:`, error.message);
        failCount++;
      }
    });
  }));

  saveBuildState(statePath, state);
  log(`\nBuild complete: ${successCount} succeeded, ${failCount} failed, ${skippedCount} re-staged (unchanged)`);
  if (results.length === 0) { console.log('No extensions were staged successfully.'); return; }

  publishResults(results, outputDir);
  const manifestExts = results.map((ext) => {
    const meta = ext.metaData || {};
    return {
      id: ext.name, name: ext.name, version: ext.version,
      description: ext.description,
      author: ext.author,
      kind: ext.kind ?? 'comic',
      scriptPath: `${ext.kind ?? 'comic'}/${ext.id}/index.cjs`,
      ...(meta.site ? { site: meta.site } : {}),
      ...(meta.sites && meta.sites.length ? { sites: meta.sites } : {}),
      cover: ext.metaData.cover, icon: ext.metaData.icon,
    };
  });
  const manifestPath = writeManifest(outputDir, manifestExts, config);
  console.log(`Manifest created: ${manifestPath}`);
  console.log('\nAll extensions bundled successfully!');
}

async function assembleMode(config) {
  const extensionsDir = path.resolve(config.extensionsDir);
  const outputDir = path.resolve(config.outputDir);
  const binariesDir = path.resolve(config.binariesDir);
  const concurrency = config.concurrency;
  if (!fs.existsSync(extensionsDir)) { console.error(`Extensions directory not found: ${extensionsDir}`); return; }
  const candidates = listValidExtensions(extensionsDir, []);
  if (candidates.length === 0) { console.log('No valid extensions to assemble.'); return; }
  log(`Assembling ${candidates.length} extension(s) from ${binariesDir} (no bundling).`, 'info');
  const results = [];
  let successCount = 0, failCount = 0;
  for (let i = 0; i < candidates.length; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    await Promise.all(batch.map(async (extDir) => {
      const id = path.basename(extDir);
      const kind = kindOfExtDir(extensionsDir, extDir);
      const nameJS = jsName(id);
      const sourceJS = path.join(binariesDir, kind, id, nameJS);
      if (!fs.existsSync(sourceJS)) { console.error(`  ✗ Pre-built JS not found: ${sourceJS}`); failCount++; return; }
      try { const result = await stageExtension(extDir, id, config, sourceJS, kind); results.push(result); successCount++; }
      catch (error) { console.error(`  ✗ Failed to assemble ${id}:`, error.message); failCount++; }
    }));
    console.log(`Batch ${Math.floor(i / concurrency) + 1} completed (${Math.min(i + concurrency, candidates.length)}/${candidates.length})`);
  }
  log(`\nAssemble complete: ${successCount} succeeded, ${failCount} failed.`);
  if (results.length === 0) { console.log('No extensions were staged successfully.'); return; }
  publishResults(results, outputDir);
  const manifestExts = results.map((ext) => {
    const meta = ext.metaData || {};
    return {
      id: ext.name, name: ext.name, version: ext.version,
      description: ext.description,
      author: ext.author,
      kind: ext.kind ?? 'comic',
      scriptPath: `${ext.kind ?? 'comic'}/${ext.id}/index.cjs`,
      ...(meta.site ? { site: meta.site } : {}),
      ...(meta.sites && meta.sites.length ? { sites: meta.sites } : {}),
      cover: ext.metaData.cover, icon: ext.metaData.icon,
    };
  });
  const manifestPath = writeManifest(outputDir, manifestExts, config);
  console.log(`Manifest created: ${manifestPath}`);
  console.log('\nAll extensions assembled successfully!');
}

async function downloadMode(config) {
  const extensionsDir = path.resolve(config.extensionsDir);
  const outputDir = path.resolve(config.outputDir);
  const githubRepo = config.githubRepo;
  const concurrency = config.concurrency;
  if (!githubRepo) { console.error('download mode requires "githubRepo" in extension.maker.json'); return; }
  if (!fs.existsSync(extensionsDir)) { console.error(`Extensions directory not found: ${extensionsDir}`); return; }
  const candidates = listValidExtensions(extensionsDir, []);
  if (candidates.length === 0) { console.log('No valid extensions to download.'); return; }
  const base = githubRepo.replace(/\/+$/, '');
  log(`Downloading pre-built extensions from ${base} (concurrency ${concurrency}).`, 'info');
  const results = [];
  let successCount = 0, failCount = 0;
  for (let i = 0; i < candidates.length; i += concurrency) {
    const batch = candidates.slice(i, i + concurrency);
    await Promise.all(batch.map(async (extDir) => {
      const id = path.basename(extDir);
      const kind = kindOfExtDir(extensionsDir, extDir);
      const nameJS = jsName(id);
      const extOutputDir = path.join(outputDir, kind, id);
      fs.mkdirSync(extOutputDir, { recursive: true });
      try {
        const exeUrl = `${base}/bundled-extensions/${kind}/${id}/${nameJS}`;
        const exeDest = path.join(extOutputDir, nameJS);
        await downloadFile(exeUrl, exeDest);
        let metaData = { id, name: id, version: extractExtensionVersion(extDir), bundled: true,
          bundledAt: new Date().toISOString(), kind, methods: DEFAULT_METHODS };
        results.push({ name: id, kind, stagingDir: extOutputDir, metaData, coverUrl: metaData.cover || null, iconUrl: metaData.icon || null });
        successCount++;
      } catch (error) { console.error(`  ✗ Failed to download ${id}:`, error.message); failCount++; }
    }));
    console.log(`Batch ${Math.floor(i / concurrency) + 1} completed (${Math.min(i + concurrency, candidates.length)}/${candidates.length})`);
  }
  log(`\nDownload complete: ${successCount} succeeded, ${failCount} failed.`);
  if (results.length === 0) { console.log('No extensions were downloaded successfully.'); return; }
  const manifestExts = results.map((ext) => ({
    id: ext.name, name: ext.metaData.name, version: ext.metaData.version,
    description: ext.metaData.description, author: ext.metaData.author,
    cover: ext.coverUrl, icon: ext.iconUrl,
    kind: ext.metaData.kind ?? ext.kind ?? 'comic',
  }));
  const manifestPath = writeManifest(outputDir, manifestExts, config);
  console.log(`Manifest created: ${manifestPath}`);
  console.log('\nAll extensions downloaded successfully!');
}

function downloadFile(url, dest) {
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
      file.on('finish', () => { file.close(); resolve(); });
      file.on('error', reject);
    });
    req.on('error', reject);
    req.setTimeout(60000, () => { req.destroy(); reject(new Error(`Timeout downloading ${url}`)); });
  });
}

const configPath = path.join(process.cwd(), 'extension.maker.json');
const config = loadConfig(configPath);

(async () => {
  try {
    if (config.mode === 'assemble') await assembleMode(config);
    else if (config.mode === 'download') await downloadMode(config);
    else await buildMode(config);
  } catch (error) { console.error('Fatal error:', error); process.exit(1); }
})();
