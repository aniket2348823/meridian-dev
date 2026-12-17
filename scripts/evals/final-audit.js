// Final audit: dup check = same-column only, signal parser keeps parens.
// Supports live API + offline disk fallback.
const fs = require('fs');
const path = require('path');
const { CFG: cfg, loadDiskSkills, loadDiskAgents, fetchLiveRegistry } = require('../lib/registry');
const rows = [];
const metric = (k, v, ok) => rows.push({ k, v, ok });

(async () => {
  let skills = [], agents = [];
  try {
    ({ skills, agents } = await fetchLiveRegistry(cfg, 1500));
  } catch {
    skills = loadDiskSkills(cfg);
    agents = loadDiskAgents(cfg);
  }
  metric('registry skills / agents', skills.length + ' / ' + agents.length, skills.length >= 65 && agents.length >= 11);

  const ag = fs.readFileSync(path.join(cfg, 'AGENTS.md'), 'utf8');
  metric('AGENTS.md bytes', ag.length, true);
  const laneLines = ag.split(/\r?\n/).filter(l => /^\| /.test(l) && !/Signal|^\|---/.test(l));
  metric('lanes', laneLines.length, laneLines.length >= 12);

  const chain = {
    oneProcess: /load at most 1 routing process skill/.test(ag),
    payload: /compact handoff \(`edited files`, `invariants`, `commands \+ exit codes`\)/.test(ag),
    enforce: /No verbal-only success/.test(ag),
    integrate: /integrate all results, run verification/.test(ag),
    fanout: /Multi-domain fan-out \(/.test(ag),
    miss: /No lane matches: work solo/.test(ag),
  };
  metric('chain: at most 1 process skill', chain.oneProcess, chain.oneProcess);
  metric('chain: subagent handoff contract', chain.payload, chain.payload);
  metric('chain: enforcement line', chain.enforce, chain.enforce);
  metric('chain: integrate+verify', chain.integrate, chain.integrate);
  metric('chain: fan-out rule', chain.fanout, chain.fanout);
  metric('chain: no-lane-match gate', chain.miss, chain.miss);

  const tokenOf = c => [...c.matchAll(/[a-z][a-z0-9]+(?:-[a-z0-9]+)+/g)].map(m => m[0]);
  // Explicit allowlist of intentional cross-cutting domain skills serving two adjacent lanes:
  const INTENTIONAL_SAMECOL = new Set([
    'contract-first',          // Architecture/PRD spec + Backend API design
    'documentation-and-adrs',  // Architecture ADRs + Repo Docs
    'next-bundle-optimizer',   // Frontend Next.js + Performance/Bundle
    'fp-check',                // Security Review + Code Review false-positive gate
  ]);
  const procHomes = {}, domHomes = {};
  for (const line of laneLines) {
    if (/bug-bounty/.test(line)) continue;
    const cells = line.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const lane = cells[0].split(' / ')[0];
    const isDesign = /^design /.test(cells[0]);
    for (const t of tokenOf(cells[1])) (procHomes[t] = procHomes[t] || []).push({ lane, isDesign });
    for (const t of tokenOf(cells[3])) (domHomes[t] = domHomes[t] || []).push({ lane, isDesign });
  }
  const findDups = map => Object.entries(map).filter(([t, ls]) => new Set(ls.map(x => x.lane)).size > 1 && !INTENTIONAL_SAMECOL.has(t));
  const procDups = findDups(procHomes), domDups = findDups(domHomes);
  const realDups = [...procDups, ...domDups].filter(([t, ls]) => !ls.some(x => x.isDesign));
  metric('same-col dups (excl design+intentional)', realDups.length + ' ' + realDups.map(d => d[0]).join(','), realDups.length === 0);

  const sigWords = {};
  for (const line of laneLines) {
    if (/bug-bounty/.test(line)) continue;
    const cells = line.replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    const lane = cells[0].split(' / ')[0];
    const isDesign = /^design /.test(cells[0]);
    for (const w of cells[0].toLowerCase().split(/\s*\/\s*/).map(x => x.trim()).filter(x => x.length > 2)) {
      (sigWords[w] = sigWords[w] || []).push({ lane, isDesign });
    }
  }
  const conflicts = Object.entries(sigWords).filter(([w, ls]) => new Set(ls.map(x => x.lane)).size > 1);
  const realConf = conflicts.filter(([w, ls]) => !ls.some(x => x.isDesign));
  const designConf = conflicts.filter(([w, ls]) => ls.some(x => x.isDesign));
  metric('signal conflicts (excl design)', realConf.length + ' ' + realConf.map(c => c[0]).join(','), realConf.length === 0);
  metric('signal conflicts design-involved (exempt)', designConf.map(c => c[0]).join(','), true);

  const router = fs.readFileSync(path.join(cfg, 'skills', 'skills-library', 'SKILL.md'), 'utf8');
  const routerOk = /index\.json|Grep the catalog/i.test(router) && /Relevance gate/i.test(router) && /never auto-install/i.test(router);
  metric('router: 2-grep + gate + no auto-install', routerOk, routerOk);

  const looseBak = fs.readdirSync(cfg).filter(f => /\.bak/.test(f) && fs.statSync(path.join(cfg, f)).isFile());
  metric('loose .bak files', looseBak.length, looseBak.length === 0);
  const mem = fs.existsSync(path.join(cfg, '.opencode-memory')) ? fs.readdirSync(path.join(cfg, '.opencode-memory')) : [];
  metric('memory directory initialized', mem.length, mem.length >= 1);
  const man = JSON.parse(fs.readFileSync(path.join(cfg, 'installed-skills.json'), 'utf8').replace(/^\uFEFF/, ''));
  metric('manifest est tokens', man.skills.est_tokens, man.skills.est_tokens <= 7000);

  let pass = 0, fail = 0;
  console.log('=== FINAL AUDIT ===');
  for (const r of rows) { console.log(`${r.ok ? 'OK  ' : 'GAP '}${r.k.padEnd(46)} ${r.v}`); r.ok ? pass++ : fail++; }
  console.log(`\nRESULT: ${pass} ok, ${fail} gaps`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
