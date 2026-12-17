// Offline regression check for the engineering-team setup.
// Run: node "~/.config/opencode/scripts/checks/regression-check.js"
// No provider calls. Validates structure, registration, lanes, frontmatter, and agent permissions.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { CFG: cfg, YAML, SUPERPOWERS_SKILLS, fetchLiveRegistry } = require('../lib/registry');
let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) { pass++; console.log(`  PASS  ${name}`); }
  else { fail++; console.log(`  FAIL  ${name}${detail ? ' -> ' + detail : ''}`); }
};

async function main() {
  console.log('=== ENGINEERING TEAM REGRESSION CHECK ===\n');

  // 1. Config integrity
  console.log('[1] Config');
  const op = JSON.parse(fs.readFileSync(path.join(cfg, 'opencode.json'), 'utf8'));
  ok('default_agent = build', op.default_agent === 'build');
  ok('provider config valid', op.provider !== null && typeof op.provider === 'object', Object.keys(op.provider || {}).join(','));
  ok('no freellmapi default model dependency', !op.model || !String(op.model).startsWith('freellmapi/'));
  const badPlugins = (op.plugins || []).filter(p => typeof p === 'string' && /\.js$/.test(p));
  ok('local plugins use directory paths', badPlugins.length === 0, badPlugins.join(', '));
  ok('no dead ~/.opencode/opencode.json', !fs.existsSync(path.join(os.homedir(), '.opencode', 'opencode.json')));

  // 2. Live registry via API (if server reachable)
  console.log('\n[2] Live registry');
  let skills = [], agents = [];
  try {
    ({ skills, agents } = await fetchLiveRegistry(cfg, 2000));
    ok('skills registered >= 85', skills.length >= 85, String(skills.length));
    ok('agents registered >= 11', agents.length >= 11, String(agents.length));
    ok('code-reviewer agent present', agents.some(a => a.name === 'code-reviewer'));
    ok('shared-context skill present', skills.some(s => s.name === 'shared-context'));
  } catch (e) {
    console.log(`  SKIP  Live API not running (${e.message}) — running offline checks`);
  }

  // 3. Skill frontmatter validity (all SKILL.md on disk)
  console.log('\n[3] Skill frontmatter');
  let fmBad = [], fmCount = 0;
  const diskSkills = new Set();
  const seenSkillDirs = new Set();
  function walk(dir) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === '.git' || e.name === 'node_modules' || e.name === 'skills-library') continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name === 'SKILL.md') {
        const dirName = path.basename(path.dirname(p));
        if (seenSkillDirs.has(dirName)) continue;
        seenSkillDirs.add(dirName);
        fmCount++;
        const t = fs.readFileSync(p, 'utf8');
        const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
        if (!m) { fmBad.push(p + ' no frontmatter'); continue; }
        try {
          const o = YAML.parse(m[1]);
          if (!o.name || !o.description) fmBad.push(p + ' missing name/description');
          else diskSkills.add(o.name);
        } catch (err) { fmBad.push(p + ' YAML: ' + err.message.split('\n')[0]); }
      }
      else if (dir === path.join(cfg, 'skills') && e.name.endsWith('.md')) {
        // Flat skill files (web3-blockchain.md, bug-bounty modules, cyber collection):
        // loadable by the skill tool but invisible to a SKILL.md-only walk — best-effort
        // parse, silent skip if not a skill file. Not counted in fmCount/fmBad.
        try {
          const t = fs.readFileSync(p, 'utf8');
          const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
          if (m) { const o = YAML.parse(m[1]); if (o && o.name && o.description) diskSkills.add(o.name); }
        } catch (err) { /* not a skill file */ }
      }
    }
  }
  walk(path.join(cfg, 'skills'));
  if (fs.existsSync(path.join(cfg, 'skills', 'skills-library', 'SKILL.md'))) diskSkills.add('skills-library');
  const userAgentsSkillsDir = path.join(os.homedir(), '.agents', 'skills');
  if (fs.existsSync(userAgentsSkillsDir)) walk(userAgentsSkillsDir);
  ok(`SKILL.md frontmatter valid (${fmCount} files)`, fmBad.length === 0, fmBad.slice(0, 5).join(' | '));

  // 4. Lane table integrity (offline + online)
  console.log('\n[4] Lane table');
  const ag = fs.readFileSync(path.join(cfg, 'AGENTS.md'), 'utf8');
  const laneLines = ag.split(/\r?\n/).filter(l => /^\| /.test(l) && !/Signal|^\|---/.test(l));
  ok('lanes non-empty', laneLines.length >= 12, String(laneLines.length));
  ok('lanes unique', new Set(laneLines).size === laneLines.length, `${new Set(laneLines).size}/${laneLines.length}`);
  ok('verification rule present', /Verification & memory \(mandatory\)/.test(ag));

  const diskAgents = new Set(
    fs.readdirSync(path.join(cfg, 'agents')).filter(x => x.endsWith('.md')).map(x => x.replace(/\.md$/, ''))
  );
  const pluginSkills = new Set(SUPERPOWERS_SKILLS);
  const knownSkills = new Set([
    ...skills.map(s => s.name),
    ...diskSkills,
    ...pluginSkills
  ]);
  const knownAgents = new Set([
    ...agents.map(a => a.name),
    ...diskAgents
  ]);

  // Registry = installed-skills.json (single-word stray-prose guard + cross-universe checks).
  const manifest = JSON.parse(fs.readFileSync(path.join(cfg, 'installed-skills.json'), 'utf8').replace(/^\uFEFF/, ''));
  const registrySet = new Set(manifest.skills.names);

  const skillTokens = new Set();
  const agentTokens = new Set();
  const sigMap = new Map();
  let dupInRow = 0;
  const danglingSingles = [];
  for (const line of laneLines) {
    // Keep bug-bounty offensive lane separate (uses flat .md skill files read directly by bug-bounty agent)
    if (/bug-bounty/.test(line)) continue;
    const cells = line.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    for (const s of (cells[0] || '').split('/').map(x => x.trim().toLowerCase()).filter(Boolean)) {
      sigMap.set(s, (sigMap.get(s) || 0) + 1);
    }
    const seenRowSkills = new Set();
    for (const c of [cells[1], cells[3]]) {
      for (const part of (c || '').split(',')) {
        const entry = part.trim();
        if (!entry || entry === '-' || entry === '\u2014') continue; // empty / `-` / em-dash cells
        for (const raw of entry.split(/\u2192|->/)) {
          const t = raw.trim();
          if (!t) continue;
          const hyphenated = t.includes('-');
          if (!hyphenated && !registrySet.has(t)) { danglingSingles.push(t); continue; }
          if (seenRowSkills.has(t)) dupInRow++;
          seenRowSkills.add(t);
          skillTokens.add(t);
        }
      }
    }
    const subToks = (cells[2] || '').split(',').map(x => x.trim()).filter(x => x && x !== '(none)' && x !== '-' && x !== '\u2014');
    for (const t of subToks) agentTokens.add(t);
  }
  const singleWordTokens = [...skillTokens].filter(t => !t.includes('-'));
  console.log(`  lane skill tokens: total=${skillTokens.size} single-word=${singleWordTokens.length} [${singleWordTokens.join(', ')}]`);
  const sigDups = [...sigMap.entries()].filter(([, cnt]) => cnt > 1).map(([k]) => k);
  ok('no duplicate signal keywords across lanes', sigDups.length === 0, sigDups.join(', '));
  ok('no duplicate skill tokens within a lane row', dupInRow === 0, String(dupInRow));
  ok('no dangling single-word skill refs in lane cells', danglingSingles.length === 0, danglingSingles.join(', '));
  const brokenSkills = [...skillTokens].filter(t => !knownSkills.has(t));
  const brokenAgents = [...agentTokens].filter(t => !knownAgents.has(t));
  ok('all engineering lane skill tokens resolve', brokenSkills.length === 0, brokenSkills.join(', '));
  ok('all engineering lane agent tokens resolve', brokenAgents.length === 0, brokenAgents.join(', '));

  // Permanent Guard A: manifest has 0 on-demand phantoms (and matches live API when running)
  const odIdxPath = path.join(cfg, 'skills-library', 'on-demand', 'index.json');
  const odNames = fs.existsSync(odIdxPath)
    ? new Set(JSON.parse(fs.readFileSync(odIdxPath, 'utf8')).map(x => x.name))
    : new Set();
  const odInManifest = [...registrySet].filter(n => odNames.has(n));
  ok('manifest contains 0 on-demand phantoms', odInManifest.length === 0, odInManifest.slice(0, 5).join(', '));
  if (skills.length > 0) {
    const liveSet = new Set(skills.map(s => s.name));
    const phantom = [...registrySet].filter(n => !liveSet.has(n));
    const unlisted = [...liveSet].filter(n => !registrySet.has(n));
    ok('manifest matches live registry (0 phantom, 0 unlisted)',
      phantom.length === 0 && unlisted.length === 0,
      `phantom=${phantom.length} unlisted=${unlisted.length}`);
  } else {
    const missingFromManifest = [...diskSkills].filter(n => !registrySet.has(n));
    ok('manifest covers all repo disk skills (offline)', missingFromManifest.length === 0, missingFromManifest.slice(0, 5).join(', '));
  }

  // Permanent Guard B: lane row order strictly matches declared priority
  const engRowKeys = laneLines
    .filter(l => !/bug-bounty/.test(l))
    .map(l => l.replace(/^\||\|$/g, '').split('|')[0].trim().toLowerCase());
  const idxOf = re => engRowKeys.findIndex(k => re.test(k));
  const iSec = idxOf(/^security/);
  const iBug = idxOf(/^bug\b|incident/);
  const iArch = idxOf(/^architecture/);
  const iDom = Math.min(...[idxOf(/^database/), idxOf(/^backend/), idxOf(/^frontend/)].filter(i => i >= 0));
  const iTest = idxOf(/^tests/);
  const iRev = idxOf(/^review/);
  const iDocs = idxOf(/map repo|docs/);
  const iSpec = idxOf(/^specialist/);
  const orderOk = iSec >= 0 && iSec < iBug && iBug < iArch && iArch < iDom && iDom < iTest && iTest < iRev && iRev < iDocs && iDocs < iSpec;
  ok('lane row order matches declared priority', orderOk,
    `sec=${iSec} bug=${iBug} arch=${iArch} dom=${iDom} test=${iTest} rev=${iRev} docs=${iDocs} spec=${iSpec}`);

  // Permanent Guard C: AGENTS.md enforces full two-way dispatch skills contract
  ok('AGENTS.md enforces two-way dispatch contract (Skills to load first + skills loaded)',
    ag.includes('Skills to load first:') && ag.includes('skills loaded:'));

  // 5. Agent files valid & permission/prompt consistency
  console.log('\n[5] Agent files');
  let aBad = [], aCount = 0;
  for (const f of fs.readdirSync(path.join(cfg, 'agents')).filter(x => x.endsWith('.md'))) {
    aCount++;
    const t = fs.readFileSync(path.join(cfg, 'agents', f), 'utf8');
    const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) { aBad.push(f + ' no frontmatter'); continue; }
    try {
      const o = YAML.parse(m[1]);
      if (!o.name || !o.description) aBad.push(f + ' missing name/description');
      if (o.mode === 'primary' && o.name !== 'bug-bounty') aBad.push(f + ' unexpected primary agent');
      const hasShellAllow = Array.isArray(o.permissions) && o.permissions.some(p => p.action === 'shell' && p.effect === 'allow');
      const bodyHasCmd = /```bash|git diff|npm |npx |pytest|go test|cargo test/.test(t.slice(m[0].length));
      if (bodyHasCmd && !hasShellAllow) aBad.push(f + ' has shell commands in prompt but denies shell');
      if (f !== 'bug-bounty.md' && !/Evidence & Output Budget|Output Format|Output Cap|Output \(receipt\)/i.test(t)) {
        aBad.push(f + ' missing output/evidence contract');
      }
      // P0 #4 (2026-12-13): every agent must state a numeric output cap, not just a contract section.
      if (f !== 'bug-bounty.md' && !/output cap:\s*≤\s*\d+/i.test(t)) {
        aBad.push(f + ' missing numeric output cap');
      }
      if (/agent-browser|claude-in-chrome/i.test(t)) {
        aBad.push(f + ' references uninstalled/Claude browser tool');
      }
    } catch (e) { aBad.push(f + ' YAML: ' + e.message.split('\n')[0]); }
  }
  ok(`agent files valid & consistent (${aCount})`, aBad.length === 0, aBad.join(' | '));

  // Skill-load contract (AGENTS.md "Dispatch skills contract"): every editable agent must carry
  // the marker so workers load dispatch skills first. Frozen agents/bug-bounty.md is exempt.
  const editableAgents = fs.readdirSync(path.join(cfg, 'agents'))
    .filter(x => x.endsWith('.md') && x !== 'bug-bounty.md');
  const skillLoadMissing = editableAgents
    .filter(f => !fs.readFileSync(path.join(cfg, 'agents', f), 'utf8').includes('Skills to load first'));
  ok(`skill-load contract marker present (${editableAgents.length} editable agent files)`,
    skillLoadMissing.length === 0, skillLoadMissing.join(', '));

  // 6. Command -> Agent reference integrity
  console.log('\n[6] Commands');
  let cBad = [], cCount = 0;
  const builtinAgents = new Set(['build', 'plan', 'explore', 'general']);
  for (const f of fs.readdirSync(path.join(cfg, 'commands')).filter(x => x.endsWith('.md'))) {
    cCount++;
    const t = fs.readFileSync(path.join(cfg, 'commands', f), 'utf8');
    const m = t.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) continue;
    try {
      const o = YAML.parse(m[1]);
      if (o && o.agent && !diskAgents.has(o.agent) && !builtinAgents.has(o.agent)) {
        cBad.push(`${f} -> ${o.agent}`);
      }
    } catch (e) { cBad.push(`${f} YAML: ${e.message.split('\n')[0]}`); }
  }
  ok(`commands reference valid agents (${cCount})`, cBad.length === 0, cBad.join(' | '));

  // 7. Cross-universe class-killers: routing-bench.js and misroute-to-bench.js must target
  //    the installed-skills.json registry (281 names), never the ECC catalog (211 names,
  //    zero overlap). Prevents silent repointing back to the dead universe.
  console.log('\n[7] Routing surface (cross-universe)');
  const benchPath = path.join(cfg, 'scripts', 'evals', 'routing-bench.js');
  if (!fs.existsSync(benchPath)) {
    ok('routing surface uses registry (not ECC)', true, 'bench absent (Temp) - skipped');
  } else {
    const bt = fs.readFileSync(benchPath, 'utf8');
    const benchProblems = [];
    if (!bt.includes('installed-skills.json')) benchProblems.push('no installed-skills.json reference');
    if (/ecc-catalog/i.test(bt)) benchProblems.push('contains ECC catalog reference (case-insensitive)');
    const expectedNames = [...bt.matchAll(/expected:\s*'([^']+)'/g)]
      .map(m => m[1]).filter(n => n !== 'null' && n !== 'gap');
    const badExpected = expectedNames.filter(n => !registrySet.has(n));
    if (badExpected.length) benchProblems.push(`expected not in registry: ${badExpected.join(', ')}`);
    if (!expectedNames.length) benchProblems.push('no expected: literals parsed');
    ok('routing surface uses registry (not ECC)', benchProblems.length === 0,
      benchProblems.join(' | ') || `${expectedNames.length} expected literals in registry`);
  }

  const convPath = path.join(cfg, 'scripts', 'evals', 'misroute-to-bench.js');
  const convProblems = [];
  if (!fs.existsSync(convPath)) {
    convProblems.push('scripts/evals/misroute-to-bench.js missing');
  } else {
    const ct = fs.readFileSync(convPath, 'utf8');
    if (!ct.includes('installed-skills.json')) convProblems.push('no installed-skills.json reference');
    // Case-sensitive on the ECC-CATALOG constant: the converter legitimately mentions
    // `ECC-Catalog` once in a negation comment (line 45) which does not match it.
    if (ct.includes('ECC-CATALOG')) convProblems.push('contains ECC-CATALOG constant');
  }
  ok('misroute converter validates against registry', convProblems.length === 0, convProblems.join(' | '));

  console.log(`\n=== RESULT: ${pass} passed, ${fail} failed ===`);
  process.exit(fail ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
