// harness-gate.js — Propose-Probe-Compose acceptance gate for harness edits.
// Stolen from google-research/harness2 (arXiv 2610.14224), adapted to this setup:
//   Propose = roast/refine (external), Probe = this script's suite, Compose = `adopt`.
// An edit to AGENTS.md / lane table / skill descriptions / checkers is accepted ONLY
// when the post-edit suite is all-green AND behavior (bench hit@1) >= baseline.
//
// Usage:
//   node scripts/checks/harness-gate.js baseline            # full suite, save scorecard
//   node scripts/checks/harness-gate.js check [--fast] [--k N] [--simulate-fail] [--allow-shrink <reason>]
//   node scripts/checks/harness-gate.js adopt [--allow-shrink <reason>]
//   --allow-shrink on check = intentional bench-score drop (e.g. routing-surface
//   reset); strips ONLY bench hit@1 rejects, reason is recorded on the scorecard
//   and inherited by adopt. Never strips regression/audit2/corpus/scan/simulate-fail.
//
// Suite: regression-check, final-audit, audit-lanes, probe-corpus, skill-scan, routing-bench.
//   --fast          skip routing-bench (local only, no model quota)
//   --k N           run bench N times; every run must clear baseline (pass^k, default 1)
//   --simulate-fail force a fake regression to prove the reject branch (test only)
//
// Exit codes: 0 = pass/adopted, 1 = REJECT (regression), 2 = state error,
//             3 = INCONCLUSIVE (tool/quota failure — never treated as pass or reject)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const cfg = path.resolve(__dirname, '..', '..');
const CHECKS = __dirname;
const EVALS = path.join(cfg, 'scripts', 'evals');
const STATE = path.join(cfg, '.opencode-memory', 'harness-gate.json');

const mode = process.argv[2];
const args = process.argv.slice(3);
const has = f => args.includes(f);
const val = (f, d) => { const i = args.indexOf(f); return i >= 0 && args[i + 1] ? args[i + 1] : d; };
const FAST = has('--fast');
const K = Math.max(1, parseInt(val('--k', '1'), 10) || 1);
const SIMFAIL = has('--simulate-fail');

function run(cmd, cwd, timeoutMs) {
  const r = spawnSync(cmd[0], cmd.slice(1), { cwd, encoding: 'utf8', timeout: timeoutMs, shell: false, windowsVerbatimArguments: false });
  const out = (r.stdout || '') + (r.stderr || '');
  return { out, code: r.status === null ? -1 : r.status, tail: out.split(/\r?\n/).filter(Boolean).slice(-4).join(' | ') };
}

function num(re, out) { const m = out.match(re); return m ? parseInt(m[1], 10) : null; }

// Worst bench run for DISPLAY: lowest rate; tie -> lower raw hits. The old
// code took independent Math.mins over hits and totals, which could pair one
// run's hits with another run's total (10/11 + 11/20 -> bogus "10/11").
// pairs: [[hits, total], ...] (totals present).
function pickWorstRun(pairs) {
  let worst = null;
  for (const p of pairs) {
    const h = p[0];
    const t = p[1];
    if (typeof t !== 'number' || !(t > 0)) continue;
    if (!worst || h / t < worst.hits / worst.total ||
        (h / t === worst.hits / worst.total && h < worst.hits)) {
      worst = { hits: h, total: t };
    }
  }
  return worst;
}

function suite() {
  const s = { scores: {}, raw: {}, inconclusive: null };
  // 1. regression-check (local)
  let r = run(['node', path.join(CHECKS, 'regression-check.js')], cfg, 120000);
  s.raw.regression = r.tail;
  s.scores.regression = { pass: num(/RESULT:\s*(\d+) passed/, r.out), fail: num(/RESULT:\s*\d+ passed,\s*(\d+) failed/, r.out), exit: r.code };
  if (r.code !== 0 || s.scores.regression.pass === null) { s.inconclusive = `regression-check exit=${r.code}`; return s; }
  // 2. final-audit (local, API)
  r = run(['node', path.join(EVALS, 'final-audit.js')], cfg, 60000);
  s.raw.audit2 = r.tail;
  s.scores.audit2 = { ok: num(/RESULT:\s*(\d+) ok/, r.out), gap: num(/RESULT:\s*\d+ ok,\s*(\d+) gaps/, r.out), exit: r.code };
  if (r.code !== 0 || s.scores.audit2.ok === null) { s.inconclusive = `final-audit exit=${r.code}`; return s; }
  // 3. audit-lanes (local, API)
  r = run(['node', path.join(EVALS, 'audit-lanes.js')], cfg, 60000);
  s.raw.lanes = r.tail;
  s.scores.lanes = { exit: r.code };
  if (r.code !== 0) { s.inconclusive = `audit-lanes exit=${r.code}`; return s; }
  // 4. probe-corpus (local)
  r = run(['node', path.join(EVALS, 'probe-corpus.js')], cfg, 120000);
  s.raw.corpus = r.tail;
  s.scores.corpus = { probes: num(/probes:\s*(\d+)/, r.out), pass: num(/probes:\s*\d+\s+pass:\s*(\d+)/, r.out), fail: num(/pass:\s*\d+\s+fail:\s*(\d+)/, r.out), exit: r.code };
  if (r.code !== 0 || s.scores.corpus.fail !== 0) { s.inconclusive = `probe-corpus exit=${r.code}`; return s; }
  // 4b. skill-scan (local, content security). Exit 1 = HIGH findings = content
  //     regression -> recorded and rejected by compare(), NOT inconclusive.
  //     Only exit codes outside {0,1} (or unparseable output) are tool crashes.
  r = run(['node', path.join(CHECKS, 'skill-scan.js')], cfg, 120000);
  s.raw.scan = r.tail;
  const scanHigh = num(/SKILL-SCAN RESULT: files=\d+ high=(\d+)/, r.out);
  s.scores.scan = { findings: scanHigh, exit: r.code };
  if ((r.code !== 0 && r.code !== 1) || scanHigh === null) { s.inconclusive = `skill-scan exit=${r.code}`; return s; }
  // 4c. eval-team offline golden fixtures (local, <1s)
  r = run(['node', path.join(EVALS, 'eval-team.js')], cfg, 30000);
  s.raw.eval = r.tail;
  s.scores.eval = { exit: r.code };
  if (r.code !== 0) { s.inconclusive = `eval-team exit=${r.code}`; return s; }
  // 5. routing-bench (LIVE — model quota) unless --fast
  if (FAST) { s.scores.bench = null; return s; }
  const hits = [];
  const totals = [];
  for (let i = 0; i < K; i++) {
    r = run(['node', path.join(EVALS, 'routing-bench.js')], cfg, 900000);
    s.raw['bench_run' + (i + 1)] = r.tail;
    const m = r.out.match(/A \(2-grep current\): hit@1=(\d+)(?:\/(\d+))?/);
    if (r.code !== 0 || !m) { s.inconclusive = `routing-bench run${i + 1} exit=${r.code} (quota?)`; return s; }
    hits.push(parseInt(m[1], 10));
    totals.push(m[2] ? parseInt(m[2], 10) : null);
  }
  // Rate-based scoring: bench now emits hit@1=hits/total (derived cases can grow
  // the denominator). Total present in ALL runs -> compare rates; any missing
  // total (old format) -> null rate, compare falls back to raw hits.
  const allTotals = totals.every(t => t !== null);
  if (allTotals) {
    // Display pair = worst run by rate (tie -> lower hits); hit1_rate stays the
    // min of per-run rates and equals the display run's rate by construction.
    const display = pickWorstRun(hits.map((h, i) => [h, totals[i]]));
    s.scores.bench = {
      hit1_runs: hits,
      hit1_display: display,
      hit1_min: display.hits,
      hit1_total: display.total,
      hit1_rate: Math.min(...hits.map((h, i) => h / totals[i])),
      k: K, exit: 0,
    };
  } else {
    s.scores.bench = {
      hit1_min: Math.min(...hits),
      hit1_runs: hits,
      hit1_total: null, hit1_rate: null,
      k: K, exit: 0,
    };
  }
  return s;
}

function configHash() {
  const h = crypto.createHash('sha256');
  const hashFile = (p) => {
    if (!fs.existsSync(p)) return;
    h.update(path.relative(cfg, p).replace(/\\/g, '/')).update('\0').update(fs.readFileSync(p)).update('\0');
  };
  const hashDir = (dir, pred) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (['node_modules', '.git', 'ablate-results'].includes(e.name)) continue;
        hashDir(p, pred);
      } else if (pred(e.name)) {
        hashFile(p);
      }
    }
  };
  hashFile(path.join(cfg, 'AGENTS.md'));
  hashFile(path.join(cfg, 'installed-skills.json'));
  hashDir(path.join(cfg, 'agents'), n => n.endsWith('.md'));
  hashDir(path.join(cfg, 'commands'), n => n.endsWith('.md'));
  hashDir(path.join(cfg, 'plugins'), n => /\.(js|cjs)$/.test(n));
  hashDir(path.join(cfg, 'scripts'), n => n.endsWith('.js'));
  const skills = fs.readdirSync(path.join(cfg, 'skills')).filter(d => fs.existsSync(path.join(cfg, 'skills', d, 'SKILL.md'))).sort();
  const agents = fs.readdirSync(path.join(cfg, 'agents')).filter(f => f.endsWith('.md')).sort();
  const cmds = fs.readdirSync(path.join(cfg, 'commands')).filter(f => f.endsWith('.md')).sort();
  const digest = h.digest('hex');
  return { short: digest.slice(0, 8), full: digest, skill_dirs: skills.length, agent_files: agents.length, command_files: cmds.length };
}

function loadState(need) {
  if (!fs.existsSync(STATE)) { console.error(need ? 'STATE ERROR: no baseline. Run: node scripts/checks/harness-gate.js baseline' : 'No baseline (running without one is informational only).'); process.exit(need ? 2 : 0); }
  try {
    return JSON.parse(fs.readFileSync(STATE, 'utf8'));
  } catch (e) {
    console.error(`STATE CORRUPT: ${STATE} — restore or re-baseline`);
    process.exit(2);
  }
}

function printContrast(base, cur) {
  const benchStr = b => !b ? 'n/a(--fast)' : (b.hit1_rate != null ? `${b.hit1_min}/${b.hit1_total} (${(b.hit1_rate * 100).toFixed(1)}%)` : String(b.hit1_min));
  const rows = [
    ['regression pass/fail', `${base.scores.regression.pass}/${base.scores.regression.fail}`, `${cur.scores.regression.pass}/${cur.scores.regression.fail}`],
    ['audit2 ok/gap', `${base.scores.audit2.ok}/${base.scores.audit2.gap}`, `${cur.scores.audit2.ok}/${cur.scores.audit2.gap}`],
    ['corpus pass/fail', `${base.scores.corpus.pass}/${base.scores.corpus.fail}`, `${cur.scores.corpus.pass}/${cur.scores.corpus.fail}`],
    ['scan HIGH findings', base.scores.scan && base.scores.scan.findings != null ? String(base.scores.scan.findings) : '0 (absent)', cur.scores.scan && cur.scores.scan.findings != null ? String(cur.scores.scan.findings) : 'n/a'],
    ['bench hit@1 (min over k)', benchStr(base.scores.bench), benchStr(cur.scores.bench)],
    ['config hash', base.config_hash.short, cur.config_hash.short],
  ];
  console.log('\n=== CONTRAST (baseline -> current) ===');
  for (const [k, b, c] of rows) console.log(`  ${k.padEnd(26)} ${b.padEnd(10)} -> ${c}`);
}

function compare(base, cur) {
  const rejects = [];
  const inc = [];
  const g = (p, k) => cur.scores[p] && cur.scores[p][k];
  const b = (p, k) => base.scores[p] && base.scores[p][k];
  if (!cur.scores.bench && !FAST) inc.push('bench missing');
  // all-green is enforced by suite() already (any non-zero exit => inconclusive)
  if (g('regression', 'pass') < b('regression', 'pass')) rejects.push(`regression pass shrank ${b('regression', 'pass')} -> ${g('regression', 'pass')} (checks removed?)`);
  if (g('audit2', 'ok') < b('audit2', 'ok')) rejects.push(`audit2 ok shrank ${b('audit2', 'ok')} -> ${g('audit2', 'ok')}`);
  if (g('corpus', 'pass') < b('corpus', 'pass')) rejects.push(`corpus pass shrank ${b('corpus', 'pass')} -> ${g('corpus', 'pass')}`);
  // skill-scan: HIGH count must be 0 and must never grow. Absent baseline scan = 0 (not a shrink).
  const curScan = g('scan', 'findings');
  const baseScan = (base.scores.scan && base.scores.scan.findings) || 0;
  if (g('scan', 'exit') === 1) rejects.push(`skill-scan HIGH findings=${curScan} (content regression)`);
  else if (curScan != null && curScan > baseScan) rejects.push(`skill-scan HIGH findings grew ${baseScan} -> ${curScan}`);
  if (cur.scores.bench && base.scores.bench) {
    const cb = cur.scores.bench, bb = base.scores.bench;
    if (cb.hit1_rate != null && bb.hit1_rate != null) {
      // Rate-based: raw hit count tolerates denominator growth (11/20 would pass
      // vs baseline 11/11). Compare rates; both sides must have totals.
      if (cb.hit1_rate < bb.hit1_rate) rejects.push(`bench hit@1 rate dropped ${(bb.hit1_rate * 100).toFixed(1)}% (${bb.hit1_min}/${bb.hit1_total}) -> ${(cb.hit1_rate * 100).toFixed(1)}% (${cb.hit1_min}/${cb.hit1_total})`);
    } else if (cb.hit1_min < bb.hit1_min) {
      rejects.push(`bench hit@1 dropped ${bb.hit1_min} -> ${cb.hit1_min} (raw, no totals available)`);
    }
  }
  if (SIMFAIL) rejects.push('[simulate-fail] injected regression (test of reject branch)');
  return { rejects, inc };
}

// Atomic state write: temp file + rename. A crash mid-write previously left a
// truncated JSON that loadState reported as STATE CORRUPT, and recovery threw
// away baseline history. renameSync is atomic on the same volume, so readers
// see either the old complete file or the new complete file — never a partial.
function writeJsonAtomic(file, obj) {
  const tmp = file + '.tmp';
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2));
  fs.renameSync(tmp, file);
}

function savePending(result, cur) {
  const st = loadState(false) || {};
  // Do not clobber an existing full passing pending scorecard with a --fast (bench-free) pass
  if (result === 'pass' && !cur.scores.bench && st.pending && st.pending.result === 'pass' && st.pending.scorecard?.scores?.bench) {
    return;
  }
  st.pending = { at: new Date().toISOString(), result, scorecard: cur };
  writeJsonAtomic(STATE, st);
}

if (mode === 'baseline' && require.main === module) {
  if (FAST) {
    console.error('baseline requires full suite (bench floor must exist)');
    process.exit(2);
  }
  console.log('harness-gate: running full suite for BASELINE...');
  const prev = fs.existsSync(STATE) ? (() => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch { return null; } })() : null;
  const cur = suite();
  if (cur.inconclusive) { console.error('INCONCLUSIVE: ' + cur.inconclusive); console.error('  tail: ' + JSON.stringify(cur.raw)); process.exit(3); }
  cur.config_hash = configHash();
  cur.created_at = new Date().toISOString();
  delete cur.pending;
  const hist = (prev && Array.isArray(prev.baseline_history)) ? prev.baseline_history.slice() : [];
  if (prev && prev.config_hash) {
    const b = prev.scores?.bench;
    hist.push({
      at: prev.created_at,
      hash: prev.config_hash.short,
      regression: prev.scores?.regression?.pass ?? null,
      audit2: prev.scores?.audit2?.ok ?? null,
      corpus: prev.scores?.corpus?.pass ?? null,
      bench: b ? (b.hit1_rate != null ? `${b.hit1_min}/${b.hit1_total}` : String(b.hit1_min)) : null,
    });
  }
  cur.baseline_history = hist.slice(-20);
  writeJsonAtomic(STATE, cur);
  console.log(`BASELINE SAVED: hash=${cur.config_hash.short} regression=${cur.scores.regression.pass} audit2=${cur.scores.audit2.ok} corpus=${cur.scores.corpus.pass} bench=${cur.scores.bench ? cur.scores.bench.hit1_min : 'skipped'} history=${cur.baseline_history.length}`);
  process.exit(0);
}

if (mode === 'check' && require.main === module) {
  const base = loadState(true);
  console.log(`harness-gate: CHECK vs baseline ${base.config_hash.short} (${base.created_at})${FAST ? ' [fast: no bench]' : ''}${K > 1 ? ` [k=${K}]` : ''}...`);
  const cur = suite();
  if (cur.inconclusive) {
    console.log('INCONCLUSIVE: ' + cur.inconclusive + ' — not a pass, not a reject. Retry when tool/quota healthy.');
    savePending('inconclusive', cur);
    process.exit(3);
  }
  cur.config_hash = configHash();
  const { rejects, inc } = compare(base, cur);
  printContrast(base, cur);
  if (inc.length) console.log('notes: ' + inc.join('; '));
  const shIdx = args.indexOf('--allow-shrink');
  if (shIdx >= 0 && rejects.length) {
    const kept = rejects.filter(r => !/^bench hit@1 (rate )?dropped/.test(r));
    if (kept.length !== rejects.length) {
      cur.shrink_reason = args[shIdx + 1] || 'no reason given';
      rejects.length = 0; rejects.push(...kept);
      console.log(`NOTE: bench drop accepted via --allow-shrink: ${cur.shrink_reason}`);
    }
  }
  if (rejects.length) {
    console.log('\nRESULT: REJECT — do not adopt:');
    rejects.forEach(r => console.log('  - ' + r));
    savePending('reject', cur);
    process.exit(1);
  }
  console.log('\nRESULT: PASS — safe to adopt (run `adopt` to promote this scorecard to baseline).');
  savePending('pass', cur);
  process.exit(0);
}

if (mode === 'adopt' && require.main === module) {
  const st = loadState(true);
  if (!st.pending || st.pending.result !== 'pass') {
    console.error('ADOPT BLOCKED: no passing `check` recorded' + (st.pending ? ` (last: ${st.pending.result})` : ''));
    process.exit(2);
  }
  const cur = st.pending.scorecard;
  if (!cur.scores.bench && st.scores.bench) {
    console.error('ADOPT BLOCKED: baseline has bench score but pending check was --fast. Run a full `check` first.');
    process.exit(2);
  }
  const shrink = [];
  const s = (p, k) => (cur.scores[p] || {})[k], bs = (p, k) => (st.scores[p] || {})[k];
  if (s('regression', 'pass') < bs('regression', 'pass')) shrink.push('regression checks');
  if (s('audit2', 'ok') < bs('audit2', 'ok')) shrink.push('audit2 checks');
  if (s('corpus', 'pass') < bs('corpus', 'pass')) shrink.push('corpus coverage');
  if ((s('scan', 'findings') || 0) > (bs('scan', 'findings') || 0)) shrink.push('scan findings');
  if (cur.scores.bench && st.scores.bench) {
    const cb = cur.scores.bench, bb = st.scores.bench;
    if (cb.hit1_rate != null && bb.hit1_rate != null) {
      if (cb.hit1_rate < bb.hit1_rate) shrink.push(`bench rate ${(bb.hit1_rate * 100).toFixed(1)}%->${(cb.hit1_rate * 100).toFixed(1)}%`);
    } else if (cb.hit1_min < bb.hit1_min) shrink.push('bench hits');
  }
  const reasonIdx = args.indexOf('--allow-shrink');
  const inherited = cur.shrink_reason; // recorded by `check --allow-shrink`
  if (shrink.length && reasonIdx < 0 && !inherited) {
    console.error('ADOPT BLOCKED: scorecard shrank (' + shrink.join(', ') + '). If intentional: --allow-shrink <reason>');
    process.exit(1);
  }
  const note = shrink.length ? ` [shrink allowed: ${args[reasonIdx + 1] || inherited || 'no reason given'}]` : '';
  delete cur.shrink_reason;
  delete st.pending;
  const benchField = b => (b ? (b.hit1_rate != null ? `${b.hit1_min}/${b.hit1_total}` : String(b.hit1_min)) : null);
  const keep = { ...cur, created_at: new Date().toISOString(), baseline_history: (st.baseline_history || []).concat([{ at: st.created_at, hash: st.config_hash.short, regression: st.scores.regression.pass, audit2: st.scores.audit2.ok, corpus: st.scores.corpus.pass, bench: benchField(st.scores.bench) }]).slice(-20) };
  writeJsonAtomic(STATE, keep);
  console.log(`ADOPTED: new baseline hash=${keep.config_hash.short} regression=${keep.scores.regression.pass} audit2=${keep.scores.audit2.ok} corpus=${keep.scores.corpus.pass} bench=${benchField(keep.scores.bench) || 'skipped'}${note}`);
  console.log('Paste into the DECISIONS entry: contrast table above + this hash.');
  process.exit(0);
}

if (require.main === module) {
  console.error('usage: harness-gate.js baseline | check [--fast] [--k N] [--simulate-fail] [--allow-shrink <reason>] | adopt [--allow-shrink <reason>]');
  process.exit(2);
}

// Exported for unit tests (require.main guard above keeps CLI behavior intact).
module.exports = { pickWorstRun, compare };
