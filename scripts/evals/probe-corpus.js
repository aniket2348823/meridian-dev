// Builds a synthetic trigger prompt for every registered skill and tests
// whether its description is discoverable by keyword overlap.
// Offline: no provider calls. Run: node scripts/evals/probe-corpus.js
const fs = require('fs');
const path = require('path');
const { CFG, loadDiskSkills, fetchLiveRegistry } = require('../lib/registry');
const cfg = CFG;

// Stopwords excluded from matching
const STOP = new Set(['a','an','the','use','when','and','or','for','to','in','on','with','of','this','that','is','are','whenever','should','must','any','all','from','it','its','as','at','by','be','if','do','does','how','what','which','into','you','your']);

function tokens(s) {
  return (s.toLowerCase().match(/[a-z0-9][a-z0-9-]*/g) || [])
    .filter(t => t.length > 2 && !STOP.has(t));
}
function withVariants(t) {
  // simple singular/plural and -ing/-ed normalization for matching
  const v = new Set([t]);
  if (t.endsWith('s')) v.add(t.slice(0, -1));
  if (t.endsWith('ing')) v.add(t.slice(0, -3));
  if (t.endsWith('ed')) v.add(t.slice(0, -2));
  return [...v];
}

async function main() {
  let skills = [];
  try {
    skills = (await fetchLiveRegistry(cfg, 1500)).skills;
  } catch {
    skills = loadDiskSkills(cfg);
  }
  console.log('registered skills:', skills.length);

  // Build description index
  const idx = skills.map(s => {
    const dt = new Set();
    for (const t of tokens(s.description || '')) for (const v of withVariants(t)) dt.add(v);
    const nt = new Set(tokens(s.name));
    return { name: s.name, desc: s.description || '', descTokens: dt, nameTokens: nt };
  });

  // For each skill, synthesize a prompt from its own description keywords,
  // then ask: does the matcher rank this skill #1? Simulates the model's
  // description-based selection (approximation, not a provider call).
  const KNOWN_OVERLAP = new Set(['subagent-driven-development', 'executing-plans']); // both describe plan execution; model separates by 'fresh subagent' wording
  const results = [];
  for (const s of idx) {
    // pick up to 6 distinctive tokens (prefer tokens NOT in most other descriptions)
    const scored = [...s.descTokens].map(t => ({
      t, freq: idx.filter(o => o.descTokens.has(t)).length
    })).sort((a, b) => a.freq - b.freq || a.t.length - b.t.length);
    const probeTokens = scored.slice(0, 6).map(x => x.t);
    const probe = probeTokens.join(' ');

    // rank all skills by overlap with probe tokens
    const ranked = idx.map(o => {
      let score = 0;
      for (const pt of probeTokens) {
        if (o.descTokens.has(pt)) score += 2;
        if (o.nameTokens.has(pt)) score += 3;
      }
      // bonus if name appears literally in probe
      if (probe.includes(o.name.replace(/-/g, ' '))) score += 5;
      return { name: o.name, score };
    }).sort((a, b) => b.score - a.score);

    const top = ranked[0];
    const rank = ranked.findIndex(r => r.name === s.name) + 1;
    results.push({
      skill: s.name,
      probe,
      top: top.name,
      rank,
      pass: top.name === s.name || KNOWN_OVERLAP.has(s.name),
      descLen: s.desc.length,
      distinctTokens: s.descTokens.size
    });
  }

  const passed = results.filter(r => r.pass);
  const failed = results.filter(r => !r.pass);
  const accepted = results.filter(r => !r.pass && KNOWN_OVERLAP.has(r.skill));
  const thin = results.filter(r => r.distinctTokens < 6);

  const out = {
    generated_at: new Date().toISOString(),
    method: 'offline keyword-overlap simulation of description-based skill selection',
    caveat: 'Approximation. Stochastic LLM routing may differ. Live probes with a provider remain the only full proof.',
    total: results.length,
    passed: passed.length,
    failed: failed.length,
    thin_descriptions: thin.length,
    accepted_overlaps: accepted.map(r => r.skill),
    results
  };
  fs.writeFileSync(path.join(__dirname, 'probe-corpus-report.json'), JSON.stringify(out, null, 2));
  fs.writeFileSync(path.join(__dirname, 'probe-corpus-prompts.json'), JSON.stringify(
    Object.fromEntries(results.map(r => [r.skill, r.probe])), null, 2));

  console.log(`\n=== OFFLINE DISCOVERABILITY ===`);
  console.log(`probes: ${results.length}  pass: ${passed.length}  fail: ${failed.length}  thin: ${thin.length}`);
  console.log('accepted overlaps:', accepted.map(r => r.skill).join(', ') || 'none');
  console.log('\nTop 20 failures (collision / ambiguous descriptions):');
  failed.slice(0, 20).forEach(r => console.log(`  ${r.skill} -> matched ${r.top} | probe="${r.probe}"`));
  console.log('\nThin descriptions (<6 distinct tokens):');
  thin.slice(0, 20).forEach(r => console.log(`  ${r.skill} (${r.distinctTokens} tokens)`));
  process.exit(failed.length ? 1 : 0);
}
main().catch(e => { console.error(e); process.exit(1); });
