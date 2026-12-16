const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const http = require('http');
const https = require('https');

const KIND_DIRS = ['comic', 'novel', 'anime'];

function kindOfExtDir(extensionsDir, extDir) {
  const rel = path.relative(path.resolve(extensionsDir), path.resolve(extDir));
  const first = rel.split(path.sep)[0];
  return KIND_DIRS.includes(first) ? first : 'comic';
}
const ts = require('typescript');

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

function hashFile(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

async function extensionSourceHash(extensionPath, libHash = '') {
  const indexTs = path.join(extensionPath, 'index.ts');
  const hash = crypto.createHash('sha256');
  if (fs.existsSync(indexTs)) hash.update(await hashFile(indexTs));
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

function compileExtensionLib(extLibDir) {
  const libTsPath = path.join(extLibDir, 'lib.ts');
  if (!fs.existsSync(libTsPath)) return '';
  const libSource = fs.readFileSync(libTsPath, 'utf-8');
  const libResult = ts.transpileModule(libSource, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      lib: ['ES2020', 'DOM'],
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true,
      declaration: false,
      sourceMap: false,
    },
    fileName: 'extension-lib/lib.ts',
    reportDiagnostics: true,
  });
  if (libResult.diagnostics && libResult.diagnostics.length > 0) {
    const errors = libResult.diagnostics.map(d => {
      const msg = ts.flattenDiagnosticMessageText(d.messageText, ' ');
      return `extension-lib/lib.ts(${d.start},${d.length}): error TS${d.code}: ${msg}`;
    }).join('\n');
    throw new Error(`extension-lib compilation errors:\n${errors}`);
  }
  const libJS = libResult.outputText +
    '\n// Expose extension-lib exports globally for bundled extensions\n' +
    'for (const _key of Object.keys(exports)) { globalThis[_key] = exports[_key]; }\n';

  const mrPath = path.join(extLibDir, 'mangareader.ts');
  const animePath = path.join(extLibDir, 'anime.ts');
  let mrJS = '';
  if (fs.existsSync(mrPath)) {
    const mrSource = fs.readFileSync(mrPath, 'utf-8');
    const { source: mrStripped } = stripInlineImports(mrSource, mrPath);
    const mrResult = ts.transpileModule(mrStripped, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        lib: ['ES2020', 'DOM'],
        strict: true,
        esModuleInterop: true,
        skipLibCheck: true,
        forceConsistentCasingInFileNames: true,
        declaration: false,
        sourceMap: false,
      },
      fileName: 'extension-lib/mangareader.ts',
      reportDiagnostics: true,
    });
    if (mrResult.diagnostics && mrResult.diagnostics.length > 0) {
      const errors = mrResult.diagnostics.map(d => {
        const msg = ts.flattenDiagnosticMessageText(d.messageText, ' ');
        return `extension-lib/mangareader.ts(${d.start},${d.length}): error TS${d.code}: ${msg}`;
      }).join('\n');
      throw new Error(`extension-lib/mangareader.ts compilation errors:\n${errors}`);
    }
    mrJS = '\n' + mrResult.outputText +
      '\n// Expose mangareader exports globally for bundled extensions\n' +
      'for (const _key of Object.keys(exports)) { globalThis[_key] = exports[_key]; }\n';
  }

  let animeJS = '';
  if (fs.existsSync(animePath)) {
    const animeSource = fs.readFileSync(animePath, 'utf-8');
    const { source: animeStripped } = stripInlineImports(animeSource, animePath);
    const animeResult = ts.transpileModule(animeStripped, {
      compilerOptions: {
        target: ts.ScriptTarget.ES2020,
        module: ts.ModuleKind.CommonJS,
        lib: ['ES2020', 'DOM'],
        strict: true,
        esModuleInterop: true,
        skipLibCheck: true,
        forceConsistentCasingInFileNames: true,
        declaration: false,
        sourceMap: false,
      },
      fileName: 'extension-lib/anime.ts',
      reportDiagnostics: true,
    });
    if (animeResult.diagnostics && animeResult.diagnostics.length > 0) {
      const errors = animeResult.diagnostics.map(d => {
        const msg = ts.flattenDiagnosticMessageText(d.messageText, ' ');
        return `extension-lib/anime.ts(${d.start},${d.length}): error TS${d.code}: ${msg}`;
      }).join('\n');
      throw new Error(`extension-lib/anime.ts compilation errors:\n${errors}`);
    }
    animeJS = '\n' + animeResult.outputText +
      '\n// Expose anime exports globally for bundled extensions\n' +
      'for (const _key of Object.keys(exports)) { globalThis[_key] = exports[_key]; }\n';
  }

  return libJS + mrJS + animeJS;
}

function stripInlineImports(source, fileName) {
  const sourceFile = ts.createSourceFile(fileName, source, ts.ScriptTarget.ES2020, true);

  const strippedImports = new Set();

  const transformerFactory = (context) => (node) => {
    if (ts.isImportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (ts.isStringLiteral(spec)) {
        const val = spec.text;
        if (val === '@extension-lib' ||
            /(?:^|\/)extension-lib(?:\/|$)/.test(val) ||
            val === './index' ||
            val === './lib' ||
            val === './mangareader' ||
            val === './anime' ||
            val.startsWith('extension-lib/') ||
            val === 'node-fetch') {
          strippedImports.add(val);
          return undefined; 
        }
      }
    }
    return ts.visitEachChild(node, transformerFactory(context), context);
  };

  const result = ts.transform(sourceFile, [transformerFactory]);
  const printer = ts.createPrinter({ newLine: ts.NewLineKind.LineFeed });
  const transformed = printer.printFile(result.transformed[0]);

  return { source: transformed, strippedImports };
}

function compileExtensionTs(extDir, filePath) {
  const source = fs.readFileSync(filePath, 'utf-8');
  const { source: strippedSource, strippedImports } = stripInlineImports(source, filePath);

  const workspaceRoot = path.resolve(extDir, '..');

  const result = ts.transpileModule(strippedSource, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.CommonJS,
      lib: ['ES2020', 'DOM'],
      strict: true,
      esModuleInterop: true,
      skipLibCheck: true,
      forceConsistentCasingInFileNames: true,
      declaration: false,
      sourceMap: false,
      baseUrl: workspaceRoot,
    },
    fileName: path.basename(filePath),
    reportDiagnostics: true,
  });

  if (result.diagnostics && result.diagnostics.length > 0) {
    const errors = result.diagnostics.map(d => {
      const msg = ts.flattenDiagnosticMessageText(d.messageText, ' ');
      return `${filePath}(${d.start},${d.length}): error TS${d.code}: ${msg}`;
    }).join('\n');
    throw new Error(`TypeScript compilation errors:\n${errors}`);
  }

  let extJS = result.outputText;
  return extJS;
}

function bundleExtensionJs(extDir, id, libJS) {
  const indexTsPath = path.join(extDir, 'index.ts');
  const extJS = compileExtensionTs(extDir, indexTsPath);
  return `// ===== @extension-lib =====\n${libJS}\n\n// ===== Extension: ${id} =====\n${extJS}`;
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
    extensions: extensions.map((ext) => ({
      id: ext.id, name: ext.name, version: ext.version,
      description: ext.description,
      author: ext.author,
      kind: ext.kind ?? 'comic',
      scriptPath: `${ext.kind ?? 'comic'}/${ext.id}/index.cjs`,
      ...(ext.icon ? { icon: ext.icon } : {}),
    })),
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
    if (members.length) {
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

  // Flat fallback for legacy layouts without kind folders.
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
  const candidates = listValidExtensions(extensionsDir, []);
  if (candidates.length === 0) { console.log('No valid extensions to build.'); return; }

  log(`Found ${candidates.length} extension(s).`);
  log('Compiling TypeScript to CJS JavaScript in memory (no dist output).', 'success');

  const extLibDir = path.resolve(path.join(extensionsDir, '..', 'extension-lib'));
  let libJS = '';
  if (fs.existsSync(extLibDir)) {
    log('Compiling @extension-lib...', 'info');
    try {
      libJS = compileExtensionLib(extLibDir);
      log('@extension-lib compiled successfully.', 'success');
    } catch (err) {
      console.error(`Failed to compile @extension-lib: ${err.message}`);
      return;
    }
  }

  let libHash = '';
  if (fs.existsSync(extLibDir)) {
    const lh = crypto.createHash('sha256');
    for (const n of ['lib.ts', 'mangareader.ts', 'anime.ts', 'index.ts']) {
      const p = path.join(extLibDir, n);
      if (fs.existsSync(p)) lh.update(await hashFile(p));
    }
    libHash = lh.digest('hex');
  }

  const state = loadBuildState(statePath);
  const results = [];
  let successCount = 0, failCount = 0, skippedCount = 0;

  for (const extDir of candidates) {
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
            continue;
          }
        }
      } catch {}
    }

    try {
      const bundledJS = bundleExtensionJs(extDir, id, libJS);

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
      console.error(`  ✗ TypeScript compilation failed for ${id}:`, error.message);
      failCount++;
    }
  }

  saveBuildState(statePath, state);
  log(`\nBuild complete: ${successCount} succeeded, ${failCount} failed, ${skippedCount} re-staged (unchanged)`);
  if (results.length === 0) { console.log('No extensions were staged successfully.'); return; }

  publishResults(results, outputDir);
  const manifestExts = results.map((ext) => ({
    id: ext.name, name: ext.metaData.name, version: ext.metaData.version,
    description: ext.metaData.description, author: ext.metaData.author,
    kind: ext.metaData.kind ?? ext.kind ?? 'comic',
    cover: ext.metaData.cover, icon: ext.metaData.icon,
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
  const manifestExts = results.map((ext) => ({
    id: ext.name, name: ext.metaData.name, version: ext.metaData.version,
    description: ext.metaData.description, author: ext.metaData.author,
    kind: ext.metaData.kind ?? ext.kind ?? 'comic',
    cover: ext.metaData.cover, icon: ext.metaData.icon,
  }));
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