// weekly-review.js — one-command weekly auto-review ritual.
// Aggregates the setup's self-improvement data sources (MISROUTES.md,
// TELEMETRY.jsonl, harness-gate.json, installed-skills.json / skills/) into a
// Markdown report with a deterministic, prioritized fix list.
//
// Usage:
//   node scripts/checks/weekly-review.js [--json] [--since <iso-date>]
//   node scripts/checks/weekly-review.js --telemetry <p> --misroutes <p> --gate <p>   (test/dev overrides)
//
// Exit codes: 0 = report generated (even with all sources missing),
//             1 = internal error only.
const fs = require('fs');
const path = require('path');

const cfg = path.resolve(__dirname, '..', '..');
const SKILLS_DIR = path.join(cfg, 'skills');

// ---- CLI ----------------------------------------------------------------
const argv = process.argv.slice(2);
const has = f => argv.includes(f);
const val = (f, d) => { const i = argv.indexOf(f); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };

const JSON_OUT = has('--json');
const TELEMETRY_P = val('--telemetry', path.join(cfg, '.opencode-memory', 'TELEMETRY.jsonl'));
const MISROUTES_P = val('--misroutes', path.join(cfg, '.opencode-memory', 'MISROUTES.md'));
const GATE_P = val('--gate', path.join(cfg, '.opencode-memory', 'harness-gate.json'));
const REGISTRY_P = val('--registry', path.join(cfg, 'installed-skills.json')); // dev flag

let SINCE = val('--since', null);
SINCE = SINCE ? new Date(SINCE) : new Date(Date.now() - 7 * 864e5);
if (isNaN(SINCE.getTime())) SINCE = new Date(Date.now() - 7 * 864e5);
const SINCE_MS = SINCE.getTime();
const SINCE_ISO = SINCE.toISOString();

// Routing-trajectory telemetry (skill_loaded / subagent_spawned) starts here.
const TRAJECTORY_START = '2026-12-13';

// ---- source reading (never throws) --------------------------------------
function readSource(name, p, isDir) {
  const rec = { name, path: p, ok: false, reason: null, mtime: null, lines: null, entries: null };
  try {
    const st = fs.statSync(p);
    rec.mtime = st.mtime.toISOString();
    if (isDir) {
      rec.entries = fs.readdirSync(p).length;
      rec.ok = true;
      return { rec, content: null };
    }
    const content = fs.readFileSync(p, 'utf8');
    rec.lines = content.split(/\r?\n/).length;
    rec.ok = true;
    return { rec, content };
  } catch (e) {
    rec.reason = e.code || e.message;
    return { rec, content: null };
  }
}

const unavailable = reason => ({ status: 'unavailable', reason });

// ---- section 1: MISROUTES clusters --------------------------------------
// Taxonomy: first regex match wins (case-insensitive, on the note field).
const TAXONOMY = [
  ['missing-signal', /no signal|no lane|nothing matched|no skill/i],
  ['keyword-collision', /matched wrong|collision|ambiguous|two lanes/i],
  ['tier-misplacement', /wrong tier|fast-path|priority|\btier\b/i],
  ['skill-missing', /skill not found|doesn'?t exist|missing skill/i],
  ['wrong-skill', /fired|wrong/i],
];
const CAT_ORDER = ['missing-signal', 'keyword-collision', 'tier-misplacement', 'skill-missing', 'wrong-skill', 'unclassified'];
const classify = note => {
  for (const [name, re] of TAXONOMY) if (re.test(note)) return name;
  return 'unclassified';
};

function sectionMisroutes(content) {
  if (content == null) return unavailable('misroutes source unreadable');
  const lines = content.split(/\r?\n/);
  const logIdx = lines.findIndex(l => /^##\s+Log\b/.test(l));
  const body = logIdx >= 0 ? lines.slice(logIdx + 1) : lines;
  const entries = [];
  for (const raw of lines.length && logIdx >= 0 ? body : lines) {
    const line = raw.trim();
    if (!line) continue;
    const parts = line.split('|');
    if (parts.length < 5) continue;
    const ts = parts[0].trim();
    const verdict = parts[3].trim().toLowerCase();
    if (!/^\d{4}-\d{2}-\d{2}/.test(ts)) continue;
    if (!/^(yes|no|partial)$/.test(verdict)) continue;
    const d = Date.parse(ts);
    if (!isNaN(d) && d < SINCE_MS) continue;
    entries.push({
      raw: line, ts, gist: parts[1].trim(), fired: parts[2].trim(), verdict,
      note: parts.slice(4).join('|').trim(),
    });
  }
  if (entries.length === 0) return { status: 'empty', total: 0, right_hits: 0, categories: {} };

  const categories = {};
  for (const c of CAT_ORDER) categories[c] = { count: 0, lines: [] };
  let rightHits = 0;
  for (const e of entries) {
    if (e.verdict === 'yes') { rightHits++; continue; }
    const cat = classify(e.note);
    categories[cat].count++;
    categories[cat].lines.push(e.raw);
  }
  return { status: 'ok', total: entries.length, right_hits: rightHits, categories };
}

// ---- section 2: telemetry lane histogram --------------------------------
function parseEvents(content) {
  if (content == null) return { events: [], bad: 0 };
  const events = [];
  let bad = 0;
  for (const raw of content.split(/\r?\n/)) {
    const l = raw.trim();
    if (!l) continue;
    let o;
    try { o = JSON.parse(l); } catch { bad++; continue; }
    if (o && typeof o.event === 'string') events.push(o);
  }
  return { events, bad };
}

function topCount(list, key, n) {
  const m = new Map();
  for (const x of list) {
    const k = x[key];
    if (typeof k !== 'string' || !k) continue;
    m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()]
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, n);
}

function sectionTelemetry(parsed) {
  if (!parsed) return unavailable('telemetry source unreadable');
  const scoped = parsed.events.filter(e => { const t = Date.parse(e.ts); return isNaN(t) || t >= SINCE_MS; });
  const skillLoaded = scoped.filter(e => e.event === 'skill_loaded');
  const spawned = scoped.filter(e => e.event === 'subagent_spawned');
  const sessions = new Set();
  for (const e of scoped) if (typeof e.session === 'string' && e.session) sessions.add(e.session);
  if (skillLoaded.length === 0 && spawned.length === 0) {
    return { status: 'no-events', scope: `since ${TRAJECTORY_START}`, top_skills: [], top_agents: [], sessions: 0, skill_loaded_total: 0, spawned_total: 0 };
  }
  return {
    status: 'ok',
    scope: `since ${TRAJECTORY_START}`,
    skill_loaded_total: skillLoaded.length,
    spawned_total: spawned.length,
    top_skills: topCount(skillLoaded, 'skill', 15),
    top_agents: topCount(spawned, 'agent', 15),
    sessions: sessions.size,
  };
}

// ---- section 3: gate history --------------------------------------------
function num(v) { return typeof v === 'number' && isFinite(v) ? v : null; }
// history/baseline bench may be a raw number (pre-2026-12-14) or "hits/total"
// string (rate-era) -> {hits, total}. Display keeps the raw value.
function parseBench(v) {
  if (typeof v === 'number' && isFinite(v)) return { hits: v, total: null };
  if (typeof v === 'string') {
    const m = v.trim().match(/^(\d+)\s*\/\s*(\d+)$/);
    if (m) return { hits: +m[1], total: +m[2] };
    const n = v.trim().match(/^(\d+)$/);
    if (n) return { hits: +n[1], total: null };
  }
  return null;
}
const pct = p => ((p.hits / p.total) * 100).toFixed(1) + '%';
const pairStr = p => (p.total != null ? `${p.hits}/${p.total}` : String(p.hits));
// Decline report: rates when both sides have totals, else raw hits.
const declineStr = d => (d.mode === 'rate'
  ? `${d.from} -> ${d.to} (${d.from_raw} -> ${d.to_raw})`
  : `${d.from} -> ${d.to}`);

function sectionGate(content) {
  if (content == null) return unavailable('gate source unreadable');
  let g;
  try { g = JSON.parse(content); } catch (e) { return unavailable('gate JSON parse: ' + (e.message || e)); }
  const s = (g && g.scores) || {};
  const bench = s.bench || null;
  const benchParsed = bench && num(bench.hit1_min) != null
    ? { hits: num(bench.hit1_min), total: num(bench.hit1_total) }
    : null;
  const baseline = {
    created_at: g.created_at || null,
    hash: (g.config_hash && g.config_hash.short) || null,
    regression: s.regression ? { pass: num(s.regression.pass), fail: num(s.regression.fail) } : null,
    audit2: s.audit2 ? { ok: num(s.audit2.ok), gap: num(s.audit2.gap) } : null,
    corpus: s.corpus ? { probes: num(s.corpus.probes), pass: num(s.corpus.pass), fail: num(s.corpus.fail) } : null,
    bench: benchParsed ? pairStr(benchParsed) : null,
  };
  // Corrupt entries (null, scalars) inside baseline_history must never throw:
  // exit-0-on-corrupt-source is a hard requirement.
  const history = Array.isArray(g.baseline_history)
    ? g.baseline_history
        .filter(h => h && typeof h === 'object')
        .map(h => ({
          at: h.at || null, hash: h.hash || null,
          regression: num(h.regression), audit2: num(h.audit2), corpus: num(h.corpus),
          bench: h.bench != null ? h.bench : null,
        }))
    : [];

  // bench trend: history values, then the current baseline (always newest).
  // Keep raw display value + parsed {hits,total} per entry.
  const seq = [];
  for (const h of history) {
    const p = parseBench(h.bench);
    if (p) seq.push({ raw: h.bench, ...p });
  }
  if (benchParsed) seq.push({ raw: baseline.bench, ...benchParsed });
  let bench_decline = null;
  if (seq.length >= 2) {
    const a = seq[seq.length - 2];
    const b = seq[seq.length - 1];
    // Both sides carry totals -> compare rates (11/11 -> 15/25 is a decline
    // 100% -> 60% even though raw hits grew). Otherwise compare raw hits.
    const rateMode = a.total != null && b.total != null && a.total > 0 && b.total > 0;
    const down = rateMode ? (b.hits / b.total) < (a.hits / a.total) : b.hits < a.hits;
    if (down) {
      bench_decline = rateMode
        ? { mode: 'rate', from: pct(a), to: pct(b), from_raw: pairStr(a), to_raw: pairStr(b), values: seq.map(x => x.raw) }
        : { mode: 'hits', from: a.hits, to: b.hits, values: seq.map(x => x.raw) };
    }
  }

  const pending = g.pending && typeof g.pending === 'object'
    ? { result: g.pending.result || null, at: g.pending.at || null }
    : null;

  return { status: 'ok', baseline, history, pending, bench_decline };
}

// ---- section 4: dead-skill report ---------------------------------------
function loadRegistry() {
  try {
    const j = JSON.parse(fs.readFileSync(REGISTRY_P, 'utf8'));
    const names = j && j.skills && Array.isArray(j.skills.names) ? j.skills.names : null;
    if (names && names.length) return { names, via: path.basename(REGISTRY_P) };
  } catch { /* fall through to dir listing */ }
  const st = fs.statSync(SKILLS_DIR); // throws -> handled by caller
  const names = fs.readdirSync(SKILLS_DIR, { withFileTypes: true })
    .filter(d => d.isDirectory()).map(d => d.name);
  if (!names.length) throw new Error('skills dir empty');
  return { names, via: 'skills/ dir listing' };
}

function sectionDeadSkills(telemetryParsed) {
  if (!telemetryParsed) return unavailable('telemetry source unreadable (no loaded-skill set)');
  let reg;
  try { reg = loadRegistry(); } catch (e) { return unavailable('registry: ' + (e.code || e.message)); }
  // All-time skill_loaded events (trajectory starts ' + TRAJECTORY_START + ').
  const loaded = new Set();
  for (const e of telemetryParsed.events) {
    if (e.event === 'skill_loaded' && typeof e.skill === 'string') loaded.add(e.skill.toLowerCase());
  }
  const never = reg.names.filter(n => !loaded.has(String(n).toLowerCase()));
  const CAP = 30;
  return {
    status: 'ok',
    registry_via: reg.via,
    registry_count: reg.names.length,
    loaded_count: loaded.size,
    never_loaded_count: never.length,
    shown: never.slice(0, CAP),
    more: Math.max(0, never.length - CAP),
    caveat: `Telemetry window is 1-2 weeks (routing trajectory starts ${TRAJECTORY_START}) — weak signal. Candidates for review, NOT auto-archive.`,
  };
}

// ---- section 5: prioritized fix list -------------------------------------
function buildFixes(r) {
  const fixes = [];
  if (r.gate.status === 'ok' && r.gate.pending && r.gate.pending.result === 'reject') {
    fixes.push({
      priority: 'P0',
      action: `gate pending is REJECT (${r.gate.pending.at}) — re-run node scripts/checks/harness-gate.js check, fix, then adopt`,
      evidence: `${path.basename(GATE_P)} pending.result=reject`,
    });
  }
  if (r.misroutes.status === 'ok') {
    for (const cat of ['missing-signal', 'keyword-collision', 'tier-misplacement', 'skill-missing', 'wrong-skill']) {
      const c = r.misroutes.categories[cat];
      if (c && c.count >= 2) {
        fixes.push({
          priority: 'P1',
          action: `fix lane row for ${cat} (${c.count} misroutes)`,
          evidence: `MISROUTES.md (${c.count} lines)`,
        });
      }
    }
    const un = r.misroutes.categories['unclassified'];
    if (un && un.count >= 1) {
      fixes.push({
        priority: 'P1',
        action: `classify ${un.count} unclassified misroute note(s) manually (needs-manual)`,
        evidence: `MISROUTES.md (${un.count} lines)`,
      });
    }
  }
  if (r.dead_skills.status === 'ok' && r.dead_skills.never_loaded_count > 50) {
    fixes.push({
      priority: 'P2',
      action: `registry review: ${r.dead_skills.never_loaded_count} skills never loaded — candidates only, no auto-archive`,
      evidence: `${r.dead_skills.registry_via} (${r.dead_skills.never_loaded_count} names)`,
    });
  }
  if (r.gate.status === 'ok' && r.gate.bench_decline) {
    fixes.push({
      priority: 'P2',
      action: `investigate bench decline ${declineStr(r.gate.bench_decline)}`,
      evidence: `${path.basename(GATE_P)} baseline_history bench`,
    });
  }
  return fixes;
}

// ---- markdown rendering --------------------------------------------------
function fmt(v) { return v === null || v === undefined ? 'n/a' : String(v); }

function renderMarkdown(r) {
  const L = [];
  L.push(`# Weekly auto-review — ${r.generated_at}`);
  L.push('');
  L.push(`Scope: since ${r.since} (default = 7 days).`);
  L.push('');

  L.push('## 1. MISROUTES clusters');
  L.push('');
  if (r.misroutes.status === 'unavailable') {
    L.push(`unavailable (${r.misroutes.reason})`);
  } else if (r.misroutes.status === 'empty') {
    L.push('Log empty — no misroute lines in scope. Nothing to cluster.');
  } else {
    const m = r.misroutes;
    L.push(`Total lines: ${m.total} | right-hits (yes): ${m.right_hits} | wrong (no/partial): ${m.total - m.right_hits}`);
    L.push('');
    L.push('| category | count |');
    L.push('|---|---|');
    for (const cat of CAT_ORDER) if (m.categories[cat].count > 0) L.push(`| ${cat} | ${m.categories[cat].count} |`);
    for (const cat of CAT_ORDER) {
      const c = m.categories[cat];
      if (!c.count) continue;
      L.push('');
      L.push(`### ${cat} (${c.count})`);
      for (const line of c.lines) L.push(`- \`${line}\``);
    }
  }
  L.push('');

  L.push('## 2. Telemetry lane histogram');
  L.push('');
  if (r.telemetry.status === 'unavailable') {
    L.push(`unavailable (${r.telemetry.reason})`);
  } else if (r.telemetry.status === 'no-events') {
    L.push(`No routing events (skill_loaded / subagent_spawned) in scope — histogram empty. Trajectory events exist only since ${TRAJECTORY_START}.`);
  } else {
    const t = r.telemetry;
    L.push(`skill_loaded: ${t.skill_loaded_total} | subagent_spawned: ${t.spawned_total} | sessions touched: ${t.sessions} (scope: ${t.scope})`);
    L.push('');
    L.push('Top skills loaded:');
    L.push('');
    L.push('| skill | count |');
    L.push('|---|---|');
    for (const x of t.top_skills) L.push(`| ${x.name} | ${x.count} |`);
    L.push('');
    L.push('Top subagents spawned:');
    L.push('');
    L.push('| agent | count |');
    L.push('|---|---|');
    for (const x of t.top_agents) L.push(`| ${x.name} | ${x.count} |`);
    L.push('');
    L.push(`Routing-trajectory events start ${TRAJECTORY_START}; "never loaded" claims below are scoped since ${TRAJECTORY_START}.`);
  }
  L.push('');

  L.push('## 3. Gate history');
  L.push('');
  if (r.gate.status === 'unavailable') {
    L.push(`unavailable (${r.gate.reason})`);
  } else {
    const b = r.gate.baseline;
    L.push(`Current baseline: hash ${fmt(b.hash)}, created ${fmt(b.created_at)}, regression ${fmt(b.regression && b.regression.pass)}/${fmt(b.regression && b.regression.fail)}, audit2 ${fmt(b.audit2 && b.audit2.ok)}/${fmt(b.audit2 && b.audit2.gap)}, corpus ${fmt(b.corpus && b.corpus.pass)}/${fmt(b.corpus && b.corpus.probes)}, bench hit@1=${fmt(b.bench)}`);
    L.push('');
    if (r.gate.history.length) {
      L.push('| at | hash | regression | audit2 | corpus | bench |');
      L.push('|---|---|---|---|---|---|');
      for (const h of r.gate.history) {
        L.push(`| ${fmt(h.at)} | ${fmt(h.hash)} | ${fmt(h.regression)} | ${fmt(h.audit2)} | ${fmt(h.corpus)} | ${fmt(h.bench)} |`);
      }
      L.push('');
    } else {
      L.push('No baseline_history entries.');
      L.push('');
    }
    L.push(r.gate.pending ? `Pending: ${r.gate.pending.result} @ ${fmt(r.gate.pending.at)}` : 'Pending: none');
    L.push('');
    if (r.gate.bench_decline) {
      L.push(`Bench trend: ${r.gate.bench_decline.values.join(' -> ')} — declined (${declineStr(r.gate.bench_decline)}).`);
    } else {
      L.push('Bench trend: no decline detected.');
    }
  }
  L.push('');

  L.push('## 4. Dead-skill report');
  L.push('');
  if (r.dead_skills.status === 'unavailable') {
    L.push(`unavailable (${r.dead_skills.reason})`);
  } else {
    const d = r.dead_skills;
    L.push(`Registry: ${d.registry_count} names (via ${d.registry_via}). Loaded in skill_loaded events: ${d.loaded_count}. Never loaded since ${TRAJECTORY_START}: ${d.never_loaded_count}.`);
    L.push('');
    for (const n of d.shown) L.push(`- ${n}`);
    if (d.more > 0) L.push(`- +${d.more} more`);
    L.push('');
    L.push(`Caveat: ${d.caveat}`);
  }
  L.push('');

  L.push('## 5. Prioritized fix list');
  L.push('');
  if (r.fixes.length === 0) {
    L.push('no automated findings — review sections manually.');
  } else {
    r.fixes.forEach((f, i) => {
      L.push(`${i + 1}. [${f.priority}] ${f.action} — evidence: ${f.evidence}`);
    });
  }
  L.push('');

  L.push('## 6. Provenance');
  L.push('');
  L.push('| source | mtime | lines/entries | status |');
  L.push('|---|---|---|---|');
  for (const s of r.sources) {
    const lines = s.lines !== null ? s.lines : (s.entries !== null ? `${s.entries} entries` : 'n/a');
    L.push(`| ${s.name} | ${fmt(s.mtime)} | ${lines} | ${s.ok ? 'read' : 'unavailable (' + s.reason + ')'} |`);
  }
  L.push('');
  L.push(r.footer.apply);
  return L.join('\n');
}

// ---- main ----------------------------------------------------------------
function main() {
  const srcMis = readSource('MISROUTES.md', MISROUTES_P, false);
  const srcTel = readSource('TELEMETRY.jsonl', TELEMETRY_P, false);
  const srcGate = readSource('harness-gate.json', GATE_P, false);
  const srcReg = readSource('installed-skills.json', REGISTRY_P, false);
  const srcSkillsDir = readSource('skills/', SKILLS_DIR, true);
  const { rec: recMis, content: cMis } = srcMis;
  const { rec: recTel, content: cTel } = srcTel;
  const { rec: recGate, content: cGate } = srcGate;

  let telCombined = cTel || '';
  for (const suffix of ['.2', '.1']) {
    const p = TELEMETRY_P + suffix;
    try { if (fs.existsSync(p)) telCombined = fs.readFileSync(p, 'utf8') + '\n' + telCombined; } catch {}
  }
  const telemetryParsed = recTel.ok ? parseEvents(telCombined) : null;

  const report = {
    generated_at: new Date().toISOString(),
    since: SINCE_ISO,
    misroutes: recMis.ok ? sectionMisroutes(cMis) : unavailable(recMis.reason),
    telemetry: telemetryParsed ? sectionTelemetry(telemetryParsed) : unavailable(recTel.reason),
    gate: recGate.ok ? sectionGate(cGate) : unavailable(recGate.reason),
    dead_skills: telemetryParsed ? sectionDeadSkills(telemetryParsed) : unavailable(recTel.reason),
    sources: [recMis, recTel, recGate, srcReg.rec, srcSkillsDir.rec],
    footer: null,
  };
  report.fixes = buildFixes(report);
  report.footer = {
    generated_at: report.generated_at,
    apply: 'Apply fixes only via harness-gate: edit -> check -> adopt.',
  };

  if (JSON_OUT) {
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } else {
    process.stdout.write(renderMarkdown(report) + '\n');
  }
}

try {
  main();
  process.exit(0);
} catch (e) {
  process.stderr.write('weekly-review: internal error: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
}
