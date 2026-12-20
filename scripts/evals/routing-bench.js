const { spawnSync, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { CFG, parseLaneRows, routeA: sharedRouteA } = require('../lib/registry');

// Hermetic paths: derived from this file's location (scripts/evals/), never hardcoded
// to a username or %TEMP%. Pass --with-b to also benchmark external `npx skills find`.
const WITH_B = process.argv.includes('--with-b');
const AGENTS = path.join(CFG, 'AGENTS.md');
const REGISTRY = path.join(CFG, 'installed-skills.json');
const OUT = path.join(__dirname, 'routing-bench-results.json');

// Registry: installed-skills.json names are the ONLY valid `expected` surface.
let registryNames;
try {
  registryNames = JSON.parse(fs.readFileSync(REGISTRY, 'utf8')).skills.names;
} catch (e) {
  console.error(`registry unreadable (${REGISTRY}): ${e.message}`);
  process.exit(1);
}
const registry = new Set(registryNames);
console.log(`registry: ${registry.size} skills`);

// Lane table = the real routing surface (parsed via shared scripts/lib/registry.js).
const laneRows = parseLaneRows(CFG, registry);
const signalCount = laneRows.reduce((n, r) => n + r.signals.length, 0);
const singleWordVisible = [...new Set(laneRows.flatMap(r => r.tokens).filter(t => !t.includes('-')))];
console.log(`lane table: ${laneRows.length} rows, ${signalCount} signals`);
console.log(`single-word skills visible: ${singleWordVisible.length} [${singleWordVisible.join(', ')}]`);

// Router A: shared lane-table matcher from scripts/lib/registry.js.
function routeA(greps) {
  return sharedRouteA(laneRows, greps).skills;
}

// Router B: npx skills find <full prompt>
// cmd.exe-safe quoting for the prompt argument. `\"` is NOT a cmd.exe escape:
// a prompt containing `"`, `&`, or `|` could break out of the quoted arg and
// execute arbitrary commands. Sanitize to an allowlist, collapse everything
// else to spaces, then quote — same approach as scripts/holdout-check.js
// shellArg(). Byte-identical for normalize inputs, inert for hostile ones.
function shellArg(s) {
  return '"' + String(s).replace(/[^A-Za-z0-9 .+_/-]+/g, ' ').trim() + '"';
}

function resolveNpx() {
  try {
    if (process.platform === 'win32') {
      const r = spawnSync('where.exe', ['npx'], { encoding: 'utf8', windowsHide: true });
      if (r.status === 0 && r.stdout) {
        return r.stdout.split(/\r?\n/).map(x => x.trim()).find(x => x.toLowerCase().endsWith('.cmd')) || 'npx';
      }
      return 'npx';
    }
    const r = spawnSync('which', ['npx'], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout) {
      return r.stdout.split(/\r?\n/).map(x => x.trim()).find(Boolean) || 'npx';
    }
    return 'npx';
  } catch {
    return null;
  }
}

const NPX = WITH_B ? resolveNpx() : null;
if (WITH_B) console.log(`npx: ${NPX}`);

function routeB(prompt) {
  return new Promise(resolve => {
    if (!NPX) return resolve([]);
    let p;
    try {
      p = spawn(NPX, ['-y', 'skills', 'find', shellArg(prompt)],
        { windowsHide: true, shell: true });
    } catch (e) {
      console.log(`  B spawn throw: ${e.message}`);
      return resolve([]);
    }
    let out = '';
    const timer = setTimeout(() => { try { p.kill(); } catch (e) {} }, 60000);
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', () => {});
    p.on('close', () => {
      clearTimeout(timer);
      const clean = out.replace(/\x1b\[[0-9;]*m/g, '');
      const ids = [];
      for (const l of clean.split(/\r?\n/)) {
        const m = l.match(/^\s*([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)@([A-Za-z0-9_.-]+)/);
        if (m && !ids.includes(m[1] + '@' + m[2])) ids.push(m[1] + '@' + m[2]);
      }
      resolve(ids);
    });
    p.on('error', e => { clearTimeout(timer); console.log(`  B spawn error: ${e.message}`); resolve([]); });
  });
}

// Aligned to the 12 world-class engineering lanes (2026-12-16):
// every expected skill is an active lane skill in installed-skills.json, and greps are
// literal prompt keywords a router extracts from the user's request.
const cases = [
  { id: 'checkout-bounce', greps: ['button', 'micro-interaction'], expected: 'impeccable',
    prompt: 'Make my checkout button feel satisfying with a subtle micro-interaction on click' },
  { id: 'lcp-slow', greps: ['lcp', 'web vitals'], expected: 'performance-optimization',
    prompt: "Our React app's LCP and web vitals are terrible, the page takes 6 seconds to render" },
  { id: 'slo-alerting', greps: ['slo', 'alerting'], expected: 'observability-and-instrumentation',
    prompt: 'Our checkout API error budget keeps burning, define an SLO and alerting for the payment path' },
  { id: 'quality-gate', greps: ['quality gate', 'ci-cd'], expected: 'deployment-patterns',
    prompt: 'Our team keeps merging broken code, add a CI-CD pre-merge quality gate that blocks bad commits' },
  { id: 'schema-migration', greps: ['schema', 'migration'], expected: 'database-migrations',
    prompt: 'We need to rename users.email without downtime, plan an expand-contract schema migration' },
  { id: 'expo-on-demand', greps: ['expo', 'mobile'], expected: 'skills-library',
    prompt: 'Our Expo mobile app feels like a website on phones, make it feel native' },
  { id: 'security-audit', greps: ['security audit', 'semgrep'], expected: 'security-review',
    prompt: 'Run a security audit with Semgrep on our auth and payment routes' },
  { id: 'modal-janky', greps: ['animations', 'ui'], expected: 'impeccable',
    prompt: 'The animations on my UI modal feel janky when it closes' },
  { id: 'playwright-e2e', greps: ['playwright', 'e2e'], expected: 'playwright-cli',
    prompt: 'Add a Playwright E2E test covering the checkout flow and fix flakiness' },
  { id: 'docker-compose', greps: ['docker', 'compose'], expected: 'docker-build-strategies',
    prompt: 'Optimize our multi-stage Docker build and Compose setup for production' },
  { id: 'stripe-idempotency', greps: ['stripe', 'idempotency'], expected: 'stripe-best-practices',
    prompt: 'Implement Stripe billing webhooks with strict idempotency keys' },
  { id: 'code-simplify', greps: ['simplify', 'refactor'], expected: 'code-simplifier',
    prompt: 'Simplify and refactor this bloated service module without changing behavior' },
  { id: 'GAP-3d-cinematic', greps: ['3d', 'cinematic'], expected: null, gap: true,
    prompt: 'Build a 3D hero scene with cinematic camera flythrough and physics-based easing for my React site' },
];

// MISROUTES-derived cases (scripts/misroute-to-bench.js); a corrupt file must never break the bench.
const DERIVED = path.join(__dirname, 'bench-cases-derived.json');
if (!fs.existsSync(DERIVED)) {
  // absent file (moved checkout etc.) is anomalous but not fatal: one line, no warning.
  console.log(`derived: unavailable (${DERIVED})`);
} else {
  try {
    const d = JSON.parse(fs.readFileSync(DERIVED, 'utf8'));
    const seen = new Set(cases.map(c => c.id));
    let n = 0, skipped = 0;
    for (const c of (Array.isArray(d.cases) ? d.cases : [])) {
      if (c && typeof c.id === 'string' && !seen.has(c.id) &&
          Array.isArray(c.greps) && c.greps.every(g => typeof g === 'string') &&
          typeof c.expected === 'string' && c.expected) {
        if (!registry.has(c.expected)) { skipped++; continue; }
        seen.add(c.id);
        cases.push(c);
        n++;
      }
    }
    if (n > 0) console.log(`derived: +${n} cases (MISROUTES-derived)`);
    if (skipped > 0) console.log(`derived: skipped ${skipped} case(s) (expected not in registry)`);
  } catch (e) {
    console.log(`WARNING: derived cases unreadable, continuing with built-ins: ${e.message}`);
  }
}
function rank(list, expected) {
  if (!expected) return null;
  const i = list.findIndex(x => x === expected);
  return i === -1 ? 999 : i + 1;
}

(async () => {
  const results = [];
  for (const c of cases) {
    const a = routeA(c.greps);
    const b = WITH_B ? await routeB(c.greps.join(' ')) : [];
    const r = {
      id: c.id, gap: !!c.gap, expected: c.expected,
      a_rank: rank(a, c.expected), a_top3: a.slice(0, 3),
      b_rank: WITH_B ? rank(b, c.expected) : null,
      b_top3: WITH_B ? b.slice(0, 3).map(x => x.split('@')[1] || x) : [],
      b_raw_top5: WITH_B ? b.slice(0, 5) : [],
    };
    results.push(r);
    console.log(`${c.id}: A@${r.a_rank === null ? '-' : r.a_rank} [${r.a_top3.join(', ')}]${WITH_B ? ` | B@${r.b_rank === null ? '-' : r.b_rank} [${r.b_top3.join(', ')}]` : ''}`);
  }
  fs.writeFileSync(OUT, JSON.stringify(results, null, 2));

  const scored = results.filter(r => !r.gap);
  const hit = (k, key) => scored.filter(r => r[key] <= k).length;
  console.log(`\n=== ${scored.length} scored cases (lane-table ground truth) ===`);
  console.log(`A (2-grep current): hit@1=${hit(1, 'a_rank')}/${scored.length} hit@3=${hit(3, 'a_rank')} miss=${scored.filter(r => r.a_rank === 999).length}`);
  if (WITH_B) {
    console.log(`B (skills.sh find): hit@1=${hit(1, 'b_rank')}/${scored.length} hit@3=${hit(3, 'b_rank')} miss=${scored.filter(r => r.b_rank === 999).length}`);
    const gap = results.find(r => r.gap);
    if (gap) console.log(`GAP case: B top5=[${gap.b_raw_top5.join(', ')}]`);
  }
})();
