// misroute-to-bench.js - turn MISROUTES.md log entries into routing-bench cases.
// The routing benchmark permanently learns from every observed routing mistake.
//
// Usage:
//   node scripts/evals/misroute-to-bench.js [--file <misroutes.md>] [--dry-run]
//     --file   MISROUTES source (default: <config-root>/.opencode-memory/MISROUTES.md)
//     --dry-run  print derived cases + needs-manual, write nothing
//
// Log format (append-only, never rewritten by this script):
//   ISO ts | task gist (<=10 words) | lane/skill fired | correct? yes/no/partial | note
// Notes may contain `|`: fields 5+ are rejoined (same as weekly-review.js).
// Only the `## Log` section is parsed; parsing stops at the next `## ` heading.
// Only `no` / `partial` lines become cases. `expected` is extracted from the note
// and MUST resolve against installed-skills.json names (the bench routing surface,
// i.e. the registry of skills agents actually load) - never guessed: a
// skill-shaped name outside the registry is reported as needs-manual with reason
// `not in registry`; multiple registry names without an explicit cue
// (expected/should/must/instead/correct ...) are also needs-manual. Malformed
// lines go under parse-skipped (raw line + reason) and never abort the run.
//
// Exit codes: 0 = success (incl. parse-skips / nothing to convert),
//             1 = structurally broken input (no `## Log` section, unreadable IO),
//             2 = MISROUTES source missing.
const fs = require('fs');
const path = require('path');

const CFG = path.resolve(__dirname, '..', '..');
const DEFAULT_FILE = path.join(CFG, '.opencode-memory', 'MISROUTES.md');
const DEFAULT_OUT = path.join(__dirname, 'bench-cases-derived.json');
const REGISTRY = path.join(CFG, 'installed-skills.json');
const BENCH = path.join(__dirname, 'routing-bench.js');

const argv = process.argv.slice(2);
const opt = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : dflt; };
const DRY = argv.includes('--dry-run');
const FILE = opt('--file', DEFAULT_FILE);
const OUT = opt('--out', DEFAULT_OUT);

function die(code, msg) {
  console.error(`misroute-to-bench: ERROR: ${msg}`);
  process.exit(code);
}

// ---- valid skill names: installed-skills.json (the registry) is the ONLY
// bench-valid `expected` surface - ECC-Catalog and the skills/ dir are NOT.
function loadSkills() {
  let reg;
  try {
    reg = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
  } catch (e) {
    return die(1, `registry unreadable (${REGISTRY}): ${e.message}`);
  }
  const names = reg && reg.skills && Array.isArray(reg.skills.names) ? reg.skills.names : null;
  if (!names || names.length === 0) die(1, 'no skills parsed from registry');
  return new Set(names);
}

// ---- built-in bench case ids, so derived slugs never collide with them ----
function loadBuiltinIds() {
  try {
    const src = fs.readFileSync(BENCH, 'utf8');
    return new Set([...src.matchAll(/\bid:\s*'([^']+)'/g)].map(m => m[1]));
  } catch (e) {
    console.error(`misroute-to-bench: warning: bench unreadable, built-in id dedup skipped: ${e.message}`);
    return new Set();
  }
}

// ---- parse the `## Log` section (per-line tolerant, weekly-review.js style) ----
function parseLog(text) {
  const lines = text.split(/\r?\n/);
  let start = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s+Log\s*$/i.test(lines[i].trim())) { start = i; break; }
  }
  if (start < 0) die(1, 'no "## Log" section found in source');
  const entries = [];
  const skipped = [];
  for (let i = start + 1; i < lines.length; i++) {
    const raw = lines[i];
    const t = raw.trim();
    if (!t) continue;
    if (/^##\s/.test(t)) break; // any new `## ` section ends the log (checked FIRST)
    if (t.startsWith('#')) continue; // other heading lines are skippable, not fatal
    if (!t.includes('|')) continue; // free text (e.g. "(empty until first real task)")
    const f = t.split('|').map(s => s.trim());
    if (f.length < 5) {
      skipped.push({ lineNo: i + 1, raw: t, reason: `expected >=5 '|'-separated fields, got ${f.length}` });
      continue;
    }
    const [ts, gist, fired, verdictRaw] = f;
    const note = f.slice(4).join('|').trim(); // notes may contain '|'
    const verdict = verdictRaw.toLowerCase();
    if (!/^(yes|no|partial)$/.test(verdict)) {
      skipped.push({ lineNo: i + 1, raw: t, reason: `bad verdict "${verdictRaw}" (want yes|no|partial)` });
      continue;
    }
    if (!ts || !gist) {
      skipped.push({ lineNo: i + 1, raw: t, reason: 'empty ts or gist' });
      continue;
    }
    entries.push({ lineNo: i + 1, raw: t, ts, gist, fired, verdict, note });
  }
  return { entries, skipped };
}

// ---- greps: gist tokens, stopwords dropped, >=3 chars, deduped, cap 4 ----
const STOP = new Set(['the', 'a', 'an', 'my', 'for', 'and', 'to', 'of', 'in', 'on', 'with',
  'that', 'this', 'it', 'is', 'be', 'want', 'need', 'make', 'some', 'when', 'not', 'from', 'our', 'we', 'you']);
function deriveGreps(gist, lineNo) {
  const raw = gist.split(/[^A-Za-z0-9]+/).filter(Boolean);
  if (raw.length === 0) return null; // caller reports under needs-manual, never dies
  const kept = [...new Set(raw.map(t => t.toLowerCase()).filter(t => t.length >= 3 && !STOP.has(t)))].slice(0, 4);
  if (kept.length >= 1) return kept;
  return [...new Set(raw)].sort((a, b) => b.length - a.length).slice(0, 2); // 2 longest raw tokens
}

// ---- expected skill from note; null => needs-manual (never guess) ----
// Registry names are the only valid `expected`. A skill-shaped name outside the
// registry yields needs-manual `not in registry` (would guarantee a bench miss).
function extractExpected(note, registryCanon) {
  const hits = [];
  const re = /[A-Za-z0-9][A-Za-z0-9._+-]*/g;
  let m;
  while ((m = re.exec(note))) {
    const c = registryCanon.get(m[0].toLowerCase());
    if (c) hits.push({ name: c, idx: m.index });
  }
  if (hits.length === 1) return { expected: hits[0].name };
  if (hits.length > 1) {
    // multiple registry skills named: only an explicit cue picks one (finding 4)
    const cue = /\b(expected|should|should've|should have|must|belongs|correct|right|wanted|needed|instead of|would be)\b/gi;
    let best = null;
    let c;
    while ((c = cue.exec(note))) {
      const after = c.index + c[0].length;
      for (const h of hits) {
        if (h.idx >= after && h.idx - after <= 40 && (!best || h.idx < best.idx)) best = h;
      }
    }
    if (best) return { expected: best.name };
    return { manual: 'multiple registry skills named, no cue' };
  }
  // 0 registry hits: a hyphenated skill-shaped token means the note names
  // something that exists (or was expected) outside the registry.
  const shaped = note.match(/[a-z][a-z0-9]+(?:-[a-z0-9]+)+/g);
  if (shaped && shaped.some(t => !registryCanon.has(t))) return { manual: 'not in registry' };
  return { manual: 'no valid skill in note' };
}

function slugify(s) {
  let out = s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (out.length > 64) out = out.slice(0, 64).replace(/-+$/, '');
  return out;
}

// ================= main =================
const registry = loadSkills();
const registryCanon = new Map([...registry].map(n => [n.toLowerCase(), n]));
const usedIds = loadBuiltinIds();

let text;
try {
  text = fs.readFileSync(FILE, 'utf8');
} catch (e) {
  if (e.code === 'ENOENT') die(2, `MISROUTES source missing: ${FILE}`);
  die(1, `cannot read ${FILE}: ${e.message}`);
}
const { entries, skipped: parseSkipped } = parseLog(text);

let prev = { generated_at: null, converted: [], cases: [] };
if (fs.existsSync(OUT)) {
  try {
    prev = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  } catch (e) {
    die(1, `existing output corrupt/unreadable (${OUT}): ${e.message}`);
  }
  if (!Array.isArray(prev.converted) || !Array.isArray(prev.cases)) {
    die(1, `existing output has wrong shape (${OUT}): need converted[] and cases[]`);
  }
}
const converted = new Set(prev.converted);
for (const c of prev.cases) if (c && typeof c.id === 'string') usedIds.add(c.id);

const selected = entries.filter(e => e.verdict !== 'yes'); // skip `yes`
const newCases = [];
const newKeys = [];
const needsManual = [];
let alreadyConverted = 0;
for (const e of selected) {
  const key = `${e.ts}|${e.gist}`; // composite key: same ts, different gist = distinct line
  if (converted.has(key)) { alreadyConverted++; continue; }
  const r = extractExpected(e.note, registryCanon);
  if (!r.expected) { needsManual.push({ ...e, reason: r.manual }); continue; } // human fills it, never guessed
  const greps = deriveGreps(e.gist, e.lineNo);
  if (!greps) { needsManual.push({ ...e, reason: 'gist has no alphanumeric tokens' }); continue; }
  const base = slugify(e.gist) || 'misroute';
  let id = base;
  for (let n = 2; usedIds.has(id); n++) id = `${base}-${n}`;
  usedIds.add(id);
  newCases.push({
    id,
    greps,
    expected: r.expected,
    prompt: e.gist,
    source: 'misroute',
    misroute_ts: e.ts,
  });
  converted.add(key);
  newKeys.push(key);
}

const totalCases = prev.cases.length + newCases.length;
let wrote = false;
if (!DRY && (newCases.length > 0 || !fs.existsSync(OUT))) {
  const outObj = {
    generated_at: new Date().toISOString(),
    converted: prev.converted.concat(newKeys),
    cases: prev.cases.concat(newCases),
  };
  fs.writeFileSync(OUT, JSON.stringify(outObj, null, 2) + '\n');
  wrote = true;
}

console.log(`misroute-to-bench: file=${FILE}`);
console.log(`log lines: ${entries.length} | selected (no/partial): ${selected.length} | already converted: ${alreadyConverted} | parse-skipped: ${parseSkipped.length}`);
console.log(`new cases: ${newCases.length} | needs-manual: ${needsManual.length}`);
for (const c of newCases) console.log(`  + ${c.id} -> ${c.expected} greps=[${c.greps.join(', ')}]`);
if (parseSkipped.length) {
  console.log(`parse-skipped (${parseSkipped.length}):`);
  for (const s of parseSkipped) console.log(`  [line ${s.lineNo}] ${s.reason} | ${s.raw}`);
}
if (needsManual.length) {
  console.log(`needs-manual (${needsManual.length}):`);
  for (const e of needsManual) console.log(`  [line ${e.lineNo}] ${e.reason} | ${e.raw}`);
}
console.log(DRY ? 'dry-run: no write' : wrote ? `wrote ${OUT}` : 'no new lines: output unchanged');
console.log(`result: ${totalCases} cases, ${needsManual.length} needs-manual`);
process.exit(0);
