// Shared registry, lane-table parser, and live/offline helpers for checks & evals.
// Single source of truth for OPENCODE_PORT, SUPERPOWERS_SKILLS, disk fallback, and routeA.
const fs = require('fs');
const os = require('os');
const path = require('path');

const CFG = path.resolve(__dirname, '..', '..');
const YAML = require(path.join(CFG, 'node_modules', 'yaml'));

const OPENCODE_PORT = Number(process.env.OPENCODE_PORT || 28894);

const SUPERPOWERS_SKILLS = [
  'brainstorming', 'writing-plans', 'systematic-debugging', 'diagnosing-superpowers',
  'requesting-code-review', 'verification-before-completion', 'writing-skills',
  'using-git-worktrees', 'finishing-a-development-branch', 'subagent-driven-development',
  'executing-plans', 'dispatching-parallel-agents', 'receiving-code-review', 'test-driven-development',
];

function loadDiskSkills(cfg = CFG) {
  const out = [];
  const seen = new Set();
  const add = (name, description = '') => {
    if (!name || seen.has(name)) return;
    seen.add(name);
    out.push({ name, description });
  };
  for (const root of [path.join(cfg, 'skills'), path.join(os.homedir(), '.agents', 'skills')]) {
    if (!fs.existsSync(root)) continue;
    for (const e of fs.readdirSync(root, { withFileTypes: true })) {
      if (e.isDirectory()) {
        const p = path.join(root, e.name, 'SKILL.md');
        if (!fs.existsSync(p)) continue;
        const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
        const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        const fm = m ? YAML.parse(m[1]) : {};
        add(fm.name || e.name, fm.description || '');
      } else if (root === path.join(cfg, 'skills') && e.name.endsWith('.md')) {
        try {
          const raw = fs.readFileSync(path.join(root, e.name), 'utf8').replace(/^\uFEFF/, '');
          const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
          if (m) {
            const fm = YAML.parse(m[1]);
            if (fm && fm.name && fm.description) add(fm.name, fm.description);
          }
        } catch {}
      }
    }
  }
  for (const s of SUPERPOWERS_SKILLS) add(s, `Superpowers workflow skill: ${s}.`);
  return out;
}

function loadDiskAgents(cfg = CFG) {
  return fs.readdirSync(path.join(cfg, 'agents'))
    .filter(x => x.endsWith('.md'))
    .map(x => ({ name: x.replace(/\.md$/, '') }));
}

async function fetchLiveRegistry(cfg = CFG, timeoutMs = 1500) {
  const svc = JSON.parse(fs.readFileSync(path.join(cfg, 'service.json'), 'utf8'));
  const b64 = Buffer.from('opencode:' + svc.password).toString('base64');
  const get = async ep => {
    const res = await fetch(`http://127.0.0.1:${OPENCODE_PORT}/api/${ep}`, {
      headers: { Authorization: 'Basic ' + b64 },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) throw new Error(`${ep}: HTTP ${res.status}`);
    return (await res.json()).data || [];
  };
  const [skills, agents] = await Promise.all([get('skill'), get('agent')]);
  return { skills, agents };
}

function parseLaneRows(cfg = CFG, registrySet = null) {
  const ag = fs.readFileSync(path.join(cfg, 'AGENTS.md'), 'utf8');
  const laneLines = ag.split(/\r?\n/).filter(l => /^\| /.test(l) && !/Signal|^\|---/.test(l));
  const rows = [];
  for (const line of laneLines) {
    const cells = line.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const signals = (cells[0] || '').split('/').map(x => x.trim()).filter(Boolean);
    const agents = (cells[2] || '').split(',').map(x => x.trim()).filter(x => x && x !== '(none)' && x !== '-' && x !== '\u2014');
    const tokens = [];
    for (const c of [cells[1], cells[3]]) {
      for (const part of (c || '').split(',')) {
        const entry = part.trim();
        if (!entry || entry === '\u2014' || entry === '-') continue;
        for (const raw of entry.split(/\u2192|->/)) {
          const e = raw.trim();
          if (!e) continue;
          if (e.includes('-') || (registrySet && registrySet.has(e))) {
            if (!tokens.includes(e)) tokens.push(e);
          }
        }
      }
    }
    if (signals.length || tokens.length) rows.push({ signals, agents, tokens });
  }
  return rows;
}

function skillDescMap(cfg = CFG) {
  const map = new Map();
  for (const s of loadDiskSkills(cfg)) {
    map.set(s.name, String(s.description || '').toLowerCase());
  }
  return map;
}

function tokenAffinityScore(token, idx, greps, descMap) {
  const low = token.toLowerCase();
  const desc = descMap.get(token) || '';
  // Primary lane process skill (idx === 0) carries a natural prior unless a specific
  // domain skill has a direct lexical match (or strong multi-term description match).
  let score = idx === 0 ? 35 : 0;
  for (const raw of greps) {
    const kw = String(raw || '').trim().toLowerCase();
    if (!kw || kw.length < 3) continue;
    const words = kw.split(/\s+/).filter(w => w.length >= 3);
    const stem = kw.length >= 6 ? kw.slice(0, 6) : kw;
    const kwRe = new RegExp('\\b' + kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
    if (low === kw) score += 70;
    else if (kwRe.test(low) || (!kw.includes(' ') && low.includes(kw))) score += 55;
    else if (!kw.includes(' ') && stem.length >= 5 && low.includes(stem)) score += 45;
    else if (words.length > 1 && words.some(w => low.includes(w))) score += 45;
    else if (desc && kwRe.test(desc)) score += 20;
  }
  return score;
}

function routeA(laneRows, greps, cfg = CFG) {
  const cands = [];
  const agents = [];
  const descMap = skillDescMap(cfg);
  for (const row of laneRows) {
    const hit = greps.some(kw => {
      const re = new RegExp('\\b' + String(kw).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i');
      return row.signals.some(s => re.test(s));
    });
    if (hit) {
      // Rank tokens inside the matched lane by direct lexical affinity to the query keywords,
      // keeping original column order (process skill first) as the tie-breaker.
      const ranked = row.tokens
        .map((t, idx) => ({ t, idx, score: tokenAffinityScore(t, idx, greps, descMap) }))
        .sort((a, b) => (b.score - a.score) || (a.idx - b.idx))
        .map(x => x.t);
      for (const t of ranked) if (!cands.includes(t)) cands.push(t);
      for (const a of row.agents) if (!agents.includes(a)) agents.push(a);
    }
  }
  return { skills: cands, agents };
}

module.exports = {
  CFG,
  YAML,
  OPENCODE_PORT,
  SUPERPOWERS_SKILLS,
  loadDiskSkills,
  loadDiskAgents,
  fetchLiveRegistry,
  parseLaneRows,
  routeA,
};
