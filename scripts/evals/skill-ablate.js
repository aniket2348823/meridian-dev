#!/usr/bin/env node
// skill-ablate.js — D4 paired WITH/WITHOUT skill-ablation harness (judge-free).
//
// Measures whether loading a skill actually improves task outcomes:
//   Arm A "with"    = task prompt preceded by a <<< SKILL: name >>> banner containing
//                     the skill's SKILL.md body (read-only fetch).
//   Arm B "without" = byte-identical task prompt, no skill content.
// Everything else is identical: model, spawn method (opencode.cmd, prompt via stdin,
// shell:true), working directory (per-run scratch dir), k.
//
// Scoring: judge-free mechanical verifiers only (file-contains | file-exists |
// command-exit), executed inside the run's scratch dir after the session ends.
// Score per prompt = verifier pass rate; per arm = pass@k (>=1 passing conclusive
// run). Delta verdict: helpful (A>B), harmful (A<B), neutral (A==B).
//
// Usage:
//   node scripts/skill-ablate.js --skill <name> [--prompts <file>] [--k N]
//                                 [--arms a,b] [--limit N] [--out <dir>]
//                                 [--timeout <sec>] [--dry-run]
//   --arms: a|with and/or b|without (default "with,without")
//   --dry-run: print the exact spawn plan + verifiers, spawn NOTHING (exit 0)
//
// Spawn lessons encoded here (fixed real hangs in prior sessions):
//   - prompt delivered via stdin, never argv (shell:true mangles argv -> silent hang)
//   - spawn the resolved opencode shim (OPENCODE_CMD or `where opencode`) with shell:true
//   - session-id match case-insensitive on ses_
//   - unique run root per attempt, quiet cwd (never the config root itself)
//   - never edit any config file while a run is active
//   - per-run timeout (default 180s); timeout -> inconclusive, never a fail
//
// Exit codes: 0 = all planned runs conclusive, verdict reported
//             1 = harness error (bad args / corpus / skill file / verifier setup)
//             3 = inconclusive (quota / spawn / timeout) — NO verdict reported
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const CFG = path.join(__dirname, '..', '..');
// Resolved at runtime by preflight(): never a hardcoded machine path. Override with
// OPENCODE_CMD (absolute path to opencode / opencode.cmd).
let NCMD = null;
// Optional model override via --model or ABLATE_MODEL; empty = inherit active OpenCode LLM.
const MODEL_DEFAULT = '';
let MODEL = process.env.ABLATE_MODEL || MODEL_DEFAULT;
const DEFAULT_CORPUS = path.join(__dirname, 'ablate-corpus.json');
const DEFAULT_OUT = path.join(__dirname, 'ablate-results');
// Read-only skill roots, in resolution order. Nothing here is ever written.
const SKILL_ROOTS = [
  path.join(CFG, 'skills'),
  path.join(os.homedir(), '.agents', 'skills'),
];
const DEFAULT_TIMEOUT_S = 180;
const STDIN_DELAY_MS = 300;      // coord-test.js timing that worked
const VERIFY_TIMEOUT_MS = 60000;
// quota markers observed in prior sessions; bare "429" only trusted on stderr
// (agent stdout can legitimately contain the digits, e.g. HTTP 429 in a task).
const QUOTA_OUT_RE = /free-limit|retryAfterMs|quota[_ -]?exceed|usage[_ -]?limit/i;
const QUOTA_ERR_RE = /free-limit|retryAfterMs|quota|usage.?limit|\b429\b|rate.?limit/i;
const SES_RE = /ses_[a-z0-9]+/i; // case-insensitive on ses_ (prior hang fix)
const ARM_ALIAS = { a: 'with', with: 'with', b: 'without', without: 'without' };
const VERIFY_TYPES = ['file-contains', 'file-exists', 'command-exit'];

const die = (code, msg) => { console.error('HARNESS ERROR: ' + msg); process.exit(code); };

// ---------------------------------------------------------------- preflight
// Exit 2 = environment unavailable (binary / model). Deliberately distinct from
// 1 (harness/arg error) and 3 (inconclusive run), so a broken install cannot
// masquerade as "inconclusive" forever.
function resolveOpencodeCmd() {
  const envCmd = process.env.OPENCODE_CMD;
  if (envCmd) return envCmd;
  const probe = process.platform === 'win32'
    ? spawnSync('where.exe', ['opencode'], { encoding: 'utf8', windowsHide: true })
    : spawnSync('which', ['opencode'], { encoding: 'utf8' });
  if (probe.status !== 0 || !probe.stdout) return null;
  const hits = String(probe.stdout).split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  if (!hits.length) return null;
  // Prefer the .cmd shim on Windows: it is what shell:true spawns correctly.
  return hits.find(h => /\.cmd$/i.test(h)) || hits[0];
}

function preflight() {
  const problems = [];
  const rawCmd = resolveOpencodeCmd();
  if (!rawCmd) {
    problems.push('opencode binary not found (set OPENCODE_CMD or add opencode to PATH)');
  } else if (/[\\/]/.test(rawCmd) && !fs.existsSync(rawCmd)) {
    problems.push(`OPENCODE_CMD does not exist: ${rawCmd}`);
  } else {
    const norm = String(rawCmd).replace(/\\/g, '/');
    NCMD = /\s/.test(norm) ? '"' + norm + '"' : norm;
  }
  if (!MODEL || !/^[^/\s]+\/\S+$/.test(MODEL)) {
    problems.push(`model "${MODEL}" is not provider/model shaped (use --model or ABLATE_MODEL)`);
  }
  const text = `preflight: cmd=${NCMD || '(unresolved)'} model=${MODEL} (default ${MODEL_DEFAULT})` +
    (problems.length ? `\nPREFLIGHT: ${problems.length} problem(s): ${problems.join('; ')}` : '\nPREFLIGHT: ok');
  return { ok: problems.length === 0, problems, text };
}

// ---------------------------------------------------------------- args
function parseArgs(argv) {
  const a = {
    skill: null, prompts: DEFAULT_CORPUS, k: 1, arms: 'with,without',
    limit: null, out: DEFAULT_OUT, timeout: DEFAULT_TIMEOUT_S, dry: false, help: false,
    model: MODEL,
  };
  for (let i = 0; i < argv.length; i++) {
    const f = argv[i];
    const nxt = () => { const v = argv[++i]; if (v === undefined) die(1, `missing value for ${f}`); return v; };
    if (f === '--skill') a.skill = nxt();
    else if (f === '--prompts') a.prompts = nxt();
    else if (f === '--k') a.k = parseInt(nxt(), 10);
    else if (f === '--arms') a.arms = nxt();
    else if (f === '--limit') a.limit = parseInt(nxt(), 10);
    else if (f === '--out') a.out = nxt();
    else if (f === '--timeout') a.timeout = parseInt(nxt(), 10);
    else if (f === '--model') a.model = nxt();
    else if (f === '--dry-run') a.dry = true;
    else if (f === '--help' || f === '-h') a.help = true;
    else die(1, `unknown flag: ${f}`);
  }
  if (!(a.k >= 1)) die(1, '--k must be >= 1');
  if (a.limit !== null && !(a.limit >= 1)) die(1, '--limit must be >= 1');
  if (!(a.timeout >= 10)) die(1, '--timeout (seconds) must be >= 10');
  if (!a.dry && !a.help && !a.skill) die(1, '--skill <name> required for live runs (use --dry-run to inspect the plan without spawning)');
  a.out = path.resolve(a.out);
  if (a.out === path.resolve(CFG)) die(1, '--out must not be the config root itself');
  return a;
}

const USAGE = `skill-ablate.js — paired WITH/WITHOUT skill ablation (judge-free)

  node scripts/skill-ablate.js --skill <name> [--prompts <file>] [--k N]
                               [--arms a,b] [--limit N] [--out <dir>]
                               [--timeout <sec>] [--model <provider/model>] [--dry-run]

  --skill     only run prompts for this skill (required unless --dry-run)
  --prompts   corpus JSON (default scripts/ablate-corpus.json)
  --k         runs per prompt per arm (default 1)
  --arms      subset/order: a|with, b|without (default "with,without")
  --limit     first N prompts after filtering
  --out       results dir (default scripts/ablate-results)
  --timeout   per-run timeout seconds (default 180)
  --model     model override (default ${MODEL_DEFAULT}; env ABLATE_MODEL also works)
  --dry-run   print spawn plan + verifiers, spawn nothing

Binary resolution: OPENCODE_CMD env var, else \`where opencode\` / \`which opencode\`.

Exit: 0 = all conclusive + verdict | 1 = harness error | 2 = preflight failure
      (opencode binary or model unavailable) | 3 = inconclusive, no verdict`;

// ---------------------------------------------------------------- corpus
function loadCorpus(file) {
  let raw;
  try { raw = fs.readFileSync(file, 'utf8'); }
  catch (e) { die(1, `cannot read corpus ${file}: ${e.message}`); }
  let j;
  try { j = JSON.parse(raw); } catch (e) { die(1, `corpus is not valid JSON: ${e.message}`); }
  const list = Array.isArray(j) ? j : (Array.isArray(j.prompts) ? j.prompts : null);
  if (!list) die(1, 'corpus must be an array or an object with a "prompts" array');
  const seen = new Set();
  for (const p of list) {
    if (!p || typeof p.id !== 'string' || !p.id) die(1, 'prompt missing string id');
    if (seen.has(p.id)) die(1, `duplicate prompt id: ${p.id}`);
    seen.add(p.id);
    if (typeof p.skill !== 'string' || !p.skill) die(1, `${p.id}: missing skill`);
    if (typeof p.prompt !== 'string' || !p.prompt.trim()) die(1, `${p.id}: missing prompt text`);
    const v = p.verify;
    if (!v || typeof v !== 'object') die(1, `${p.id}: missing verify`);
    if (!VERIFY_TYPES.includes(v.type)) die(1, `${p.id}: verify.type must be one of ${VERIFY_TYPES.join('|')}`);
    if (typeof v.path !== 'string' || !v.path) die(1, `${p.id}: verify.path required`);
    if (v.type === 'file-contains') {
      if (typeof v.pattern !== 'string' || !v.pattern) die(1, `${p.id}: verify.pattern required for file-contains`);
      try { new RegExp(v.pattern); } catch (e) { die(1, `${p.id}: bad verify.pattern regex: ${e.message}`); }
    }
    if (v.type === 'command-exit' && (typeof v.cmd !== 'string' || !v.cmd.trim())) {
      die(1, `${p.id}: verify.cmd required for command-exit`);
    }
  }
  return list;
}

function resolveSkillPath(name) {
  for (const root of SKILL_ROOTS) {
    const p = path.join(root, name, 'SKILL.md');
    if (fs.existsSync(p)) return p;
    const flat = path.join(root, name + '.md');
    if (fs.existsSync(flat)) return flat;
  }
  return null;
}

function banner(task, name, body) {
  return `<<< SKILL: ${name} >>>\n${body}\n<<< END SKILL: ${name} >>>\n\n${task}`;
}

// ---------------------------------------------------------------- runs
function buildRuns(args, prompts) {
  const arms = [...new Set(args.arms.split(',').map(s => s.trim().toLowerCase()))]
    .map(s => { if (!(s in ARM_ALIAS)) die(1, `unknown arm "${s}" (use a|with, b|without)`); return ARM_ALIAS[s]; });
  if (!arms.length) die(1, '--arms selected no arms');
  const skillCache = new Map(); // name -> {path, body, bytes}
  if (arms.includes('with')) {
    for (const p of prompts) {
      if (skillCache.has(p.skill)) continue;
      const sp = resolveSkillPath(p.skill);
      if (!sp) die(1, `SKILL.md not found for skill "${p.skill}" (searched: ${SKILL_ROOTS.join(', ')})`);
      let body;
      try { body = fs.readFileSync(sp, 'utf8'); }
      catch (e) { die(1, `cannot read ${sp}: ${e.message}`); }
      if (!body.trim()) die(1, `skill file empty: ${sp}`);
      skillCache.set(p.skill, { path: sp, body, bytes: Buffer.byteLength(body) });
    }
  }
  const runs = [];
  let seq = 0;
  for (const p of prompts) {
    for (let k = 0; k < args.k; k++) {
      for (const arm of arms) {
        const skill = skillCache.get(p.skill) || null;
        const task = p.prompt;
        const text = arm === 'with' ? banner(task, p.skill, skill.body) : task;
        runs.push({
          seq: ++seq, arm, armLabel: arm === 'with' ? 'A' : 'B',
          promptId: p.id, skill: p.skill, k, verify: p.verify,
          skillPath: skill ? skill.path : null,
          skillBytes: skill ? skill.bytes : 0,
          taskBytes: Buffer.byteLength(task),
          promptBytes: Buffer.byteLength(text),
          text,
        });
      }
    }
  }
  return { runs, arms, skillCache };
}

function printPlan(args, prompts, plan) {
  const total = plan.runs.length;
  console.log(`DRY RUN — ${total} spawns planned, 0 processes started`);
  console.log(`model=${MODEL} cmd=${NCMD} run --format json --model ${MODEL}  (prompt via stdin +${STDIN_DELAY_MS}ms, shell:true)`);
  console.log(`corpus=${path.resolve(args.prompts)}  k=${args.k}  arms=${plan.arms.join(',')}  timeout=${args.timeout}s`);
  console.log(`skills resolved: ${[...plan.skillCache.entries()].map(([n, s]) => `${n}(${s.bytes}B@${s.path})`).join(', ') || '(without-arm only)'}`);
  let i = 0;
  for (const r of plan.runs) {
    i++;
    const dir = `run-<batch>-${r.arm}-${r.promptId}-k${r.k}`;
    const v = r.verify;
    const vdesc = v.type === 'command-exit' ? `command-exit \`${v.cmd}\``
      : v.type === 'file-contains' ? `file-contains ${v.path} ~ /${v.pattern}/`
      : `file-exists ${v.path}`;
    console.log(`[${String(i).padStart(String(total).length)}/${total}] arm=${r.arm.padEnd(8)} prompt=${r.promptId.padEnd(16)} k=${r.k}`);
    console.log(`    cwd:   <out>/${dir}   (quiet scratch, never the config root)`);
    console.log(`    stdin: ${r.promptBytes} B total | skill banner: ${r.arm === 'with' ? r.skillBytes + ' B (<<< SKILL: ' + r.skill + ' >>>)' : 'none'} | task: ${r.taskBytes} B`);
    console.log(`    verify: ${vdesc}`);
  }
  console.log(`Worst-case wall time: ${Math.round(total * args.timeout / 60)} min (all runs hit timeout).`);
  console.log('DRY RUN complete — nothing spawned, exit 0.');
}

// ---------------------------------------------------------------- spawn
function spawnRun(r, args, dir) {
  return new Promise(resolve => {
    const t0 = Date.now();
    let out = '', err = '', session = null, spawnErr = null, timedOut = false, quota = false, stdinErr = null;
    let settled = false;
    let p = null;
    try {
      const spawnArgs = ['run', '--format', 'json', ...(MODEL ? ['--model', MODEL] : [])];
      p = spawn(NCMD, spawnArgs, {
        cwd: dir, windowsHide: true, shell: true,
      });
    } catch (e) {
      return resolve({ session: null, exitCode: null, timedOut: false, quota: false, spawnError: e.message, stdinError: null, durationMs: Date.now() - t0, stdoutBytes: 0, stderrBytes: 0, stdout: '', stderr: '' });
    }
    const killTree = () => {
      if (p.pid && process.platform === 'win32') {
        try { spawnSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { windowsHide: true }); } catch (e) { /* best effort */ }
      }
      try { p.kill('SIGTERM'); } catch (e) { /* already dead */ }
    };
    const timer = setTimeout(() => { timedOut = true; killTree(); }, args.timeout * 1000);
    const markQuota = s => {
      if (quota) return;
      if (QUOTA_OUT_RE.test(s)) quota = true;
    };
    p.stdout.on('data', d => {
      out += d;
      if (!session) { const m = String(out).match(SES_RE); if (m) session = m[0]; }
      markQuota(String(d));
    });
    p.stdout.on('error', () => { /* EPIPE etc: close handler settles */ });
    p.stderr.on('data', d => {
      err += d;
      const s = String(d);
      if (!quota && (QUOTA_OUT_RE.test(s) || QUOTA_ERR_RE.test(s))) quota = true;
    });
    p.stderr.on('error', () => { /* ignore */ });
    p.on('error', e => { spawnErr = e.message; });
    p.on('close', code => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // last-chance session/quota scan over the full buffers
      if (!session) { const m = (out + err).match(SES_RE); if (m) session = m[0]; }
      if (!quota && QUOTA_ERR_RE.test(err)) quota = true;
      if (!quota && QUOTA_OUT_RE.test(out)) quota = true;
      resolve({
        session, exitCode: code === null ? null : code, timedOut, quota,
        spawnError: spawnErr, stdinError: stdinErr,
        durationMs: Date.now() - t0,
        stdoutBytes: Buffer.byteLength(out), stderrBytes: Buffer.byteLength(err),
        stdout: out, stderr: err,
      });
    });
    // deliver prompt via stdin (argv + shell:true mangled prompts -> silent hang)
    setTimeout(() => {
      if (settled) return;
      try {
        p.stdin.write(r.text);
        p.stdin.end();
      } catch (e) { stdinErr = e.message; }
    }, STDIN_DELAY_MS);
  });
}

// ---------------------------------------------------------------- verifier
function runVerifier(v, dir) {
  if (v.type === 'file-exists') {
    const ok = fs.existsSync(path.join(dir, v.path));
    return { ok, output: ok ? `exists: ${v.path}` : `MISSING: ${v.path}` };
  }
  if (v.type === 'file-contains') {
    const fp = path.join(dir, v.path);
    let text;
    try { text = fs.readFileSync(fp, 'utf8'); }
    catch (e) { return { ok: false, output: `MISSING: ${v.path} (${e.code || e.message})` }; }
    const re = new RegExp(v.pattern, 'm');
    const m = text.match(re);
    return {
      ok: !!m,
      output: m ? `MATCH in ${v.path}: ${m[0].slice(0, 120).replace(/\s+/g, ' ')}` : `NO MATCH for /${v.pattern}/ in ${v.path} (${Buffer.byteLength(text)} B)`,
    };
  }
  // command-exit
  const r = spawnSync(v.cmd, { cwd: dir, shell: true, timeout: VERIFY_TIMEOUT_MS, encoding: 'utf8', windowsHide: true });
  if (r.error && r.error.code === 'ETIMEDOUT') return { ok: false, timedOut: true, output: `verifier timed out after ${VERIFY_TIMEOUT_MS}ms: ${v.cmd}` };
  const status = r.status === null || r.status === undefined ? -1 : r.status;
  const expect = typeof v.expect === 'number' ? v.expect : 0;
  const out = ((r.stdout || '') + (r.stderr || '')).slice(-2000);
  return { ok: status === expect, output: `exit=${status} (expect ${expect})\n${out}`.trim() };
}

// ---------------------------------------------------------------- aggregation
function aggregate(plan, results) {
  const byPrompt = new Map();
  for (const r of plan.runs) {
    if (!byPrompt.has(r.promptId)) byPrompt.set(r.promptId, { id: r.promptId, skill: r.skill, with: { pass: 0, conclusive: 0, planned: 0 }, without: { pass: 0, conclusive: 0, planned: 0 } });
    const slot = byPrompt.get(r.promptId)[r.arm];
    slot.planned++;
  }
  for (const res of results) {
    const slot = byPrompt.get(res.promptId)[res.arm];
    if (res.verdict === 'pass') { slot.conclusive++; slot.pass++; }
    else if (res.verdict === 'fail') slot.conclusive++;
  }
  const rows = new Map();
  for (const p of byPrompt.values()) {
    if (!rows.has(p.skill)) rows.set(p.skill, { skill: p.skill, prompts: 0, aPass: 0, bPass: 0, conclusive: 0, planned: 0 });
    const row = rows.get(p.skill);
    row.prompts++;
    row.planned += p.with.planned + p.without.planned;
    row.conclusive += p.with.conclusive + p.without.conclusive;
    if (p.with.conclusive > 0 && p.with.pass > 0) row.aPass++;
    if (p.without.conclusive > 0 && p.without.pass > 0) row.bPass++;
  }
  const totals = { planned: results.length, conclusive: 0, inconclusive: 0, aPass: 0, bPass: 0, prompts: byPrompt.size, reasons: {} };
  for (const res of results) {
    if (res.verdict === 'inconclusive') {
      totals.inconclusive++;
      const k = res.reason || 'unknown';
      totals.reasons[k] = (totals.reasons[k] || 0) + 1;
    } else totals.conclusive++;
  }
  for (const row of rows.values()) { totals.aPass += row.aPass; totals.bPass += row.bPass; }
  return { byPrompt: [...byPrompt.values()], rows: [...rows.values()], totals };
}

function printTable(agg, args, results) {
  const t = agg.totals;
  const complete = t.planned > 0 && t.conclusive === t.planned;
  const delta = complete ? t.aPass - t.bPass : null;
  const verdict = complete ? (delta > 0 ? 'helpful' : delta < 0 ? 'harmful' : 'neutral') : 'INCONCLUSIVE';
  console.log('\n=== SKILL ABLATION CONTRAST (A=with skill banner, B=without) ===');
  const pad = (s, n) => String(s).padEnd(n).slice(0, Math.max(n, String(s).length));
  console.log(`${pad('skill', 24)} ${pad('prompts', 8)} ${pad('A pass', 8)} ${pad('B pass', 8)} ${pad('delta', 7)} verdict`);
  for (const row of agg.rows) {
    const d = complete ? (row.aPass - row.bPass >= 0 ? '+' : '') + (row.aPass - row.bPass) : 'n/a';
    const v = complete
      ? (row.aPass > row.bPass ? 'helpful' : row.aPass < row.bPass ? 'harmful' : 'neutral')
      : `incomplete ${row.conclusive}/${row.planned}`;
    console.log(`${pad(row.skill, 24)} ${pad(row.prompts, 8)} ${pad(row.aPass + '/' + row.prompts, 8)} ${pad(row.bPass + '/' + row.prompts, 8)} ${pad(d, 7)} ${v}`);
  }
  const dTot = complete ? (delta >= 0 ? '+' : '') + delta : 'n/a';
  console.log('-'.repeat(78));
  console.log(`${pad('TOTAL', 24)} ${pad(t.prompts, 8)} ${pad(t.aPass + '/' + t.prompts, 8)} ${pad(t.bPass + '/' + t.prompts, 8)} ${pad(dTot, 7)} ${verdict}`);
  console.log(`model=${MODEL} k=${args.k} timeout=${args.timeout}s runs conclusive=${t.conclusive}/${t.planned}` +
    (t.inconclusive ? ` inconclusive=${t.inconclusive} (${Object.entries(t.reasons).map(([k, v]) => k + '=' + v).join(', ')})` : ''));
  if (!complete) {
    console.log('NO VERDICT REPORTED — incomplete data (never grade partial runs).');
    if (results.some(r => r.reason === 'quota' || r.reason === 'skipped-quota')) {
      console.log('QUOTA died mid-run — remaining spawns were skipped, not failed.');
    }
  } else {
    console.log(`VERDICT: ${verdict.toUpperCase()} (A ${t.aPass} vs B ${t.bPass} prompt pass@${args.k})`);
  }
  return { complete, delta, verdict };
}

// ---------------------------------------------------------------- main
async function main() {
  const args = parseArgs(process.argv.slice(2));
  MODEL = args.model || MODEL;
  const pre = preflight();
  if (args.help) { console.log(USAGE); console.log(pre.text); process.exit(0); }
  if (!pre.ok) {
    // Never degrade silently to "inconclusive": a missing binary or bad model is an
    // environment failure, so it gets its own exit code (2) and a loud message.
    if (!args.dry) {
      console.error('PREFLIGHT FAILED (exit 2): ' + pre.problems.join('; '));
      process.exit(2);
    }
    console.error('PREFLIGHT WARNING (dry-run only, nothing will spawn): ' + pre.problems.join('; '));
  }
  console.log(pre.text);

  const corpus = loadCorpus(args.prompts);
  let prompts = corpus;
  if (args.skill) prompts = prompts.filter(p => p.skill === args.skill);
  if (args.limit !== null) prompts = prompts.slice(0, args.limit);
  if (!prompts.length) die(1, `no prompts matched (skill=${args.skill || '*'} limit=${args.limit || '*'} corpus=${args.prompts})`);

  const plan = buildRuns(args, prompts); // validates skill files for the with arm

  if (args.dry) { printPlan(args, prompts, plan); process.exit(0); }

  // live mode: everything is written under --out only; config files are never touched.
  const batch = new Date().toISOString().replace(/[-:T]/g, '').replace(/\.\d+Z$/, 'Z') + '-' + process.pid;
  try { fs.mkdirSync(args.out, { recursive: true }); }
  catch (e) { die(1, `cannot create out dir ${args.out}: ${e.message}`); }

  console.log(`skill-ablate batch ${batch}`);
  console.log(`skill=${args.skill} prompts=${prompts.length} arms=${plan.arms.join(',')} k=${args.k} timeout=${args.timeout}s total-spawns=${plan.runs.length}`);
  console.log(`out=${args.out}`);

  const results = [];
  let quotaHit = false, spawnAbort = false;
  for (const r of plan.runs) {
    const dir = path.join(args.out, `run-${batch}-${r.arm}-${r.promptId}-k${r.k}`);
    const base = {
      schema: 'ablate-run/1', batch, ts: new Date().toISOString(),
      arm: r.arm, armLabel: r.armLabel, promptId: r.promptId, skill: r.skill, k: r.k,
      dir, promptBytes: r.promptBytes, taskBytes: r.taskBytes,
      skillBannerBytes: r.arm === 'with' ? r.skillBytes : 0,
      skillPath: r.skillPath,
      model: MODEL, timeoutMs: args.timeout * 1000,
    };
    let res;
    if (quotaHit || spawnAbort) {
      res = { ...base, session: null, exitCode: null, timedOut: false, quota: quotaHit, spawnError: null, stdinError: null,
        durationMs: 0, stdoutBytes: 0, stderrBytes: 0,
        verdict: 'inconclusive', reason: quotaHit ? 'skipped-quota' : 'skipped-spawn-error', verifier: null };
    } else {
      try { fs.mkdirSync(dir, { recursive: true }); }
      catch (e) { die(1, `cannot create run dir ${dir}: ${e.message}`); }
      fs.writeFileSync(path.join(dir, 'prompt.txt'), r.text, 'utf8');
      console.log(`--- run ${r.seq}/${plan.runs.length} arm=${r.arm} prompt=${r.promptId} k=${r.k}`);
      const s = await spawnRun(r, args, dir);
      // session-id matching is case-insensitive on ses_ (SES_RE has /i); record lowercased too
      const sessionNorm = s.session ? s.session.toLowerCase() : null;
      let reason = null;
      if (s.quota) reason = 'quota';
      else if (s.timedOut) reason = 'timeout';
      else if (s.spawnError) reason = 'spawn-error';
      else if (s.stdinError) reason = 'stdin-error';
      else if (!s.session) reason = 'no-session';
      const conclusive = !reason;
      let verifier = null, verdict;
      if (conclusive) {
        verifier = runVerifier(r.verify, dir);
        if (verifier.timedOut) { verdict = 'inconclusive'; reason = 'verifier-timeout'; }
        else verdict = verifier.ok ? 'pass' : 'fail';
      } else verdict = 'inconclusive';
      try { fs.writeFileSync(path.join(dir, 'spawn.log'), `--- stdout\n${s.stdout}\n--- stderr\n${s.stderr}\n`, 'utf8'); } catch (e) { /* best effort */ }
      res = {
        ...base, session: s.session, sessionNorm, exitCode: s.exitCode, timedOut: s.timedOut,
        quota: s.quota, spawnError: s.spawnError, stdinError: s.stdinError,
        durationMs: s.durationMs, stdoutBytes: s.stdoutBytes, stderrBytes: s.stderrBytes,
        verdict, reason, verifier,
      };
      if (s.quota) { quotaHit = true; console.log('!! quota/provider error detected — skipping remaining spawns'); }
      if (s.spawnError) { spawnAbort = true; console.log('!! spawn error — skipping remaining spawns (environment broken)'); }
    }
    try { fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(res, null, 2), 'utf8'); }
    catch (e) { die(1, `cannot write result.json in ${dir}: ${e.message}`); }
    results.push(res);
    console.log(`   -> ${res.verdict}${res.reason ? ' (' + res.reason + ')' : ''} session=${res.session || 'none'} exit=${res.exitCode} ${res.durationMs}ms` +
      (res.verifier ? ` verify=${res.verifier.ok ? 'OK' : 'NO'}` : ''));
  }

  const agg = aggregate(plan, results);
  const t = agg.totals;
  const complete = t.planned > 0 && t.conclusive === t.planned;
  const delta = complete ? t.aPass - t.bPass : null;
  const verdict = complete ? (delta > 0 ? 'helpful' : delta < 0 ? 'harmful' : 'neutral') : null;
  const table = printTable(agg, args, results);

  const summary = {
    schema: 'ablate-summary/1', batch, ts: new Date().toISOString(),
    model: MODEL, k: args.k, timeoutMs: args.timeout * 1000,
    corpus: path.resolve(args.prompts), skillFilter: args.skill,
    arms: plan.arms, out: args.out,
    skills: [...plan.skillCache.entries()].map(([name, s]) => ({ name, path: s.path, bytes: s.bytes })),
    planned: t.planned, conclusive: t.conclusive, inconclusive: t.inconclusive,
    inconclusiveReasons: t.reasons, quotaHit,
    rows: agg.rows, byPrompt: agg.byPrompt,
    totals: { aPassAtK: t.aPass, bPassAtK: t.bPass, prompts: t.prompts },
    delta, verdict, exitCode: complete ? 0 : 3,
  };
  const summaryPath = path.join(args.out, `summary-${batch}.json`);
  fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf8');
  console.log(`results: ${results.length} run JSONs under ${args.out}\\run-${batch}-* ; summary: ${summaryPath}`);
  process.exit(complete ? 0 : 3);
}

main().catch(e => die(1, `unexpected: ${e && e.stack || e}`));
