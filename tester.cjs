#!/usr/bin/env node
'use strict';

const { createInterface } = require('readline/promises');
const fs = require('fs');
const path = require('path');

// ─────────────────────────────────────────────────────────────────────────────
// ANSI colors (no deps — works in every terminal)
// ─────────────────────────────────────────────────────────────────────────────
const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  italic: '\x1b[3m',
  underline: '\x1b[4m',
  black: '\x1b[30m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  gray: '\x1b[90m',
  bgBlack: '\x1b[40m',
  bgRed: '\x1b[41m',
  bgGreen: '\x1b[42m',
  bgYellow: '\x1b[43m',
  bgBlue: '\x1b[44m',
  bgMagenta: '\x1b[45m',
  bgCyan: '\x1b[46m',
  bgWhite: '\x1b[47m',
  hideCursor: '\x1b[?25l',
  showCursor: '\x1b[?25h',
  clearLine: '\x1b[2K',
  moveUp: (n) => `\x1b[${n}A`,
  clearScreen: '\x1b[2J\x1b[H',
};

const isTTY = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (str, code) => (isTTY ? code + str + C.reset : str);

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';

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
    `Usage: node tester.cjs [extensionId] [--path <bundled.cjs>] [--timeout <ms>]`,
    '',
    'Interactive tester: pick an extension, then pick a method and type its inputs.',
    'With no extensionId you get a list of bundled-extensions to choose from.',
    '',
    'Controls:',
    '  ↑↓  navigate   Enter  select / call   Ctrl+C  quit',
  ].join('\n'));
}

/**
 * Loads a bundled .cjs in-process and calls it directly.
 * Extensions export a client that is invoked straight from JavaScript.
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
        this.timeoutMs,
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
    if (typeof v === 'string' && v.length > 400) return v.slice(0, 400) + '...';
    return v;
  }, 2);
  if (!text) return 'null';
  return text.length > 8000 ? text.slice(0, 8000) + '\n... (truncated)' : text;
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

const METHODS = [
  { name: 'extension_info', buildParams: async () => [] },
  {
    name: 'search',
    buildParams: async () => [await askText('Query', 'solo'), UA],
  },
  {
    name: 'getPopular',
    buildParams: async () => [UA, await askNumber('Page', 1), true],
  },
  {
    name: 'getLatest',
    buildParams: async () => [UA, await askNumber('Page', 1), true],
  },
  {
    name: 'getPagination',
    buildParams: async () => [UA, await askNumber('Page', 1), true],
  },
  {
    name: 'getFiltered',
    buildParams: async () => [
      await askText('Filter', 'action'),
      UA,
      await askNumber('Page', 1),
    ],
  },
  {
    name: 'manga_info',
    buildParams: async () => [await askText('ID', '')],
  },
  {
    name: 'novel_info',
    buildParams: async () => [await askText('ID', '')],
  },
  {
    name: 'get_chapter_data',
    buildParams: async () => [
      await askText('ID', ''),
      await askText('Chapter', '1'),
      await askNumber('Page', 1),
      await askNumber('Per page', 50),
    ],
  },
  {
    name: 'get_novel_chapter',
    buildParams: async () => [await askText('ID', ''), await askText('Chapter', '1')],
  },
  {
    name: 'get_episode_streams',
    buildParams: async () => [await askText('ID', ''), await askText('Episode', '1')],
  },
];

// ── readline helpers (shared) ───────────────────────────────────────────────
let rl;
function initRL() {
  if (rl) return rl;
  rl = createInterface({ input: process.stdin, output: process.stdout });
  return rl;
}
function closeRL() {
  if (rl) { rl.close(); rl = null; }
}
async function askText(label, def) {
  const v = await ask(`${label} [${def}] `);
  return v || def;
}
async function askNumber(label, def) {
  const v = await ask(`${label} [${def}] `);
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}
async function ask(question) {
  const r = initRL();
  const answer = await r.question(question);
  return answer === undefined || answer === null ? '' : String(answer).trim();
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    printHelp();
    return;
  }

  const root = __dirname;

  if (isTTY) process.stdout.write(C.hideCursor);
  process.on('SIGINT', () => {
    if (isTTY) process.stdout.write(C.showCursor);
    closeRL();
    process.exit(0);
  });

  let script = null;
  if (args.script) {
    script = path.resolve(process.cwd(), args.script);
  } else if (args.id) {
    script = bundledScriptFor(root, args.id);
  } else {
    const available = listBundled(root);
    if (available.length === 0) {
      console.log('No bundled extensions found under bundled-extensions/.');
      console.log('Build one first (node bundle-extension.cjs) or pass --path <file>.');
      closeRL();
      return;
    }
    console.log(`\n${c('Bundled extensions', C.bold + C.cyan)}`);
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
    closeRL();
    return;
  }

  const client = new DirectClient(script, args.timeoutMs);
  console.log(`\n${c('Connected to', C.green)} ${script}`);
  try {
    const info = await client.call('extension_info', []);
    if (info && typeof info === 'object') {
      console.log(
        `${c(info.name || info.id || '', C.bold + C.white)} ` +
        `${c('v' + (info.version || '?'), C.gray)} ` +
        `${c('kind=' + (info.kind || 'comic'), C.gray)}`
      );
    }
  } catch (err) {
    console.log(`${c('extension_info probe failed (continuing):', C.red)} ${err.message}`);
  }

  while (true) {
    console.log(`\n${c('Methods', C.bold + C.cyan)}`);
    METHODS.forEach((m, i) => console.log(`  ${i + 1}. ${c(m.name, C.bold)}`));
    console.log(`  0. ${c('Exit', C.dim)}`);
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
      const elapsed = Date.now() - started;
      console.log(
        `\n${c(method.name, C.bold)}(${JSON.stringify(params)}) -> ${c('OK', C.green)} in ${elapsed}ms`
      );
      console.log(summarize(result));
    } catch (err) {
      const elapsed = Date.now() - started;
      console.log(
        `\n${c(method.name, C.bold)}(${JSON.stringify(params)}) -> ${c('ERROR', C.red)} in ${elapsed}ms: ${err.message}`
      );
    }
  }

  client.close();
  closeRL();
  console.log('Bye.');
}

main().catch((err) => {
  if (isTTY) process.stdout.write(C.showCursor);
  closeRL();
  if (err && (err.code === 'ERR_USE_AFTER_CLOSE' || String(err.message || '').includes('closed'))) {
    console.log('\nInput closed, exiting.');
    process.exit(0);
  }
  console.error(`Fatal: ${err && err.message ? err.message : err}`);
  process.exit(2);
});
