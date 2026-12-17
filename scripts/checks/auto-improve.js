// Self-auditing & auto-improving engine for ~/.config/opencode.
// Run: node ~/.config/opencode/scripts/checks/auto-improve.js [--apply] [--prune-backups]
// Honors freezes: never modifies bug-bounty.md, flat *.md skills, opencode.json,
// or modern-web-guidance/unslop descriptions.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const cfg = path.resolve(__dirname, '..', '..');
const YAML = require(path.join(cfg, 'node_modules', 'yaml'));
const apply = process.argv.includes('--apply');
const pruneBackups = process.argv.includes('--prune-backups');

const findings = [];
const actions = [];

function addFinding(severity, area, detail, fixable = false) {
  findings.push({ severity, area, detail, fixable });
}

function walkSkills(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules', 'skills-library'].includes(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkSkills(p, out);
    else if (e.name === 'SKILL.md') out.push(p);
  }
  return out;
}

function main() {
  // 1. Audit SKILL.md files (deduplicated by skill name; repo skills/ takes precedence over ~/.agents/skills/)
  const rawSkillPaths = [
    ...walkSkills(path.join(cfg, 'skills')),
    ...(fs.existsSync(path.join(os.homedir(), '.agents', 'skills')) ? walkSkills(path.join(os.homedir(), '.agents', 'skills')) : [])
  ];
  const seenSkillNames = new Set();
  const skillPaths = [];
  for (const p of rawSkillPaths) {
    const n = path.basename(path.dirname(p));
    if (seenSkillNames.has(n)) continue;
    seenSkillNames.add(n);
    skillPaths.push(p);
  }
  let descChars = 0;
  for (const p of skillPaths) {
    const raw = fs.readFileSync(p, 'utf8');
    const name = path.basename(path.dirname(p));
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) { addFinding('P0', 'skills', `${name}: missing YAML frontmatter`); continue; }
    try {
      const fm = YAML.parse(m[1]);
      if (fm.description) descChars += fm.description.length;
    } catch (e) {
      addFinding('P0', 'skills', `${name}: invalid YAML (${e.message.split('\n')[0]})`);
    }
    if (/AskUserQuestion|TodoWrite|~\/\.claude\/|CLAUDE\.md|claude-in-chrome|agent-browser|\bpython3\b|~\/\.opencode\/|\{baseDir\}/.test(raw)) {
      addFinding('P1', 'skills', `${name}: Claude/non-Windows/dead-path/unexpanded ref leak`, true);
      if (apply) {
        const next = raw
          .replace(/AskUserQuestion/g, 'question tool')
          .replace(/TodoWrite/g, 'task checklist')
          .replace(/~\/\.claude\//g, '~/.config/opencode/')
          .replace(/~\/\.opencode\//g, '~/.config/opencode/')
          .replace(/\{baseDir\}/g, `~/.config/opencode/skills/${name}`)
          .replace(/CLAUDE\.md/g, 'AGENTS.md')
          .replace(/\bpython3\b/g, 'python');
        if (next !== raw) {
          fs.writeFileSync(p, next, 'utf8');
          actions.push(`Ported refs in skills/${name}/SKILL.md`);
        }
      }
    }
  }

  // 1b. Detect duplicates between active skills/ and skills-library/on-demand/
  const activeNames = new Set(skillPaths.map(p => path.basename(path.dirname(p))));
  const odDir = path.join(cfg, 'skills-library', 'on-demand');
  if (fs.existsSync(odDir)) {
    const dups = fs.readdirSync(odDir, { withFileTypes: true })
      .filter(d => d.isDirectory() && activeNames.has(d.name))
      .map(d => d.name);
    if (dups.length) {
      addFinding('P2', 'skills', `Duplicate skills in active and on-demand: ${dups.join(', ')}`, false);
    }
  }

  // 2. Audit commands/*.md (Claude refs + broken agent refs)
  const agentFiles = fs.readdirSync(path.join(cfg, 'agents')).filter(x => x.endsWith('.md'));
  const validAgents = new Set(['build', 'plan', 'explore', 'general', ...agentFiles.map(x => x.replace(/\.md$/, ''))]);
  const cmdFiles = fs.readdirSync(path.join(cfg, 'commands')).filter(x => x.endsWith('.md'));
  for (const f of cmdFiles) {
    const p = path.join(cfg, 'commands', f);
    const raw = fs.readFileSync(p, 'utf8');
    if (/AskUserQuestion|TodoWrite|\.claude\/|\bpython3\b/.test(raw)) {
      addFinding('P1', 'commands', `${f}: Claude/non-Windows ref leak`, true);
      if (apply) {
        const next = raw
          .replace(/AskUserQuestion/g, 'question tool')
          .replace(/TodoWrite/g, 'task checklist')
          .replace(/~\/\.claude\//g, '~/.config/opencode/')
          .replace(/\.claude\//g, '.config/opencode/')
          .replace(/\bpython3\b/g, 'python');
        if (next !== raw) {
          fs.writeFileSync(p, next, 'utf8');
          actions.push(`Ported refs in commands/${f}`);
        }
      }
    }
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (m) {
      try {
        const fm = YAML.parse(m[1]);
        if (fm && fm.agent && !validAgents.has(fm.agent)) {
          addFinding('P0', 'commands', `${f}: unknown agent '${fm.agent}'`);
        }
      } catch {}
    }
  }

  // 3. Audit agents/*.md (shell permission vs prompt commands)
  for (const f of agentFiles) {
    const raw = fs.readFileSync(path.join(cfg, 'agents', f), 'utf8');
    const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    if (!m) { addFinding('P0', 'agents', `${f}: missing or unclosed YAML frontmatter`); continue; }
    let fm;
    try {
      fm = YAML.parse(m[1]);
    } catch (e) {
      // Malformed frontmatter must become a finding, not an uncaught throw that
      // kills the run before the report is written.
      addFinding('P0', 'agents', `${f}: invalid YAML frontmatter (${String(e.message).split('\n')[0]})`);
      continue;
    }
    if (!fm || typeof fm !== 'object') {
      addFinding('P0', 'agents', `${f}: YAML frontmatter is not a mapping`);
      continue;
    }
    const hasShellAllow = Array.isArray(fm.permissions) && fm.permissions.some(p => p.action === 'shell' && p.effect === 'allow');
    const bodyHasCmd = /```bash|git diff|npm |npx |pytest|go test|cargo test/.test(raw.slice(m[0].length));
    if (bodyHasCmd && !hasShellAllow) {
      addFinding('P0', 'agents', `${f}: prompt requires shell commands but shell is denied`);
    }
    if (f !== 'bug-bounty.md' && fm.model) {
      addFinding('P1', 'agents', `${f}: hardcoded model '${fm.model}' overrides session model (breaks single-tier inheritance)`, true);
    }
  }

  // 4. Audit .opencode-memory/CONTEXT.md freshness
  const ctxPath = path.join(cfg, '.opencode-memory', 'CONTEXT.md');
  const today = new Date().toISOString().slice(0, 10);
  const agMd = fs.readFileSync(path.join(cfg, 'AGENTS.md'), 'utf8');
  const laneCount = agMd.split(/\r?\n/).filter(l => /^\| /.test(l) && !/Signal|^\|---/.test(l)).length;
  const estTokens = Math.round(descChars / 4);
  let manifestCount = null, manifestTokens = null;
  try {
    const man = JSON.parse(fs.readFileSync(path.join(cfg, 'installed-skills.json'), 'utf8').replace(/^\uFEFF/, ''));
    manifestCount = man.skills?.total ?? man.skills?.names?.length ?? null;
    manifestTokens = man.skills?.est_tokens ?? null;
  } catch {}
  const expectedHeader = `# CONTEXT — current state (${today})`;
  const liveNote = manifestCount != null ? ` (${manifestCount} total live registry, ~${manifestTokens} full-registry tokens)` : '';
  const expectedLine = `- Registry: ${skillPaths.length} active SKILL.md dirs (~${estTokens} eng tokens)${liveNote}, ${agentFiles.length} agents, ${cmdFiles.length} commands, ${laneCount} lanes (12 eng + 1 isolated offensive).`;
  if (!fs.existsSync(ctxPath) || !fs.readFileSync(ctxPath, 'utf8').includes(expectedLine)) {
    addFinding('P2', 'memory', '.opencode-memory/CONTEXT.md stats are stale', true);
    if (apply) {
      const ctxBody = [
        expectedHeader,
        '',
        '## Status',
        expectedLine,
        `- Standing SKILL.md description cost: ${descChars} chars (~${estTokens} tokens).`,
        `- Last auto-improve sync: ${today}.`,
        '',
        '## Notes',
        '- bug-bounty.md + bug-bounty-skills/ kept separate and gitignored.',
        '- modern-web-guidance & unslop descriptions kept untouched.',
        ''
      ].join('\n');
      fs.mkdirSync(path.dirname(ctxPath), { recursive: true });
      fs.writeFileSync(ctxPath, ctxBody, 'utf8');
      actions.push('Synced .opencode-memory/CONTEXT.md with live registry counts');
    }
  }

  // 5. Audit root backup-* clutter
  const backups = fs.readdirSync(cfg).filter(x => x.startsWith('backup-'));
  if (backups.length > 3) {
    addFinding('P2', 'hygiene', `${backups.length} backup-* directories cluttering root`, pruneBackups);
    if (apply && pruneBackups) {
      const archDir = path.join(cfg, '.archive-backups');
      fs.mkdirSync(archDir, { recursive: true });
      // Keep the 2 NEWEST backup-* dirs (by mtime, not by name: "backup-fixall-20261206"
      // sorts before "backup-20261125" lexicographically) and archive everything older.
      const mtimeOf = b => { try { return fs.statSync(path.join(cfg, b)).mtimeMs; } catch { return 0; } };
      const sorted = backups.slice().sort((a, b) => mtimeOf(a) - mtimeOf(b)); // oldest first
      for (const b of sorted.slice(0, -2)) {
        fs.renameSync(path.join(cfg, b), path.join(archDir, b));
        actions.push(`Archived old backup ${b} -> .archive-backups/${b}`);
      }
    }
  }

  // 5b. Audit opencode.json validity & no hardcoded freellmapi team dependency
  try {
    const op = JSON.parse(fs.readFileSync(path.join(cfg, 'opencode.json'), 'utf8'));
    if (op.model && String(op.model).startsWith('freellmapi/')) {
      addFinding('P1', 'config', `opencode.json hardcodes '${op.model}' instead of using active LLM`, false);
    }
  } catch (e) {
    addFinding('P0', 'config', `opencode.json unreadable or invalid JSON (${e.message.split('\n')[0]})`, false);
  }

  // 6. Write report
  const reportPath = path.join(cfg, '.opencode-memory', 'AUTO-IMPROVE-REPORT.md');
  const liveStats = manifestCount != null ? ` (${manifestCount} live / ~${manifestTokens} total tokens)` : '';
  const report = [
    `# Auto-Improve Report (${new Date().toISOString()})`,
    `Mode: ${apply ? 'APPLY' : 'DRY-RUN'}`,
    `Stats: ${skillPaths.length} SKILL.md dirs (~${estTokens} eng tokens)${liveStats} | ${agentFiles.length} agents | ${cmdFiles.length} commands | ${laneCount} lanes`,
    '',
    `## Findings (${findings.length})`,
    ...(findings.length ? findings.map(f => `- [${f.severity}] (${f.area}) ${f.detail}`) : ['- None! Setup is clean.']),
    '',
    `## Actions Taken (${actions.length})`,
    ...(actions.length ? actions.map(a => `- ${a}`) : ['- None']),
    ''
  ].join('\n');
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, report, 'utf8');

  console.log(report);

  // 7. Always run regression-check.js at the end
  execFileSync(process.execPath, [path.join(__dirname, 'regression-check.js')], { stdio: 'inherit' });
}

main();
