#!/usr/bin/env node
'use strict';
/*
 * holdout-check.js — score the ENCRYPTED routing holdout set (HUMAN-ONLY tool).
 *
 * Reads scripts/evals/holdout.enc (AES-256-GCM envelope, scrypt N=2^15), runs every
 * case through routeA (lane-table matcher) and/or routeB (`npx -y skills find`),
 * and prints ONLY aggregates + opaque ids. It must never print prompt text,
 * greps, expected skill names, or candidate lists — a failure must not leak
 * case content through error messages either.
 *
 * Usage:
 *   node scripts/evals/holdout-check.js [--file <path>] [--route a|b|both]
 *   node scripts/evals/holdout-check.js --passphrase-env <VAR> ...   # TEST ONLY (see docs/HOLDOUT.md)
 *
 * Exit codes:
 *   0 = completed (any score)
 *   1 = harness error (missing file/registry/bad args)
 *   2 = decrypt/auth failure (wrong passphrase or corrupted file)
 *
 * ROUTE MECHANICS COPIED FROM Temp/opencode/battle/routing-bench.js — kept
 * independent on purpose (no require of Temp files).
 */

const { spawnSync, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { CFG, parseLaneRows, routeA: sharedRouteA } = require('../lib/registry');

// Real routing surface: AGENTS.md lane table + installed-skills.json registry
// (same sources routing-bench.js uses after its repoint).
const AGENTS = path.join(__dirname, '..', '..', 'AGENTS.md');
const REGISTRY = path.join(__dirname, '..', '..', 'installed-skills.json');
const DEFAULT_FILE = path.join(__dirname, 'holdout.enc');
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }; // N = 2^15
const MIN_PASS = 8;
const ROUTE_B_TIMEOUT_MS = 60000;
const DECRYPT_ERR = 'decrypt failed — wrong passphrase or corrupted file';

function usage() {
  process.stderr.write(
    'usage: node scripts/evals/holdout-check.js [--file <path>] [--route a|b|both] [--passphrase-env <VAR> (test only)]\n' +
    '  default file: scripts/evals/holdout.enc   default route: both\n' +
    '  exit 0 = completed, 1 = harness error, 2 = decrypt/auth failure\n'
  );
}

function dieHarness(msg) {
  process.stderr.write(`holdout: harness error: ${msg}\n`);
  process.exit(1);
}

/* ---------- CLI ---------- */
function parseArgs(argv) {
  const o = { file: DEFAULT_FILE, route: 'both', passEnv: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--file') {
      if (i + 1 >= argv.length) dieHarness('--file requires a path');
      o.file = argv[++i];
    } else if (a === '--route') {
      const v = argv[++i];
      if (v !== 'a' && v !== 'b' && v !== 'both') dieHarness('--route must be a, b, or both');
      o.route = v;
    } else if (a === '--passphrase-env') {
      if (i + 1 >= argv.length) dieHarness('--passphrase-env requires a var name');
      o.passEnv = argv[++i];
    } else if (a === '--help' || a === '-h') {
      usage();
      process.exit(0);
    } else {
      dieHarness(`unknown argument: ${a}`);
    }
  }
  return o;
}

/* ---------- hidden passphrase input (raw mode, no echo; same as holdout-init) ---------- */
function hiddenPrompt(question) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      let answered = false;
      rl.on('close', () => {
        // stdin EOF before a line arrived: reject instead of leaving a pending
        // promise (which would let the process exit 0 silently).
        if (!answered) reject(new Error('stdin closed before passphrase was read — use --passphrase-env <VAR> (test only) for automation'));
      });
      rl.question(question, (ans) => { answered = true; rl.close(); resolve(ans); });
      return;
    }
    const input = process.stdin;
    process.stdout.write(question);
    let buf = '';
    const wasRaw = !!input.isRaw;
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    const onData = (chunk) => {
      const clean = String(chunk).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
      for (const ch of clean) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(buf);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          process.stdout.write('\n');
          reject(new Error('interrupted'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') { buf = buf.slice(0, -1); continue; }
        if (ch === '\u001a' || ch === '\u0004') continue;
        buf += ch;
      }
    };
    function cleanup() {
      input.removeListener('data', onData);
      input.removeListener('end', onEnd);
      try { input.setRawMode(wasRaw); } catch (e) { /* ignore */ }
      input.pause();
    }
    function onEnd() {
      cleanup();
      reject(new Error('stdin closed before passphrase was read'));
    }
    input.on('data', onData);
    input.on('end', onEnd);
  });
}

async function readPassphrase(opts) {
  if (opts.passEnv) {
    const v = process.env[opts.passEnv];
    if (v === undefined || v === '') dieHarness(`env ${opts.passEnv} is not set (test-only escape hatch)`);
    if (v.length < MIN_PASS) dieHarness(`passphrase must be at least ${MIN_PASS} characters`);
    return v;
  }
  if (!process.stdin.isTTY) {
    dieHarness('no terminal available for passphrase prompt — set --passphrase-env <VAR> (test only)');
  }
  const p = await hiddenPrompt('passphrase: ');
  if (p.length < MIN_PASS) dieHarness(`passphrase must be at least ${MIN_PASS} characters`);
  return p;
}

/* ---------- registry + lane table + routeA (mirrors routing-bench.js) ----------
 * installed-skills.json names are the ONLY valid `expected` surface (checked at
 * init time by holdout-init); here the registry gates lane-table skill tokens.
 */
function loadRegistry() {
  let text;
  try {
    text = fs.readFileSync(REGISTRY, 'utf8');
  } catch (e) {
    dieHarness(`cannot read installed-skills registry (${e.code || e.message})`);
  }
  let names;
  try {
    names = JSON.parse(text).skills.names;
  } catch (e) {
    dieHarness(`installed-skills registry unreadable (${e.code || e.message})`);
  }
  if (!Array.isArray(names) || names.length === 0) dieHarness('installed-skills registry parsed to zero skills');
  return new Set(names);
}

// Lane table = the real routing surface (AGENTS.md auto-dispatch table).
// Parse rules copied from routing-bench.js: rows = lines starting "| " minus
// header/separator; signals = cells[0] split on "/".
// Skill tokens = comma-split entries of cells[1] + cells[3]: hyphenated entries
// Router A: uses shared scripts/lib/registry.js so holdout & routing-bench share one parser.
let laneRows = null;
function loadRouteA() {
  const registry = loadRegistry();
  let rows;
  try {
    rows = parseLaneRows(CFG, registry);
  } catch (e) {
    dieHarness(`cannot read AGENTS.md lane table (${e.code || e.message})`);
  }
  if (rows.length === 0) dieHarness('AGENTS.md lane table parsed to zero rows');
  laneRows = rows;
}

function routeA(greps) {
  if (!laneRows) loadRouteA();
  return sharedRouteA(laneRows, greps).skills;
}

/* ---------- routeB (copied from routing-bench.js) ---------- */
// cmd.exe-safe quoting for greps (defense in depth; holdout-init already
// rejects non-allowlist greps at authoring time). Keep only [A-Za-z0-9 .+_/-],
// collapse everything else to spaces, then quote. Empirically verified on
// cmd.exe /d /s /c: caret-escaping inside a quoted arg does NOT neutralize a
// `"` breakout, while sanitize-then-quote blocks execution for any input and
// is byte-identical for init-valid greps.
function shellArg(s) {
  return '"' + String(s).replace(/[^A-Za-z0-9 .+_/-]+/g, ' ').trim() + '"';
}

const NPX = (() => {
  try {
    if (process.platform === 'win32') {
      const r = spawnSync('where.exe', ['npx'], { encoding: 'utf8', windowsHide: true });
      if (r.status === 0 && r.stdout) {
        return r.stdout.split(/\r?\n/).map((x) => x.trim()).find((x) => x.toLowerCase().endsWith('.cmd')) || 'npx';
      }
      return 'npx';
    }
    const r = spawnSync('which', ['npx'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout) {
      return r.stdout.split(/\r?\n/).map((x) => x.trim()).find(Boolean) || 'npx';
    }
    return 'npx';
  } catch (e) {
    return null;
  }
})();

function routeB(prompt) {
  return new Promise((resolve) => {
    if (!NPX) return resolve([]);
    let p;
    try {
      p = spawn(NPX, ['-y', 'skills', 'find', shellArg(prompt)],
        { windowsHide: true, shell: true });
    } catch (e) {
      return resolve([]); // silent: spawn error must never echo the prompt
    }
    let out = '';
    let settled = false;
    const done = (ids) => { if (!settled) { settled = true; resolve(ids); } };
    const timer = setTimeout(() => { try { p.kill(); } catch (e) {} done([]); }, ROUTE_B_TIMEOUT_MS);
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', () => {}); // swallow npx chatter (never leak to output)
    p.on('close', () => {
      clearTimeout(timer);
      const clean = out.replace(/\x1b\[[0-9;]*m/g, '');
      const ids = [];
      for (const l of clean.split(/\r?\n/)) {
        const m = l.match(/^\s*([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([A-Za-z0-9_.-]+)/);
        if (m && !ids.includes(m[1] + '@' + m[2])) ids.push(m[1] + '@' + m[2]);
      }
      done(ids);
    });
    p.on('error', () => { clearTimeout(timer); done([]); });
  });
}

// First candidate's skill identity from "owner/name@skill-id".
function firstSkillOf(ids) {
  if (!ids.length) return null;
  const at = ids[0].split('@');
  const idPart = at[1] || '';
  const namePart = at[0].split('/').pop() || '';
  return idPart || namePart || null;
}

/* ---------- opaque id: sha256(prompt).slice(0,8) ---------- */
function opaqueId(prompt) {
  return crypto.createHash('sha256').update(prompt, 'utf8').digest('hex').slice(0, 8);
}

/* ---------- main ---------- */
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const filePath = path.resolve(opts.file);

  if (!fs.existsSync(filePath)) dieHarness(`holdout file not found: ${filePath}`);

  const passphrase = await readPassphrase(opts);

  // decrypt + parse: ANY failure prints only the one opaque line -> exit 2.
  let cases;
  try {
    const env = JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
    if (env.v !== 1 || env.kdf !== 'scrypt') throw new Error('bad envelope');
    const salt = Buffer.from(String(env.salt), 'base64');
    const iv = Buffer.from(String(env.iv), 'base64');
    const ct = Buffer.from(String(env.ct), 'base64');
    const tag = Buffer.from(String(env.tag), 'base64');
    if (salt.length !== 16 || iv.length !== 16 || tag.length !== 16 || ct.length === 0) throw new Error('bad fields');
    const key = crypto.scryptSync(passphrase, salt, 32, SCRYPT);
    let pt;
    try {
      const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
      d.setAuthTag(tag);
      pt = Buffer.concat([d.update(ct), d.final()]); // GCM auth failure throws here
    } finally {
      key.fill(0);
    }
    cases = JSON.parse(pt.toString('utf8')); // wrong passphrase can produce garbage here too
    if (!Array.isArray(cases) || cases.length === 0) throw new Error('bad payload');
    for (const c of cases) {
      if (!c || typeof c.prompt !== 'string' || typeof c.expected !== 'string' || !Array.isArray(c.greps)) {
        throw new Error('bad case shape');
      }
    }
  } catch (e) {
    process.stderr.write(DECRYPT_ERR + '\n');
    process.exit(2);
  }

  const runA = opts.route === 'a' || opts.route === 'both';
  const runB = opts.route === 'b' || opts.route === 'both';
  if (runA) loadRouteA();
  if (runB && !NPX) process.stderr.write('holdout: npx not found — routeB will report no candidates\n');
  if (runB) process.stdout.write("note: routeB sends keywords to external 'skills' CLI (use --route a for local-only)\n");

  const t0 = Date.now();
  let passA = 0;
  let passA3 = 0;
  let passB = 0;
  const lines = [];
  for (const c of cases) {
    const id = opaqueId(c.prompt);
    let line = id;
    if (runA) {
      const cands = routeA(c.greps);
      const rank = cands.indexOf(c.expected) + 1;
      const ok = rank === 1;
      if (ok) passA++;
      if (rank >= 1 && rank <= 3) passA3++;
      line += runB ? ` A:${ok ? 'PASS' : 'FAIL'}@${rank || '-'}` : ` ${ok ? 'PASS' : 'FAIL'}@${rank || '-'}`;
    }
    if (runB) {
      const ids = await routeB(c.greps.join(' '));
      const ok = firstSkillOf(ids) === c.expected;
      if (ok) passB++;
      line += ` B:${ok ? 'PASS' : 'FAIL'}`;
    }
    lines.push(line); // opaque id + verdict ONLY
  }

  const total = cases.length;
  const parts = [];
  if (runA) parts.push(`${passA}/${total} hit@1, ${passA3}/${total} hit@3 (routeA)`);
  if (runB) parts.push(`${passB}/${total} pass (routeB)`);
  process.stdout.write(`holdout: ${parts.join(', ')}\n`);
  for (const l of lines) process.stdout.write(l + '\n');
  process.stdout.write(`holdout: total ${Date.now() - t0}ms\n`);
  process.exit(0);
}

// Run CLI only when executed directly; export the resolver for unit tests.
if (require.main === module) {
  main().catch((e) => {
    // Last-resort guard: never emit exception text that could echo case input.
    process.stderr.write(`holdout: harness error: ${(e && e.message) || 'failed'}\n`);
    process.exit(1);
  });
}

module.exports = { loadRegistry, loadRouteA, routeA };
