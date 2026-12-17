// Regenerates installed-skills.json from the live registry (audit P0 #1, 2026-12-13).
// Run: node scripts/checks/regen-manifest.js   (requires OpenCode server on 127.0.0.1:28894)
// Field semantics reverse-engineered from the 2026-11-24 manifest and verified:
//   - skills.names: ordinal-sorted registry skill names (includes builtin opencode/report)
//   - skills.description_chars: sum of skill description lengths
//   - skills.est_tokens: round(description_chars / 4)  (48903 / 4 = 12226 on the old file)
//   - agents.modes: count of agent.mode values; total = agents.length
//   - scanned_not_installed: preserved verbatim (external-dir scan counts, not part of regen)
const fs = require('fs');
const path = require('path');
const os = require('os');
const cfg = path.resolve(__dirname, '..', '..');

// Registry name -> SKILL.md on disk (config skills/ + user agent skills/).
// Additive field only: consumers read skills.names (weekly-review.js) / opencode_major /
// scanned_not_installed (this script); probe-corpus.js and regression-check.js read the live API.
function buildSkillFileIndex() {
  const idx = new Map();
  const roots = [path.join(cfg, 'skills'), path.join(os.homedir(), '.agents', 'skills')];
  const walk = dir => {
    let ents;
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (e.name === '.git' || e.name === 'node_modules') continue;
        walk(p);
      } else if (e.name === 'SKILL.md') {
        let text = '';
        try { text = fs.readFileSync(p, 'utf8'); } catch { continue; }
        const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        const fmName = m && m[1].match(/^name:\s*["']?([^"'\r\n]+?)["']?\s*$/m);
        const name = fmName ? fmName[1].trim() : path.basename(path.dirname(p));
        if (!idx.has(name)) idx.set(name, { path: p, body: m ? text.slice(m[0].length) : text });
      }
    }
  };
  roots.forEach(walk);
  return idx;
}

// bytes/4 of the SKILL.md body (frontmatter stripped); unreadable/absent -> 0
function estTokens(entry) {
  if (!entry) return 0;
  return Math.floor(Buffer.byteLength(entry.body, 'utf8') / 4);
}

(async () => {
  const svc = JSON.parse(fs.readFileSync(path.join(cfg, 'service.json'), 'utf8'));
  const b64 = Buffer.from('opencode:' + svc.password).toString('base64');
  const get = async ep => {
    const res = await fetch(`http://127.0.0.1:28894/api/${ep}`, {
      headers: { Authorization: 'Basic ' + b64 },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) throw new Error(`${ep}: HTTP ${res.status}`);
    return (await res.json()).data || [];
  };
  let skills = [], agents = [];
  for (let attempt = 1; attempt <= 5; attempt++) {
    skills = await get('skill');
    agents = await get('agent');
    if (skills.length >= 50 && agents.length >= 10) break;
    await new Promise(r => setTimeout(r, 1500));
  }
  if (skills.length < 50 || agents.length < 10) {
    throw new Error(`Refusing to overwrite manifest with partial/empty registry (skills=${skills.length}, agents=${agents.length})`);
  }

  const old = JSON.parse(fs.readFileSync(path.join(cfg, 'installed-skills.json'), 'utf8').replace(/^\uFEFF/, ''));
  const names = skills.map(s => s.name).sort(); // default sort = UTF-16 ordinal, matches old file
  const descChars = skills.reduce((n, s) => n + String(s.description || '').length, 0);
  const modes = { all: 0, primary: 0, subagent: 0 };
  for (const a of agents) {
    const m = a.mode || 'all';
    modes[m] = (modes[m] || 0) + 1;
  }

  const skillIdx = buildSkillFileIndex();
  const perSkill = {};
  let perSkillHit = 0;
  for (const n of names) {
    const est = estTokens(skillIdx.get(n));
    perSkill[n] = est;
    if (est > 0) perSkillHit++;
  }

  const odIdxPath = path.join(cfg, 'skills-library', 'on-demand', 'index.json');
  const odCount = fs.existsSync(odIdxPath) ? JSON.parse(fs.readFileSync(odIdxPath, 'utf8')).length : 0;
  const out = {
    generated_at: new Date().toISOString(),
    agents: { total: agents.length, modes },
    opencode_major: old.opencode_major,
    skills: {
      est_tokens: Math.round(descChars / 4),
      description_chars: descChars,
      total: names.length,
      names,
    },
    scanned_not_installed: { on_demand: odCount },
    per_skill: perSkill,
    per_skill_note: 'bytes/4 estimate of SKILL.md body',
  };
  const target = path.join(cfg, 'installed-skills.json');
  const tmp = target + '.tmp';
  // .prev = the immediate previous generation only, overwritten on every run
  // (rollback = copy installed-skills.json.prev back over installed-skills.json).
  fs.copyFileSync(target, path.join(cfg, '.opencode-memory', 'installed-skills.json.prev'));
  // Publish atomically: write a sibling tmp, then rename over the target, so a
  // crash mid-write can never leave a truncated manifest behind.
  fs.writeFileSync(tmp, JSON.stringify(out, null, 4) + '\n');
  fs.renameSync(tmp, target);
  console.log(`regenerated: ${names.length} skills, ${agents.length} agents, est_tokens=${out.skills.est_tokens}, desc_chars=${descChars}`);
  console.log('modes:', JSON.stringify(modes));
  console.log(`per_skill: ${Object.keys(perSkill).length} entries, ${perSkillHit} with SKILL.md body > 0, ${Object.keys(perSkill).length - perSkillHit} zero (no readable SKILL.md)`);
  process.exit(0);
})().catch(e => { console.error('REGEN FAILED:', e.message); process.exit(1); });
