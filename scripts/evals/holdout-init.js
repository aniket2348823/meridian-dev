#!/usr/bin/env node
'use strict';
/*
 * holdout-init.js — author an ENCRYPTED routing holdout set (HUMAN-ONLY tool).
 *
 * The AI developer must never read holdout case contents. The human supplies a
 * passphrase (hidden prompt) and case JSON; this script validates cases against
 * the installed-skills registry (installed-skills.json), then writes a single
 * AES-256-GCM envelope to scripts/evals/holdout.enc.
 *
 * Envelope: {"v":1,"kdf":"scrypt","salt":b64,"iv":b64,"ct":b64,"tag":b64}
 * KDF:      scrypt(passphrase, salt[16 random bytes], N=2^15, r=8, p=1) -> 32-byte key
 * Cipher:   AES-256-GCM, 16-byte random IV, 16-byte auth tag
 *
 * The passphrase is NEVER written to disk, never logged, never defaulted.
 *
 * Usage:
 *   node scripts/evals/holdout-init.js [--out <path>] [--force] [--from-file <json>]
 *   node scripts/evals/holdout-init.js --passphrase-env <VAR> ...   # TEST ONLY (see docs/HOLDOUT.md)
 *
 * Exit codes: 0 = wrote holdout, 1 = validation/usage/IO error (nothing written).
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

// Registry = the real `expected` surface (installed-skills.json skills.names),
// same source routing-bench.js validates against.
const REGISTRY = path.join(__dirname, '..', '..', 'installed-skills.json');
const DEFAULT_OUT = path.join(__dirname, 'holdout.enc');
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }; // N = 2^15
const MIN_PASS = 8;
// Grep allowlist — enforced here (authoring) and again in holdout-check before
// greps reach any shell. Only these characters are cmd.exe-safe inside quotes.
const GREP_RE = /^[A-Za-z0-9 .+_/-]+$/;
const STOPWORDS = new Set([
  'the', 'a', 'an', 'my', 'for', 'and', 'to', 'of', 'in', 'on', 'with',
  'that', 'this', 'it', 'is', 'be', 'want', 'need', 'make', 'some',
  'when', 'not', 'from', 'our', 'we', 'you',
]);

function usage() {
  process.stderr.write(
    'usage: node scripts/evals/holdout-init.js [--out <path>] [--force] [--from-file <json>] [--passphrase-env <VAR> (test only)]\n' +
    '  default out: scripts/evals/holdout.enc\n' +
    '  cases: JSON array of {"prompt","expected","greps"?} from --from-file or stdin\n'
  );
}

function die(msg) {
  process.stderr.write(`holdout-init: ${msg}\n`);
  process.exit(1);
}

/* ---------- CLI ---------- */
function parseArgs(argv) {
  const o = { out: DEFAULT_OUT, force: false, fromFile: null, passEnv: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') {
      if (i + 1 >= argv.length) die('--out requires a path');
      o.out = argv[++i];
    } else if (a === '--force') {
      o.force = true;
    } else if (a === '--from-file') {
      if (i + 1 >= argv.length) die('--from-file requires a path');
      o.fromFile = argv[++i];
    } else if (a === '--passphrase-env') {
      if (i + 1 >= argv.length) die('--passphrase-env requires a var name');
      o.passEnv = argv[++i];
    } else if (a === '--help' || a === '-h') {
      usage();
      process.exit(0);
    } else {
      die(`unknown argument: ${a}`);
    }
  }
  return o;
}

/* ---------- hidden passphrase input ----------
 * TTY: temporarily set raw mode on stdin, never echo typed characters.
 * Non-TTY (pipe): no terminal echo exists, so a plain line read is already
 * muted; interactive prompting in that mode is rejected by main().
 */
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
      // Drop ANSI escape sequences (arrow keys etc.) so they never enter the passphrase.
      const clean = String(chunk).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
      for (const ch of clean) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          process.stdout.write('\n');
          resolve(buf);
          return;
        }
        if (ch === '\u0003') { // Ctrl+C
          cleanup();
          process.stdout.write('\n');
          reject(new Error('interrupted'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') { buf = buf.slice(0, -1); continue; }
        if (ch === '\u001a' || ch === '\u0004') continue; // Ctrl+Z / Ctrl+D: ignore in raw mode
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
    if (v === undefined || v === '') die(`env ${opts.passEnv} is not set (test-only escape hatch)`);
    if (v.length < MIN_PASS) die(`passphrase must be at least ${MIN_PASS} characters`);
    return v;
  }
  const p1 = await hiddenPrompt('passphrase: ');
  const p2 = await hiddenPrompt('confirm passphrase: ');
  if (p1 !== p2) die('passphrases do not match — nothing written');
  if (p1.length < MIN_PASS) die(`passphrase must be at least ${MIN_PASS} characters — nothing written`);
  return p1;
}

/* ---------- registry ---------- */
function loadRegistryNames() {
  let text;
  try {
    text = fs.readFileSync(REGISTRY, 'utf8');
  } catch (e) {
    die(`cannot read installed-skills registry at ${REGISTRY} (${e.code || e.message})`);
  }
  let names;
  try {
    names = JSON.parse(text).skills.names;
  } catch (e) {
    die(`installed-skills registry unreadable (${e.code || e.message})`);
  }
  if (!Array.isArray(names) || names.length === 0) die('installed-skills registry parsed to zero skills');
  return new Set(names);
}

/* ---------- case validation ---------- */
function deriveGreps(prompt) {
  const out = [];
  const seen = new Set();
  for (const t of prompt.split(/[^A-Za-z0-9]+/)) {
    if (!t) continue;
    const lc = t.toLowerCase();
    if (STOPWORDS.has(lc)) continue;
    if (t.length < 3) continue;
    if (seen.has(lc)) continue;
    seen.add(lc);
    out.push(t);
    if (out.length === 4) break; // cap 4
  }
  return out;
}

function validateCases(raw, names) {
  let arr;
  try {
    arr = JSON.parse(String(raw).replace(/^\uFEFF/, '')); // tolerate UTF-8 BOM from Windows editors
  } catch (e) {
    die('case input is not valid JSON — nothing written');
  }
  if (!Array.isArray(arr) || arr.length === 0) {
    die('case input must be a non-empty JSON array — nothing written');
  }
  return arr.map((c, i) => {
    if (!c || typeof c !== 'object') die(`case ${i}: must be an object — nothing written`);
    if (typeof c.prompt !== 'string' || !c.prompt.trim()) die(`case ${i}: missing "prompt" — nothing written`);
    if (typeof c.expected !== 'string' || !c.expected.trim()) die(`case ${i}: missing "expected" — nothing written`);
    if (!names.has(c.expected)) {
      die(`case ${i}: expected skill "${c.expected}" not found in installed-skills registry — nothing written`);
    }
    let greps;
    if (c.greps !== undefined && c.greps !== null) {
      if (!Array.isArray(c.greps) || c.greps.some((g) => typeof g !== 'string' || !g.trim())) {
        die(`case ${i}: "greps" must be an array of non-empty strings — nothing written`);
      }
      greps = c.greps.map((g) => g.trim());
    } else {
      greps = deriveGreps(c.prompt);
      if (greps.length === 0) die(`case ${i}: auto-derived greps empty — supply "greps" explicitly`);
    }
    for (let gi = 0; gi < greps.length; gi++) {
      if (!GREP_RE.test(greps[gi])) {
        die(`case ${i}: grep ${gi} ${JSON.stringify(greps[gi])} has characters outside [A-Za-z0-9 .+_/-] (shell-unsafe) — nothing written`);
      }
    }
    return { prompt: c.prompt, expected: c.expected, greps };
  });
}

/* ---------- main ---------- */
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const outPath = path.resolve(opts.out);

  // Refuse overwrite before asking for any secret.
  if (fs.existsSync(outPath) && !opts.force) {
    die(`${outPath} already exists — use --force to overwrite`);
  }
  if (!opts.passEnv && !process.stdin.isTTY && !opts.fromFile) {
    die('stdin is piped and no TTY is available for the passphrase prompt — use --from-file with --passphrase-env <VAR> (test only)');
  }

  const names = loadRegistryNames();

  // Passphrase first (per spec), cases second.
  const passphrase = await readPassphrase(opts);

  let raw;
  if (opts.fromFile) {
    try {
      raw = fs.readFileSync(path.resolve(opts.fromFile), 'utf8');
    } catch (e) {
      die(`cannot read case file: ${e.code || e.message}`);
    }
  } else {
    if (process.stdin.isTTY) {
      process.stderr.write('paste case JSON array, then Ctrl+Z then Enter (Windows) / Ctrl+D to end:\n');
    }
    raw = fs.readFileSync(0, 'utf8');
  }

  const cases = validateCases(raw, names);

  // Encrypt.
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(16);
  const key = crypto.scryptSync(passphrase, salt, 32, SCRYPT);
  let envStr;
  try {
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ct = Buffer.concat([cipher.update(JSON.stringify(cases), 'utf8'), cipher.final()]);
    envStr = JSON.stringify({
      v: 1,
      kdf: 'scrypt',
      salt: salt.toString('base64'),
      iv: iv.toString('base64'),
      ct: ct.toString('base64'),
      tag: cipher.getAuthTag().toString('base64'),
    });
  } finally {
    key.fill(0);
  }

  try {
    fs.writeFileSync(outPath, envStr);
  } catch (e) {
    die(`cannot write ${outPath}: ${e.code || e.message}`);
  }

  process.stdout.write(
    `holdout-init: wrote ${outPath}\n` +
    `holdout-init: ${cases.length} cases encrypted (AES-256-GCM, scrypt N=2^15)\n` +
    'holdout-init: the passphrase CANNOT be recovered — store it yourself; there is no reset.\n'
  );
}

main().catch((e) => {
  // Never print raw stacks that might echo input; message only.
  die(e && e.message ? e.message : 'failed');
});
