// Deep audit: lane table type-match + registry integrity.
// Works online (live API) and offline (disk fallback via scripts/lib/registry.js).
const fs = require('fs');
const path = require('path');
const { CFG, loadDiskSkills, loadDiskAgents, fetchLiveRegistry } = require('../lib/registry');

(async () => {
  let skills = [], agents = [];
  try {
    ({ skills, agents } = await fetchLiveRegistry(CFG, 1500));
  } catch {
    skills = loadDiskSkills(CFG);
    agents = loadDiskAgents(CFG);
  }
  const skillNames = new Set(skills.map(s => s.name));
  const agentNames = new Set(agents.map(a => a.name));
  console.log(`registry: ${skills.length} skills, ${agents.length} agents`);

  const ag = fs.readFileSync(path.join(CFG, 'AGENTS.md'), 'utf8');
  const laneLines = ag.split(/\r?\n/).filter(l => /^\| /.test(l) && !/Signal|^\|---/.test(l));
  console.log(`lanes: ${laneLines.length}\n`);

  const badProcess = [], badSubagent = [];
  for (const line of laneLines) {
    const cells = line.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const lane = cells[0].split(' / ')[0];
    if (/bug-bounty/.test(line)) {
      // Isolated offensive row: validate that the referenced `bug-bounty` agent exists when present locally
      if (fs.existsSync(path.join(CFG, 'agents', 'bug-bounty.md')) && !agentNames.has('bug-bounty')) {
        badSubagent.push(`${lane}: bug-bounty agent missing from registry`);
      }
      continue;
    }
    for (const part of (cells[1] || '').split(',')) {
      for (const raw of part.split(/\u2192|->/)) {
        const t = raw.trim();
        if (!t || t === '-' || t === '\u2014') continue;
        if (!skillNames.has(t)) badProcess.push(`${lane}: process '${t}' not a skill`);
      }
    }
    for (const part of (cells[2] || '').split(',')) {
      const t = part.trim();
      if (!t || t === '(none)' || t === '-' || t === '\u2014') continue;
      if (!agentNames.has(t)) badSubagent.push(`${lane}: subagent '${t}' not an agent`);
    }
    for (const part of (cells[3] || '').split(',')) {
      const t = part.trim();
      if (!t || t === '-' || t === '\u2014') continue;
      if (!skillNames.has(t) && !agentNames.has(t)) badProcess.push(`${lane}: domain '${t}' resolves nowhere`);
    }
  }

  console.log('=== process/domain col violations (must be skill or registered) ===');
  console.log(badProcess.length ? badProcess.join('\n') : 'none');
  console.log('\n=== subagent col violations (must be agent) ===');
  console.log(badSubagent.length ? badSubagent.join('\n') : 'none');

  const laneText = laneLines.join('\n');
  const unreferenced = [...agentNames].filter(a => !laneText.includes(a));
  console.log('\n=== agents not referenced in lane table ===');
  console.log(unreferenced.length ? unreferenced.join(', ') : 'none');

  process.exit(badProcess.length || badSubagent.length ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
