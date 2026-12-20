#!/usr/bin/env node
// Universal zero-dependency installer for Meridian Dev across 11 AI coding harnesses.
// Usage:
//   npx github:aniket2348823/meridian-dev --target <tool> [--scope global|project] [--dest <dir>] [--dry-run] [--force] [--uninstall]
//   node bin/install.js --list
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const SRC_ROOT = path.resolve(__dirname, '..');
const FENCE_BEGIN = '<!-- meridian-dev-begin -->';
const FENCE_END = '<!-- meridian-dev-end -->';

// Never copy local-only, secret, or private files from a developer checkout
const EXCLUDE_AGENTS = new Set(['bug-bounty.md']);
const EXCLUDE_DIRS = new Set(['.git', 'node_modules', '.secrets', 'bug-bounty-skills']);

const TARGETS = {
  claude: {
    label: 'Claude Code',
    defaultScope: 'global',
    resolve(scope, dest) {
      if (scope === 'project') {
        const base = dest || process.cwd();
        const claudeDir = path.join(base, '.claude');
        return {
          root: base,
          instructions: path.join(base, 'CLAUDE.md'),
          agentsDir: path.join(claudeDir, 'agents'),
          skillsDir: path.join(claudeDir, 'skills'),
          commandsDir: path.join(claudeDir, 'commands'),
          onDemandDir: path.join(claudeDir, 'skills-library', 'on-demand'),
        };
      }
      const root = dest || path.join(os.homedir(), '.claude');
      return {
        root,
        instructions: path.join(root, 'CLAUDE.md'),
        agentsDir: path.join(root, 'agents'),
        skillsDir: path.join(root, 'skills'),
        commandsDir: path.join(root, 'commands'),
        onDemandDir: path.join(root, 'skills-library', 'on-demand'),
      };
    },
  },
  cursor: {
    label: 'Cursor',
    defaultScope: 'project',
    resolve(_scope, dest) {
      const base = dest || process.cwd();
      return {
        root: base,
        instructions: path.join(base, 'AGENTS.md'),
        cursorRule: path.join(base, '.cursor', 'rules', 'meridian-dev.mdc'),
        agentsDir: path.join(base, '.cursor', 'agents'),
        skillsDir: path.join(base, '.cursor', 'skills'),
        commandsDir: path.join(base, '.cursor', 'commands'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
  codex: {
    label: 'OpenAI Codex CLI',
    defaultScope: 'global',
    resolve(scope, dest) {
      const home = os.homedir();
      if (dest) {
        return {
          root: dest,
          instructions: path.join(dest, 'AGENTS.md'),
          agentsDir: path.join(dest, 'agents'),
          skillsDir: path.join(dest, '.agents', 'skills'),
          commandsDir: path.join(dest, 'commands'),
          onDemandDir: path.join(dest, 'skills-library', 'on-demand'),
        };
      }
      if (scope === 'global') {
        const codexDir = path.join(home, '.codex');
        return {
          root: codexDir,
          instructions: path.join(codexDir, 'AGENTS.md'),
          agentsDir: path.join(codexDir, 'agents'),
          skillsDir: path.join(home, '.agents', 'skills'),
          commandsDir: path.join(codexDir, 'commands'),
          onDemandDir: path.join(codexDir, 'skills-library', 'on-demand'),
        };
      }
      const base = process.cwd();
      return {
        root: base,
        instructions: path.join(base, 'AGENTS.md'),
        agentsDir: path.join(base, '.codex', 'agents'),
        skillsDir: path.join(base, '.agents', 'skills'),
        commandsDir: path.join(base, '.codex', 'commands'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
  copilot: {
    label: 'GitHub Copilot',
    defaultScope: 'project',
    resolve(_scope, dest) {
      const base = dest || process.cwd();
      return {
        root: base,
        instructions: path.join(base, '.github', 'copilot-instructions.md'),
        agentsDir: path.join(base, '.github', 'agents'),
        skillsDir: path.join(base, '.agents', 'skills'),
        commandsDir: path.join(base, '.github', 'prompts'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
  windsurf: {
    label: 'Windsurf',
    defaultScope: 'project',
    resolve(_scope, dest) {
      const base = dest || process.cwd();
      return {
        root: base,
        instructions: path.join(base, '.windsurf', 'rules', 'meridian-dev.md'),
        agentsDir: path.join(base, '.windsurf', 'agents'),
        skillsDir: path.join(base, '.agents', 'skills'),
        commandsDir: path.join(base, '.windsurf', 'workflows'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
  cline: {
    label: 'Cline',
    defaultScope: 'project',
    resolve(_scope, dest) {
      const base = dest || process.cwd();
      return {
        root: base,
        instructions: path.join(base, '.clinerules', 'meridian-dev.md'),
        agentsDir: path.join(base, '.clinerules', 'agents'),
        skillsDir: path.join(base, '.agents', 'skills'),
        commandsDir: path.join(base, '.clinerules', 'commands'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
  roo: {
    label: 'Roo Code',
    defaultScope: 'project',
    resolve(_scope, dest) {
      const base = dest || process.cwd();
      return {
        root: base,
        instructions: path.join(base, '.roo', 'rules', 'meridian-dev.md'),
        agentsDir: path.join(base, '.roo', 'agents'),
        skillsDir: path.join(base, '.agents', 'skills'),
        commandsDir: path.join(base, '.roo', 'commands'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
  gemini: {
    label: 'Gemini CLI',
    defaultScope: 'global',
    resolve(scope, dest) {
      const base = dest || (scope === 'global' ? path.join(os.homedir(), '.gemini') : process.cwd());
      return {
        root: base,
        instructions: path.join(base, 'GEMINI.md'),
        agentsDir: path.join(base, 'agents'),
        skillsDir: dest ? path.join(base, '.agents', 'skills') : path.join(os.homedir(), '.agents', 'skills'),
        commandsDir: path.join(base, 'commands'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
  antigravity: {
    label: 'Antigravity',
    defaultScope: 'global',
    resolve(scope, dest) {
      const base = dest || (scope === 'global' ? path.join(os.homedir(), '.gemini', 'config') : process.cwd());
      return {
        root: base,
        instructions: path.join(base, 'AGENTS.md'),
        agentsDir: path.join(base, 'agents'),
        skillsDir: path.join(base, 'skills'),
        commandsDir: path.join(base, 'commands'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
  opencode: {
    label: 'OpenCode v2 (native + optional plugins)',
    defaultScope: 'global',
    resolve(_scope, dest) {
      const base = dest || path.join(os.homedir(), '.config', 'opencode');
      return {
        root: base,
        instructions: path.join(base, 'AGENTS.md'),
        agentsDir: path.join(base, 'agents'),
        skillsDir: path.join(base, 'skills'),
        commandsDir: path.join(base, 'commands'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
        includeOpenCodeExtras: true,
      };
    },
  },
  generic: {
    label: 'Any AGENTS.md Tool (Zed, Amp, Factory, Devin, Aider)',
    defaultScope: 'project',
    resolve(_scope, dest) {
      const base = dest || process.cwd();
      return {
        root: base,
        instructions: path.join(base, 'AGENTS.md'),
        agentsDir: path.join(base, 'agents'),
        skillsDir: path.join(base, '.agents', 'skills'),
        commandsDir: path.join(base, 'commands'),
        onDemandDir: path.join(base, 'skills-library', 'on-demand'),
      };
    },
  },
};

function parseArgs(argv) {
  const opts = {
    target: null,
    scope: null,
    dest: null,
    dryRun: false,
    force: false,
    uninstall: false,
    withOnDemand: true,
    list: false,
    help: false,
  };
  function takeValue(flag, idx) {
    const val = argv[idx];
    if (!val || val.startsWith('-')) {
      console.error(`Missing value for ${flag}.`);
      process.exit(1);
    }
    return val;
  }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--target' || a === '-t') opts.target = takeValue(a, ++i).toLowerCase();
    else if (a === '--scope' || a === '-s') opts.scope = takeValue(a, ++i).toLowerCase();
    else if (a === '--dest' || a === '-d') opts.dest = path.resolve(takeValue(a, ++i));
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--force') opts.force = true;
    else if (a === '--uninstall') opts.uninstall = true;
    else if (a === '--no-on-demand') opts.withOnDemand = false;
    else if (a === '--list') opts.list = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('-')) {
      console.error(`Unknown option: "${a}". Run with --help for usage.`);
      process.exit(1);
    } else if (!opts.target) opts.target = a.toLowerCase();
  }
  return opts;
}

function printHelp() {
  console.log(`Meridian Dev — Universal Multi-Harness Installer

Usage:
  node bin/install.js --target <tool> [options]
  npx github:aniket2348823/meridian-dev --target <tool> [options]

Options:
  --target, -t <name>   Target coding setup (see --list)
  --scope,  -s <mode>   global | project (defaults per tool)
  --dest,   -d <dir>    Custom destination directory
  --no-on-demand        Skip the 159-skill skills-library/on-demand/ catalog
  --dry-run             Preview every file action without writing
  --force               Overwrite instruction file instead of fenced merge
  --uninstall           Remove Meridian Dev fenced block & installed files
  --list                List all supported coding setups
  --help,   -h          Show this help
`);
}

function printList() {
  console.log('Supported Meridian Dev install targets:\n');
  for (const [key, spec] of Object.entries(TARGETS)) {
    console.log(`  ${key.padEnd(13)} ${spec.label} (default scope: ${spec.defaultScope})`);
  }
}

function isSubPath(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

function copyDirSync(src, dst, { dryRun, excludeNames = new Set() } = {}) {
  let count = 0;
  if (!fs.existsSync(src)) return count;
  if (isSubPath(src, dst)) {
    throw new Error(`Refusing to copy directory into itself: ${src} -> ${dst}`);
  }
  if (!dryRun) fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    if (EXCLUDE_DIRS.has(entry.name) || excludeNames.has(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) {
      count += copyDirSync(s, d, { dryRun, excludeNames });
    } else if (entry.isFile()) {
      if (!dryRun) {
        fs.mkdirSync(path.dirname(d), { recursive: true });
        fs.copyFileSync(s, d);
      }
      count++;
    }
  }
  return count;
}

function upsertFencedFile(filePath, content, { dryRun, force }) {
  const wrapped = `${FENCE_BEGIN}\n${content.trim()}\n${FENCE_END}\n`;
  const existed = fs.existsSync(filePath);
  if (!existed || force) {
    if (!dryRun) {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, wrapped, 'utf8');
    }
    return existed ? 'overwrote' : 'created';
  }
  const existing = fs.readFileSync(filePath, 'utf8');
  const startIdx = existing.indexOf(FENCE_BEGIN);
  const endIdx = existing.indexOf(FENCE_END);
  let next;
  let action;
  if (startIdx !== -1 && endIdx !== -1 && endIdx > startIdx) {
    next = existing.slice(0, startIdx) + wrapped.trimEnd() + existing.slice(endIdx + FENCE_END.length);
    action = 'updated-fenced';
  } else {
    next = existing.trimEnd() + '\n\n' + wrapped;
    action = 'appended-fenced';
  }
  if (!dryRun) fs.writeFileSync(filePath, next, 'utf8');
  return action;
}

function removeFencedBlock(filePath, { dryRun }) {
  if (!fs.existsSync(filePath)) return 'absent';
  const existing = fs.readFileSync(filePath, 'utf8');
  const startIdx = existing.indexOf(FENCE_BEGIN);
  const endIdx = existing.indexOf(FENCE_END);
  if (startIdx === -1 || endIdx === -1 || endIdx <= startIdx) return 'untouched';
  const remaining = (existing.slice(0, startIdx) + existing.slice(endIdx + FENCE_END.length)).trim();
  if (!dryRun) {
    if (!remaining) fs.unlinkSync(filePath);
    else fs.writeFileSync(filePath, remaining + '\n', 'utf8');
  }
  return remaining ? 'stripped-fenced' : 'removed-file';
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) { printHelp(); process.exit(0); }
  if (opts.list) { printList(); process.exit(0); }
  if (!opts.target || !TARGETS[opts.target]) {
    console.error(opts.target ? `Unknown target: "${opts.target}".` : 'Missing --target <tool>.');
    console.error(`Valid targets: ${Object.keys(TARGETS).join(', ')}`);
    process.exit(1);
  }

  const spec = TARGETS[opts.target];
  const scope = opts.scope || spec.defaultScope;
  if (!['global', 'project'].includes(scope)) {
    console.error(`Invalid --scope "${scope}". Expected "global" or "project".`);
    process.exit(1);
  }
  const plan = spec.resolve(scope, opts.dest);
  const tag = opts.dryRun ? '[DRY-RUN] ' : '';

  console.log(`${tag}Meridian Dev -> ${spec.label} (scope=${scope})`);
  console.log(`${tag}Destination root: ${plan.root}`);

  // Prevent modifying or uninstalling the source repository itself
  const sameRoot = path.resolve(plan.root) === path.resolve(SRC_ROOT);

  if (opts.uninstall) {
    if (sameRoot) {
      console.error(`Refusing to --uninstall inside the source repository itself (${SRC_ROOT}). Pass --dest <target-dir>.`);
      process.exit(1);
    }
    const instStatus = removeFencedBlock(plan.instructions, { dryRun: opts.dryRun });
    console.log(`  ${tag}instructions (${instStatus}): ${plan.instructions}`);
    if (plan.cursorRule && fs.existsSync(plan.cursorRule)) {
      if (!opts.dryRun) fs.unlinkSync(plan.cursorRule);
      console.log(`  ${tag}removed cursor rule: ${plan.cursorRule}`);
    }
    console.log(`${tag}Uninstall complete (copied skill/agent folders left intact if shared with other setups).`);
    process.exit(0);
  }

  // 1. Primary instructions file (AGENTS.md / CLAUDE.md / GEMINI.md / copilot-instructions.md / rules)
  if (!sameRoot) {
    const agentsMd = fs.readFileSync(path.join(SRC_ROOT, 'AGENTS.md'), 'utf8');
    const action = upsertFencedFile(plan.instructions, agentsMd, { dryRun: opts.dryRun, force: opts.force });
    console.log(`  ${tag}instructions (${action}): ${plan.instructions}`);
  } else {
    console.log(`  ${tag}instructions (in-place): ${plan.instructions}`);
  }

  // 2. Cursor .mdc rule (if target === cursor)
  if (plan.cursorRule && !sameRoot) {
    const srcRule = path.join(SRC_ROOT, '.cursor', 'rules', 'meridian-dev.mdc');
    if (fs.existsSync(srcRule)) {
      if (!opts.dryRun) {
        fs.mkdirSync(path.dirname(plan.cursorRule), { recursive: true });
        fs.copyFileSync(srcRule, plan.cursorRule);
      }
      console.log(`  ${tag}cursor rule: ${plan.cursorRule}`);
    }
  }

  // 3. Agents (strictly excluding local-only bug-bounty.md)
  if (!sameRoot) {
    const aCount = copyDirSync(path.join(SRC_ROOT, 'agents'), plan.agentsDir, {
      dryRun: opts.dryRun,
      excludeNames: EXCLUDE_AGENTS,
    });
    console.log(`  ${tag}agents (${aCount} files): ${plan.agentsDir}`);

    // 4. Active core skills
    const sCount = copyDirSync(path.join(SRC_ROOT, 'skills'), plan.skillsDir, { dryRun: opts.dryRun });
    console.log(`  ${tag}active skills (${sCount} files): ${plan.skillsDir}`);

    // 5. Slash commands
    const cCount = copyDirSync(path.join(SRC_ROOT, 'commands'), plan.commandsDir, { dryRun: opts.dryRun });
    console.log(`  ${tag}commands (${cCount} files): ${plan.commandsDir}`);

    // 6. Optional on-demand 159-skill catalog
    if (opts.withOnDemand) {
      const oCount = copyDirSync(path.join(SRC_ROOT, 'skills-library', 'on-demand'), plan.onDemandDir, { dryRun: opts.dryRun });
      console.log(`  ${tag}on-demand catalog (${oCount} files): ${plan.onDemandDir}`);
    }

    // 7. Optional OpenCode v2 runtime extras (plugins + example config)
    if (plan.includeOpenCodeExtras) {
      const pCount = copyDirSync(path.join(SRC_ROOT, 'plugins'), path.join(plan.root, 'plugins'), { dryRun: opts.dryRun });
      const exSrc = path.join(SRC_ROOT, 'opencode.example.json');
      const exDst = path.join(plan.root, 'opencode.json');
      if (fs.existsSync(exSrc) && !fs.existsSync(exDst)) {
        if (!opts.dryRun) fs.copyFileSync(exSrc, exDst);
        console.log(`  ${tag}opencode config initialized: ${exDst}`);
      }
      console.log(`  ${tag}opencode runtime plugins (${pCount} files): ${path.join(plan.root, 'plugins')}`);
    }
  }

  console.log(`\n${tag}Meridian Dev ready for ${spec.label}.`);
}

main();
