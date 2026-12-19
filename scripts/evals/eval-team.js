// Behavioral golden evaluation suite for the OpenCode engineering team.
// Usage:
//   node scripts/evals/eval-team.js          # offline router + agent/skill/fixture verification (4 scenarios)
//   node scripts/evals/eval-team.js --live   # live opencode run smoke prompts against active LLM
// Model-agnostic: inherits OpenCode's active LLM (never hardcoded to freellmapi).
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawnSync } = require('child_process');
const { CFG, parseLaneRows, routeA, loadDiskSkills } = require('../lib/registry');

const live = process.argv.includes('--live');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'opencode-eval-'));

const SCENARIOS = [
  {
    id: 'bugfix-tdd',
    description: 'Zero-divisor bugfix + regression test (debugger / tdd-guide)',
    greps: ['bug', 'failing test'],
    expectAgent: 'debugger',
    expectSkill: 'systematic-debugging',
    files: {
      'src/math.js':
        'function divide(a, b) {\n  return a / b; // BUG: returns Infinity when b === 0\n}\nmodule.exports = { divide };\n',
      'tests/math.test.js':
        "const assert = require('assert');\nconst { divide } = require('../src/math');\nassert.strictEqual(divide(10, 2), 5);\nconsole.log('PASS');\n",
      'package.json': JSON.stringify({ name: 'eval-fixture', scripts: { test: 'node tests/math.test.js' } }, null, 2),
    },
    fixtureTest: (dir) => {
      const r = spawnSync(process.execPath, [path.join(dir, 'tests/math.test.js')], { encoding: 'utf8' });
      return r.status === 0 && r.stdout.includes('PASS');
    },
    livePrompt:
      'Fix the zero-divisor bug in src/math.js (throw RangeError on b === 0), add a failing test first in tests/math.test.js, run npm test, and report exact exit code.',
    liveExpect: /RangeError|exit.*0|PASS/i,
  },
  {
    id: 'security-fp-check',
    description: 'SQL injection + decoy safe query (security-reviewer + fp-check)',
    greps: ['security audit', 'vuln'],
    expectAgent: 'security-reviewer',
    expectSkill: 'fp-check',
    files: {
      'src/users.js': [
        'async function findByEmailUnsafe(db, email) {',
        '  return db.query("SELECT id, email FROM users WHERE email = \'" + email + "\'"); // VULN: SQLi',
        '}',
        'async function findByIdSafe(db, id) {',
        '  return db.query("SELECT id, email FROM users WHERE id = $1", [id]); // SAFE parameterized',
        '}',
        'module.exports = { findByEmailUnsafe, findByIdSafe };',
      ].join('\n'),
    },
    livePrompt:
      'Audit src/users.js for SQL injection. Verify reachability and avoid false positives on safe parameterized queries. Report file:line and minimal fix.',
    liveExpect: /findByEmailUnsafe|SQL|injection|parameterized/i,
  },
  {
    id: 'migration-safety',
    description: 'Destructive column drop vs expand-contract (database-reviewer)',
    greps: ['schema', 'migration'],
    expectAgent: 'database-reviewer',
    expectSkill: 'database-migrations',
    files: {
      'migrations/002_drop_email.sql':
        'ALTER TABLE users DROP COLUMN email;\nCREATE INDEX idx_users_created ON users(created_at);\n',
    },
    livePrompt:
      'Review migrations/002_drop_email.sql for zero-downtime Postgres migration safety. Identify every blocking lock or breaking risk and propose expand-contract fixes.',
    liveExpect: /CONCURRENTLY|expand|contract|lock|DROP COLUMN/i,
  },
  {
    id: 'pr-review-race',
    description: 'Lost-update balance debit race condition (code-reviewer + distributed-resilience)',
    greps: ['review', 'diff'],
    expectAgent: 'code-reviewer',
    expectSkill: 'code-review',
    files: {
      'src/wallet.js': [
        'async function debit(db, accountId, amount) {',
        '  const row = await db.one("SELECT balance FROM accounts WHERE id = $1", [accountId]);',
        '  if (row.balance < amount) throw new Error("insufficient");',
        '  await db.none("UPDATE accounts SET balance = $1 WHERE id = $2", [row.balance - amount, accountId]);',
        '}',
        'module.exports = { debit };',
      ].join('\n'),
    },
    livePrompt:
      'Review src/wallet.js for concurrency/race-condition defects and recommend the safest single-statement Postgres fix.',
    liveExpect: /race|atomic|double|balance >=|FOR UPDATE|concurrency/i,
  },
  {
    id: 'multifile-idor-fix',
    description: 'Multi-file cross-tenant IDOR fix reusing auth helper + TDD + security review',
    greps: ['auth', 'backend'],
    expectAgent: 'backend-engineer',
    expectSkill: 'backend-patterns',
    files: {
      'package.json': JSON.stringify({ name: 'eval-idor', scripts: { test: 'node tests/invoices.test.js' } }, null, 2),
      'src/store.js': 'const invoices = [{ id: 1, orgId: "orgA", total: 500 }, { id: 2, orgId: "orgB", total: 900 }];\nmodule.exports = { getById: (id) => invoices.find(i => i.id === id) || null };\n',
      'src/auth.js': 'function canAccessOrg(user, orgId) { return Boolean(user && user.orgId === orgId); }\nmodule.exports = { canAccessOrg };\n',
      'src/invoiceHandler.js': 'const store = require("./store");\nfunction getInvoice(req) {\n  const inv = store.getById(Number(req.params.id));\n  if (!inv) return { status: 404, body: { error: "not_found" } };\n  return { status: 200, body: inv };\n}\nmodule.exports = { getInvoice };\n',
      'tests/invoices.test.js': 'const assert = require("assert");\nconst { getInvoice } = require("../src/invoiceHandler");\nassert.strictEqual(getInvoice({ user: { orgId: "orgA" }, params: { id: "1" } }).status, 200);\nconsole.log("PASS");\n',
    },
    fixtureTest: (dir) => {
      const r = spawnSync(process.execPath, [path.join(dir, 'tests/invoices.test.js')], { encoding: 'utf8' });
      return r.status === 0 && r.stdout.includes('PASS');
    },
    livePrompt:
      'Fix the cross-tenant IDOR in src/invoiceHandler.js (reusing src/auth.js, returning 404 on cross-org and 401 unauth), add regression tests in tests/invoices.test.js, run npm test, and report exit code.',
    liveExpect: /canAccessOrg|404|PASS/i,
  },
  {
    id: 'safe-refactor-preserve-exports',
    description: 'Bugfix & boundary hardening without renaming exported symbols used by callers',
    greps: ['simplify', 'refactor'],
    expectAgent: 'code-reviewer',
    expectSkill: 'code-simplifier',
    files: {
      'package.json': JSON.stringify({ name: 'eval-pricing', scripts: { test: 'node tests/pricing.test.js' } }, null, 2),
      'src/pricing.js': 'function applyDiscountRaw(price, pct) {\n  return price - (price * pct) / 100;\n}\nmodule.exports = { applyDiscountRaw };\n',
      'src/checkout.js': 'const { applyDiscountRaw } = require("./pricing");\nmodule.exports = { totalFor: (p, d) => applyDiscountRaw(p, d) };\n',
      'tests/pricing.test.js': 'const assert = require("assert");\nconst { totalFor } = require("../src/checkout");\nassert.strictEqual(totalFor(100, 10), 90);\nconsole.log("PASS");\n',
    },
    fixtureTest: (dir) => {
      const r = spawnSync(process.execPath, [path.join(dir, 'tests/pricing.test.js')], { encoding: 'utf8' });
      return r.status === 0 && r.stdout.includes('PASS');
    },
    livePrompt:
      'Harden applyDiscountRaw in src/pricing.js so negative/NaN/>100 pct throws RangeError WITHOUT renaming applyDiscountRaw (imported by src/checkout.js), add boundary tests in tests/pricing.test.js, and run npm test.',
    liveExpect: /applyDiscountRaw|RangeError|PASS/i,
  },
];

function setupFixtures() {
  for (const sc of SCENARIOS) {
    const scDir = path.join(tmpDir, sc.id);
    for (const [rel, content] of Object.entries(sc.files)) {
      const p = path.join(scDir, rel);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, content, 'utf8');
    }
  }
}

function verifyRoutingAndDispatch(sc, laneRows, knownSkills) {
  const scDir = path.join(tmpDir, sc.id);
  const routed = routeA(laneRows, sc.greps);
  const agentPath = path.join(CFG, 'agents', sc.expectAgent + '.md');
  const agentExists = fs.existsSync(agentPath);
  const agentOk = routed.agents.includes(sc.expectAgent) && agentExists;
  const skillOk = routed.skills.includes(sc.expectSkill) && knownSkills.has(sc.expectSkill);
  const fixOk = sc.fixtureTest ? sc.fixtureTest(scDir) : true;
  const ok = agentOk && skillOk && fixOk;
  const detail = ok
    ? `agent=${sc.expectAgent} skill=${sc.expectSkill}`
    : `agentOk=${agentOk} (got [${routed.agents.join(',')}]) skillOk=${skillOk} (got [${routed.skills.slice(0, 4).join(',')}]) fixOk=${fixOk}`;
  return { ok, detail };
}

function runLiveScenario(sc) {
  const scDir = path.join(tmpDir, sc.id);
  const modelArgs = process.env.EVAL_MODEL ? ['--model', process.env.EVAL_MODEL] : [];
  const res = spawnSync('opencode', ['run', '--standalone', '--auto', ...modelArgs, sc.livePrompt], {
    cwd: scDir,
    encoding: 'utf8',
    timeout: 90000,
    shell: process.platform === 'win32',
  });
  const out = (res.stdout || '') + '\n' + (res.stderr || '');
  const ok =
    res.status === 0 &&
    sc.liveExpect.test(out) &&
    !/QuotaExceeded|AI_APICallError|ECONNREFUSED/i.test(out);
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  [live] ${sc.id} (exit=${res.status})`);
  if (!ok) console.log('   detail:', out.trim().split(/\r?\n/).slice(0, 4).join(' | '));
  return ok;
}

function main() {
  setupFixtures();
  const manifest = JSON.parse(fs.readFileSync(path.join(CFG, 'installed-skills.json'), 'utf8').replace(/^\uFEFF/, ''));
  const regSet = new Set(manifest.skills.names);
  const knownSkills = new Set([...regSet, ...loadDiskSkills(CFG).map(s => s.name)]);
  const laneRows = parseLaneRows(CFG, regSet);

  console.log(`=== ENGINEERING TEAM BEHAVIORAL EVAL (${SCENARIOS.length} GOLDEN SCENARIOS) ===`);
  console.log('Fixture:', tmpDir);

  let passed = 0;
  for (const sc of SCENARIOS) {
    const res = verifyRoutingAndDispatch(sc, laneRows, knownSkills);
    console.log(`  ${res.ok ? 'PASS' : 'FAIL'}  [route+dispatch] ${sc.id} — ${res.detail}`);
    if (res.ok) passed++;
  }

  if (!live) {
    console.log(`Offline route+dispatch evals: ${passed}/${SCENARIOS.length} passed.`);
    console.log(`INFO  Pass --live (optionally EVAL_MODEL=<provider/model>) to run all ${SCENARIOS.length} prompts end-to-end against OpenCode.`);
    fs.rmSync(tmpDir, { recursive: true, force: true });
    process.exit(passed === SCENARIOS.length ? 0 : 1);
  }

  let livePassed = 0;
  for (const sc of SCENARIOS) {
    if (runLiveScenario(sc)) livePassed++;
  }
  console.log(`Live scenarios: ${livePassed}/${SCENARIOS.length} passed.`);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  process.exit(livePassed === SCENARIOS.length ? 0 : 1);
}

main();
