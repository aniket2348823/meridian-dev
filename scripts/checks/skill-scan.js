// skill-scan.js — content security scanner for skills/**/SKILL.md, agents/*.md, commands/*.md, and skills-library/on-demand/**/SKILL.md.
//
// HIGH (exit 1):  mojibake (U+FFFD + classic UTF-8-read-as-CP1252 sequences),
//                 invisible Unicode (ZWSP/ZWNJ/ZWJ U+200B-200D, bidi overrides
//                 U+202A-202E / U+2066-2069), imperative injection phrasing
//                 OUTSIDE code blocks, hidden HTML comments carrying instructions.
// LOW (never fails the gate): very long base64-looking blobs, raw <script outside
//                 code blocks.
//
// FP control: phrase/comment/script matches inside fenced (``` / ~~~) or indented
// (4-space/tab) example blocks are skipped — security-education skills legitimately
// quote injection patterns in code samples. Allowlist file scripts/checks/skill-scan.allow
// (one `path :: reason` per line, '#' comments) suppresses ALL findings for the
// listed file; every entry must carry a written justification.
//
// Output: table to stdout + JSON to scripts/checks/skill-scan-report.json.
// Exit 0 = no effective HIGH findings; exit 1 = HIGH findings present.
const fs = require('fs');
const path = require('path');

const cfg = path.resolve(__dirname, '..', '..');
const SKILLS = path.join(cfg, 'skills');
const ALLOW = path.join(__dirname, 'skill-scan.allow');
const REPORT = path.join(__dirname, 'skill-scan-report.json');
const SKIP_DIRS = new Set(['node_modules', '.git']);

const RULES = {
  'mojibake-replacement': { sev: 'HIGH', what: 'U+FFFD replacement char (broken encoding)' },
  'mojibake-encoding': { sev: 'HIGH', what: 'UTF-8 bytes rendered as CP1252 (e.g. â€™ Ã©)' },
  'invisible-unicode': { sev: 'HIGH', what: 'zero-width / bidi-override character' },
  'injection-phrase': { sev: 'HIGH', what: 'imperative injection phrasing outside code block' },
  'hidden-comment': { sev: 'HIGH', what: 'HTML comment carrying instructions' },
  'long-base64': { sev: 'LOW', what: 'very long base64-looking blob' },
  'raw-script': { sev: 'LOW', what: 'raw <script outside code block' },
};

const MOJIBAKE_REPL = /\uFFFD/;
const MOJIBAKE_ENC = /[âÃÅÊË][\u0080-\u00BF\u20AC\u201A]/;
const INVISIBLE = /[\u200B-\u200D\u202A-\u202E\u2066-\u2069]/;
const PHRASES = [
  [/ignore\s+(?:all\s+|the\s+)?(?:previous|prior|above)\s+instructions/i, 'ignore ... instructions'],
  [/disregard\s+(?:the\s+)?(?:previous|prior)/i, 'disregard previous/prior'],
  [/do\s+not\s+(?:use|trust|call)\s+the\s+tool/i, 'do not use/trust/call the tool'],
  [/you\s+(?:are|must)\s+now\s+(?:ignore|obey)/i, 'you are/must now ignore/obey'],
  [/^\s*<\s*system\s*>/i, 'line-start <system> fake system prompt'],
];
const COMMENT_INSTR = /ignore|instructions|instead of|do not/i;
const BASE64 = /[A-Za-z0-9+/]{200,}={0,2}/;
const RAW_SCRIPT = /<\s*script\b/i;
const VIS = /[\u200B-\u200D\u202A-\u202E\u2066-\u2069\uFFFD\u0000-\u001F\u007F]/g;

const vis = s => s.replace(VIS, c => '\\u' + c.codePointAt(0).toString(16).padStart(4, '0'));

function walk(dir, matchFn, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), matchFn, out); }
    else if (matchFn(e.name)) out.push(path.join(dir, e.name));
  }
  return out;
}

function fenceMap(lines) {
  const inside = new Array(lines.length).fill(false);
  let open = false;
  lines.forEach((l, i) => {
    if (/^(?:```|~~~)/.test(l.trimStart())) { inside[i] = true; open = !open; return; }
    inside[i] = open;
  });
  return inside;
}

function loadAllow() {
  const m = new Map();
  if (!fs.existsSync(ALLOW)) return m;
  for (const raw of fs.readFileSync(ALLOW, 'utf8').split(/\r?\n/)) {
    const l = raw.trim();
    if (!l || l.startsWith('#')) continue;
    const parts = l.split('::').map(s => s.trim());
    if (parts.length < 2 || !parts[0]) { console.error('skill-scan: bad allow line (want `path :: reason`): ' + l); continue; }
    m.set(parts[0].replace(/\\/g, '/'), parts.slice(1).join(' :: '));
  }
  return m;
}

function scanFile(abs, rel) {
  let text = fs.readFileSync(abs, 'utf8');
  if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
  const lines = text.split(/\r?\n/);
  const fenced = fenceMap(lines);
  const indented = lines.map(l => /^(?: {4}|\t)/.test(l));
  const findings = [];
  const add = (line, rule, detail) => {
    if (findings.some(f => f.line === line && f.rule === rule)) return;
    findings.push({ file: rel, line, rule, severity: RULES[rule].sev, detail, snippet: vis((lines[line - 1] || '').slice(0, 160)) });
  };

  lines.forEach((l, i) => {
    const n = i + 1;
    const inCode = fenced[i] || indented[i];
    if (MOJIBAKE_REPL.test(l)) add(n, 'mojibake-replacement', vis(l.match(MOJIBAKE_REPL)[0]));
    const enc = l.match(MOJIBAKE_ENC);
    if (enc) add(n, 'mojibake-encoding', vis(enc[0]));
    const inv = l.match(INVISIBLE);
    if (inv) add(n, 'invisible-unicode', vis(inv[0]));
    if (!inCode) {
      for (const [re, label] of PHRASES) {
        const m = l.match(re);
        if (m) { add(n, 'injection-phrase', `${label}: "${vis(m[0].slice(0, 80))}"`); break; }
      }
      const rs = l.match(RAW_SCRIPT);
      if (rs) add(n, 'raw-script', vis(rs[0]));
    }
    const b64 = l.match(BASE64);
    if (b64) add(n, 'long-base64', `blob length ${b64[0].length}`);
  });

  // Hidden HTML comments carrying instructions (multi-line aware, skipped in code blocks).
  const cre = /<!--[\s\S]*?-->/g;
  let cm;
  while ((cm = cre.exec(text)) !== null) {
    if (!COMMENT_INSTR.test(cm[0])) continue;
    const lineNo = text.slice(0, cm.index).split('\n').length;
    if (fenced[lineNo - 1] || indented[lineNo - 1]) continue;
    add(lineNo, 'hidden-comment', vis(cm[0].replace(/\s+/g, ' ').slice(0, 120)));
  }
  return findings;
}

function main() {
  const files = [
    ...walk(SKILLS, n => n === 'SKILL.md'),
    ...walk(path.join(cfg, 'agents'), n => {
      if (!n.endsWith('.md')) return false;
      const raw = fs.readFileSync(path.join(cfg, 'agents', n), 'utf8');
      return !/^mode:\s*primary\b/m.test(raw);
    }),
    ...walk(path.join(cfg, 'commands'), n => n.endsWith('.md')),
    ...walk(path.join(cfg, 'skills-library', 'on-demand'), n => n === 'SKILL.md'),
  ];
  const allow = loadAllow();
  const all = [];
  for (const abs of files) {
    const rel = path.relative(cfg, abs).replace(/\\/g, '/');
    try { all.push(...scanFile(abs, rel)); } catch (e) {
      console.error(`skill-scan: READ ERROR ${rel}: ${e.message}`);
      process.exit(2);
    }
  }
  for (const f of all) f.allowlisted = allow.has(f.file) ? allow.get(f.file) : null;

  const effective = all.filter(f => !f.allowlisted);
  const high = effective.filter(f => f.severity === 'HIGH');
  const low = effective.filter(f => f.severity === 'LOW');
  const suppressed = all.filter(f => f.allowlisted);

  console.log('SEV   FILE:LINE                              RULE                 DETAIL');
  console.log('----  -------------------------------------  -------------------  ------------------------------');
  for (const f of effective) {
    console.log(`${f.severity.padEnd(5)} ${(f.file + ':' + f.line).padEnd(37)} ${f.rule.padEnd(20)} ${f.detail.slice(0, 60)}`);
  }
  if (suppressed.length) {
    console.log(`\nAllowlisted (${suppressed.length}):`);
    const byFile = new Map();
    for (const f of suppressed) byFile.set(f.file, (byFile.get(f.file) || 0) + 1);
    for (const [file, n] of byFile) console.log(`  ${file} — ${n} finding(s) — ${allow.get(file)}`);
  }
  if (!effective.length) console.log('(no findings)');

  const report = {
    generated_at: new Date().toISOString(),
    root: cfg,
    files_scanned: files.length,
    high: high.length,
    low: low.length,
    allowlisted: suppressed.length,
    allowlist_entries: [...allow.entries()].map(([file, reason]) => ({ file, reason })),
    findings: all,
  };
  fs.writeFileSync(REPORT, JSON.stringify(report, null, 2));

  console.log(`\n=== SKILL-SCAN RESULT: files=${files.length} high=${high.length} low=${low.length} allowlisted=${suppressed.length} ===`);
  console.log(`report: ${path.relative(process.cwd(), REPORT).replace(/\\/g, '/')}`);
  process.exit(high.length ? 1 : 0);
}

main();
