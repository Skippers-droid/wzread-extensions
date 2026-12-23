#!/usr/bin/env node
'use strict';

const { createInterface } = require('readline/promises');
const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

function parseArgs(argv) {
  const args = { id: null, script: null, timeoutMs: 120000, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--path') args.script = argv[++i];
    else if (a === '--timeout') args.timeoutMs = parseInt(argv[++i], 10) || args.timeoutMs;
    else if (!a.startsWith('-')) args.id = a;
  }
  return args;
}

function printHelp() {
  console.log([
    'Usage: node tester.cjs [extensionId] [--path <bundled.cjs>] [--timeout <ms>]',
    '',
    'Interactive tester: pick an extension, then pick a method and type its inputs.',
    'With no extensionId you get a list of bundled-extensions to choose from.',
  ].join('\n'));
}

/**
 * Loads a bundled .cjs in-process and calls it directly.
 *
 * Extensions no longer speak JSON-RPC over stdio — they export a client that
 * is invoked straight from JavaScript, the same way a browser worker does.
 */
class DirectClient {
  constructor(script, timeoutMs) {
    this.timeoutMs = timeoutMs;
    const mod = require(script);
    this.client = mod && (mod.default || mod.client || mod);
    if (!this.client || typeof this.client.call !== 'function') {
      throw new Error(`No extension client exported by ${script}`);
    }
  }

  async call(method, params) {
    let timer;
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`timeout after ${this.timeoutMs}ms waiting for ${method}`)),
        this.timeoutMs
      );
    });
    try {
      const result = await Promise.race([this.client.call(method, params || []), timeout]);
      return result === undefined ? null : result;
    } finally {
      clearTimeout(timer);
    }
  }

  close() {}
}

function summarize(value) {
  const text = JSON.stringify(value, (key, v) => {
    if (Array.isArray(v) && v.length > 3) return [...v.slice(0, 3), `... +${v.length - 3} more`];
    if (typeof v === 'string' && v.length > 300) return v.slice(0, 300) + '...';
    return v;
  }, 2);
  if (!text) return 'null';
  return text.length > 6000 ? text.slice(0, 6000) + '\n... (truncated)' : text;
}

const KIND_DIRS = ['comic', 'novel', 'anime'];

function bundledScriptFor(root, id) {
  if (id.includes('/')) {
    const [kind, extId] = id.split('/');
    const nested = path.join(root, 'bundled-extensions', kind, extId, 'index.cjs');
    if (fs.existsSync(nested)) return nested;
  }
  for (const kind of KIND_DIRS) {
    const nested = path.join(root, 'bundled-extensions', kind, id, 'index.cjs');
    if (fs.existsSync(nested)) return nested;
  }
  const dir = path.join(root, 'bundled-extensions', id);
  const indexCjs = path.join(dir, 'index.cjs');
  if (fs.existsSync(indexCjs)) return indexCjs;
  const direct = path.join(dir, `${id}.cjs`);
  if (fs.existsSync(direct)) return direct;
  if (fs.existsSync(dir)) {
    const cjs = fs.readdirSync(dir).find((n) => n.endsWith('.cjs'));
    if (cjs) return path.join(dir, cjs);
  }
  return indexCjs;
}

function listBundled(root) {
  const dir = path.join(root, 'bundled-extensions');
  if (!fs.existsSync(dir)) return [];
  const names = [];
  for (const kind of ['comic', 'novel', 'anime']) {
    const kindDir = path.join(dir, kind);
    if (!fs.existsSync(kindDir)) continue;
    for (const e of fs.readdirSync(kindDir, { withFileTypes: true })) {
      if (e.isDirectory()) names.push(`${kind}/${e.name}`);
    }
  }
  if (names.length === 0) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) names.push(e.name);
    }
  }
  return names.sort();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const root = __dirname;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const ask = async (question) => {
    const answer = await rl.question(question);
    return answer === undefined || answer === null ? '' : String(answer).trim();
  };

  const promptText = async (label, def) => {
    const v = await ask(`${label} [${def}]: `);
    return v || def;
  };
  const promptNumber = async (label, def) => {
    const v = await ask(`${label} [${def}]: `);
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? n : def;
  };
  const promptBool = async (label, def) => {
    const v = await ask(`${label} (y/n) [${def ? 'y' : 'n'}]: `);
    const low = v.toLowerCase();
    if (['y', 'yes', 'true', '1'].includes(low)) return true;
    if (['n', 'no', 'false', '0'].includes(low)) return false;
    return def;
  };

  let script = null;
  if (args.script) {
    script = path.resolve(process.cwd(), args.script);
  } else if (args.id) {
    script = bundledScriptFor(root, args.id);
  } else {
    const available = listBundled(root);
    if (available.length === 0) {
      console.log('No bundled extensions found under bundled-extensions/.');
      console.log('Build one first, or run with --path <file>.');
      rl.close();
      return;
    }
    console.log('Bundled extensions:');
    available.forEach((name, i) => console.log(`  ${i + 1}. ${name}`));
    const choice = await ask('Pick an extension (number, name, or path to .cjs): ');
    if (/^\d+$/.test(choice) && available[parseInt(choice, 10) - 1]) {
      script = bundledScriptFor(root, available[parseInt(choice, 10) - 1]);
    } else if (choice.endsWith('.cjs')) {
      script = path.resolve(process.cwd(), choice);
    } else if (choice) {
      script = bundledScriptFor(root, choice);
    }
  }

  if (!script || !fs.existsSync(script)) {
    console.log(`Bundled extension not found: ${script || '(none selected)'}`);
    const available = listBundled(root);
    if (available.length > 0) console.log(`Available: ${available.join(', ')}`);
    console.log('Build it first (node bundle-extension.cjs ...) or pass --path <file>.');
    rl.close();
    return;
  }

  const client = new DirectClient(script, args.timeoutMs);
  console.log(`\nConnected to ${script}`);
  try {
    const info = await client.call('extension_info', []);
    if (info && typeof info === 'object') {
      console.log(`${info.name || info.id || ''} v${info.version || '?'} kind=${info.kind || 'comic'}`);
    }
  } catch (err) {
    console.log(`extension_info probe failed (continuing): ${err.message}`);
  }

  const METHODS = [
    { name: 'extension_info', buildParams: async () => [] },
    {
      name: 'search',
      buildParams: async () => [
        await promptText('Query', 'solo'),
        UA,
      ],
    },
    {
      name: 'getPopular',
      buildParams: async () => [UA, await promptNumber('Page', 1), true],
    },
    {
      name: 'getLatest',
      buildParams: async () => [UA, await promptNumber('Page', 1), true],
    },
    {
      name: 'getPagination',
      buildParams: async () => [UA, await promptNumber('Page', 1), true],
    },
    {
      name: 'getFiltered',
      buildParams: async () => [
        await promptText('Filter', 'action'),
        UA,
        await promptNumber('Page', 1),
      ],
    },
    {
      name: 'manga_info',
      buildParams: async () => [
        await promptText('ID', ''),
      ],
    },
    {
      name: 'novel_info',
      buildParams: async () => [await promptText('ID', '')],
    },
    {
      name: 'get_chapter_data',
      buildParams: async () => [
        await promptText('ID', ''),
        await promptText('Chapter', '1'),
        await promptNumber('Page', 1),
        await promptNumber('Per page', 50),
      ],
    },
    {
      name: 'get_novel_chapter',
      buildParams: async () => [
        await promptText('ID', ''),
        await promptText('Chapter', '1'),
      ],
    },
    {
      name: 'get_episode_streams',
      buildParams: async () => [await promptText('ID', ''), await promptText('Episode', '1')],
    },
  ];

  while (true) {
    console.log('\nMethods:');
    METHODS.forEach((m, i) => console.log(`  ${i + 1}. ${m.name}`));
    console.log('  0. Exit');
    const choice = await ask('Pick a method: ');
    if (choice === '0' || choice.toLowerCase() === 'exit' || choice.toLowerCase() === 'quit') break;
    const method = METHODS[parseInt(choice, 10) - 1];
    if (!method) {
      console.log('Invalid choice.');
      continue;
    }
    const params = await method.buildParams();
    const started = Date.now();
    try {
      const result = await client.call(method.name, params);
      console.log(`\n${method.name}(${JSON.stringify(params)}) -> OK in ${Date.now() - started}ms`);
      console.log(summarize(result));
    } catch (err) {
      console.log(`\n${method.name}(${JSON.stringify(params)}) -> ERROR in ${Date.now() - started}ms: ${err.message}`);
    }
  }

  client.close();
  rl.close();
  console.log('Bye.');
}

main().catch((err) => {
  if (err && (err.code === 'ERR_USE_AFTER_CLOSE' || String(err.message || '').includes('closed'))) {
    console.log('\nInput closed, exiting.');
    process.exit(0);
  }
  console.error(`Fatal: ${err && err.message ? err.message : err}`);
  process.exit(2);
});
