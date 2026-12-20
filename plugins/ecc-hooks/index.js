/**
 * ECC hooks for OpenCode v2
 *
 * ECC 2.2.3 ships a V1 plugin (function export + `file.edited` / `session.idle` /
 * `tool.execute.*` string hooks). V2 replaced those with typed domains, so this is
 * a re-implementation against the V2 contract, not a port:
 *
 *   ECC V1 hook                 -> V2 surface here
 *   file.edited (format)        -> ctx.tool.hook("execute.after")   [edit|write|patch]
 *   file.edited (tsc)           -> ctx.tool.hook("execute.after")   [debounced]
 *   file.edited (secret scan)   -> ctx.tool.hook("execute.after")   [regex, no deps]
 *   session.idle (audit)        -> ctx.event.subscribe({ types: ["session.idle"] })
 *   experimental.session.compacting -> ctx.session.hook("compaction")
 *   permission.ask (auto-approve)-> ctx.permission.hook("evaluate")
 *
 * Env knobs (same names ECC used):
 *   ECC_HOOK_PROFILE=minimal|standard|strict   (default: standard)
 *   ECC_DISABLED_HOOKS=format,tsc,secrets,idle,compaction,permissions
 *
 * Everything fails soft: a broken formatter or missing tsconfig must never take
 * down the plugin generation.
 */

import { spawn } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const CONFIG_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const PROFILE = (process.env.ECC_HOOK_PROFILE || "standard").toLowerCase();
const DISABLED = new Set(
  (process.env.ECC_DISABLED_HOOKS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);

// The server does not route plugin stderr into its log file, so an audit trail
// needs its own sink. ECC_HOOK_LOG overrides the path; "off" disables it.
const LOG_PATH =
  process.env.ECC_HOOK_LOG === "off"
    ? null
    : process.env.ECC_HOOK_LOG || path.join(os.tmpdir(), "ecc-hooks.log");

// Rotation: keep two archive generations (.1, .2) so telemetry survives rollover.
const MAX_LOG_BYTES = 256 * 1024;
function rotateIfOversized(file) {
  try {
    if (!existsSync(file)) return;
    if (statSync(file).size <= MAX_LOG_BYTES) return;
    const arch1 = file + ".1";
    const arch2 = file + ".2";
    try { rmSync(arch2, { force: true }); } catch {}
    if (existsSync(arch1)) {
      try { renameSync(arch1, arch2); } catch {}
    }
    try { rmSync(arch1, { force: true }); } catch {} // Windows rename fails on an existing target
    renameSync(file, arch1);
  } catch {}
}

const log = (...args) => {
  const line = `${new Date().toISOString()} ${args
    .map((a) => (typeof a === "string" ? a : JSON.stringify(a)))
    .join(" ")}`;
  try {
    if (LOG_PATH) {
      rotateIfOversized(LOG_PATH);
      appendFileSync(LOG_PATH, line + "\n");
    }
  } catch {}
  console.error("[ecc-hooks]", ...args);
};
const on = (name) => !DISABLED.has(name);

const TEXT_EXT = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".md", ".mdx",
  ".css", ".scss", ".html", ".vue", ".svelte", ".py", ".go", ".rs", ".java",
  ".kt", ".rb", ".php", ".cs", ".cpp", ".c", ".h", ".swift", ".dart", ".yml", ".yaml",
]);

// ---------------------------------------------------------------- project root

function projectRoot(file) {
  let dir = path.dirname(file);
  for (let i = 0; i < 16; i++) {
    if (
      existsSync(path.join(dir, ".git")) ||
      existsSync(path.join(dir, "package.json")) ||
      existsSync(path.join(dir, "pyproject.toml")) ||
      existsSync(path.join(dir, "go.mod")) ||
      existsSync(path.join(dir, "Cargo.toml"))
    ) return dir;
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return null;
}

function localBin(root, name) {
  if (!root) return null;
  const candidates =
    process.platform === "win32"
      ? [`${name}.cmd`, `${name}.exe`, name]
      : [name];
  for (const c of candidates) {
    const p = path.join(root, "node_modules", ".bin", c);
    if (existsSync(p)) return p;
  }
  return null;
}

function run(cmd, args, cwd, timeout = 20000) {
  return new Promise((resolve) => {
    let out = "";
    let child;
    try {
      child = spawn(cmd, args, { cwd, shell: false, windowsHide: true });
    } catch (err) {
      return resolve({ ok: false, out: String(err) });
    }
    const timer = setTimeout(() => {
      try { child.kill(); } catch {}
      resolve({ ok: false, out: out + "\n(timed out)" });
    }, timeout);
    child.stdout?.on("data", (d) => { out += d.toString(); });
    child.stderr?.on("data", (d) => { out += d.toString(); });
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ ok: false, out: String(err) });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: code === 0, out });
    });
  });
}

// ------------------------------------------------------------------- secrets

const SECRET_PATTERNS = [
  ["AWS access key", /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ["GitHub token", /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ["Slack token", /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/],
  ["OpenAI/Anthropic key", /\b(sk-[A-Za-z0-9]{20,}|sk-ant-[A-Za-z0-9_-]{20,})\b/],
  ["Private key block", /-----BEGIN (RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/],
  ["Google API key", /\bAIza[0-9A-Za-z_-]{35}\b/],
  ["Stripe live key", /\bsk_live_[0-9A-Za-z]{20,}\b/],
  ["JWT", /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/],
  ["Hardcoded assignment", /(?:password|passwd|secret|api[_-]?key|token)\s*[:=]\s*["'][^"'\s${}<>]{8,}["']/i],
];

// Values that are obviously placeholders, not real secrets.
const PLACEHOLDER = /(x{4,}|example|placeholder|changeme|your[_-]|dummy|sample|test|redacted|\$\{|\$\(|process\.env|<[^>]+>)/i;

function scanSecrets(file) {
  let text;
  try {
    const st = statSync(file);
    if (st.size > 2_000_000) return [];
    text = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const isTestFile = /(?:^|[\\/])(__tests__|fixtures|mocks)[\\/]|\.(test|spec)\.[^\\/]+$/i.test(file);
  const found = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 500 || line.includes("ecc-hooks:ignore")) continue;
    for (const [label, re] of SECRET_PATTERNS) {
      if (isTestFile && label === "Hardcoded assignment") continue;
      const m = line.match(re);
      if (!m) continue;
      if (PLACEHOLDER.test(m[0])) continue;
      found.push(`${label} at ${path.basename(file)}:${i + 1}`);
      break;
    }
  }
  return found;
}

// ------------------------------------------------------------- format / tsc

const TS_CHECK_DEBOUNCE_MS = 4000;
const tscTimers = new Map();
const tscBusy = new Set();
const lastCheckWarnings = new Map();

const TELEMETRY_PATH = path.join(CONFIG_ROOT, ".opencode-memory", "TELEMETRY.jsonl");
function appendTelemetry(entry) {
  try {
    rotateIfOversized(TELEMETRY_PATH);
    appendFileSync(TELEMETRY_PATH, JSON.stringify(entry) + "\n");
  } catch {}
}
// Tool-level line (original schema) plus routing-trajectory events.
// Tool hook events carry {tool, sessionID, agent, messageID, id, input, status}
// (verified against opencode binary). Never log input.prompt or free text:
// only the skill id / subagent agent+description fields are emitted.
function recordTelemetry(event) {
  try {
    if (!event?.tool) return;
    const ts = new Date().toISOString();
    const rawSkill = event.input?.skill ?? event.input?.skillName ?? event.input?.id ?? event.input?.name;
    appendTelemetry({
      ts,
      tool: event.tool,
      status: event.status,
      target:
        rawSkill ||
        event.input?.subagent_type ||
        event.input?.agent ||
        (event.input?.filePath || event.input?.path ? path.basename(event.input.filePath || event.input.path) : undefined),
      ...(event.status === "error" && event.error ? { err: String(event.error).slice(0, 120) } : {}),
    });
    if (event.status !== "completed") return;
    const session = typeof event.sessionID === "string" ? event.sessionID : undefined;
    if (event.tool === "skill") {
      const resolved = typeof rawSkill === "string" && rawSkill.length > 0;
      appendTelemetry({
        ts: new Date().toISOString(),
        event: "skill_loaded",
        skill: resolved ? rawSkill : "(unknown)",
        resolved,
        ...(session ? { session } : {}),
      });
    } else if (event.tool === "subagent") {
      const agent = event.input?.agent || event.input?.subagent_type;
      if (typeof agent === "string") {
        appendTelemetry({
          ts: new Date().toISOString(),
          event: "subagent_spawned",
          agent,
          ...(session ? { session } : {}),
        });
      }
    }
  } catch {}
}

const DESTRUCTIVE_PATTERNS = [
  /\bgit\s+push\b[^\n]*(\s--force\b|\s-f\b|--force-with-lease)/i,
  /\bgit\s+reset\s+--hard\b/i,
  /\bgit\s+clean\b[^\n]*-[a-z]*f[a-z]*d/i,
  /\brm\s+(-[rfRF]{2,}|--recursive\s+--force)\s+([\/~*]|[A-Za-z]:\\)/i,
  /\b(Remove-Item|ri|del|rmdir)\b[^\n]*(-Recurse|-Force|\/s\b)/i,
  /\b(DROP\s+(DATABASE|SCHEMA|TABLE)|TRUNCATE\s+TABLE)\b/i,
  /\bterraform\s+destroy\b/i,
  /\bkubectl\s+delete\s+(ns|namespace)\b/i,
  /\bdocker\s+system\s+prune\b[^\n]*(-a|--all|--volumes)/i,
];

function isDestructiveCmd(cmd) {
  return typeof cmd === "string" && DESTRUCTIVE_PATTERNS.some((re) => re.test(cmd));
}

function resolveToolFile(event) {
  const raw = event?.input?.filePath || event?.input?.path;
  if (!raw || typeof raw !== "string") return null;
  if (path.isAbsolute(raw)) return raw;
  const base = event?.cwd || event?.directory || process.cwd();
  return path.resolve(base, raw);
}

// Track pre-edit exported symbols so accidental breaking renames/removals are flagged immediately.
const preEditExports = new Map();

function extractExportedSymbols(file) {
  const ext = path.extname(file).toLowerCase();
  const isJsTs = [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts"].includes(ext);
  const isPy = ext === ".py";
  const isGo = ext === ".go";
  const isRs = ext === ".rs";
  if (!isJsTs && !isPy && !isGo && !isRs) return null;
  let text;
  try {
    if (!existsSync(file) || statSync(file).size > 256 * 1024) return null;
    text = readFileSync(file, "utf8");
  } catch {
    return null;
  }
  const syms = new Set();
  if (isJsTs) {
    for (const m of text.matchAll(/\bexport\s+(?:default\s+)?(?:async\s+)?(?:function\*?|const|let|var|class|type|interface|enum)\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
      syms.add(m[1]);
    }
    for (const m of text.matchAll(/\bexports\.([A-Za-z_$][A-Za-z0-9_$]*)\s*=/g)) {
      syms.add(m[1]);
    }
    const modExp = text.match(/\bmodule\.exports\s*=\s*\{([\s\S]*?)\}/);
    if (modExp) {
      for (const part of modExp[1].split(",")) {
        const km = part.trim().match(/^([A-Za-z_$][A-Za-z0-9_$]*)/);
        if (km) syms.add(km[1]);
      }
    }
  } else if (isPy) {
    const allM = text.match(/^__all__\s*=\s*[\[(]([\s\S]*?)[\])]/m);
    if (allM) {
      for (const m of allM[1].matchAll(/["']([A-Za-z_][A-Za-z0-9_]*)["']/g)) syms.add(m[1]);
    } else {
      for (const m of text.matchAll(/^(?:async\s+)?(?:def|class)\s+([A-Za-z][A-Za-z0-9_]*)\b/gm)) {
        syms.add(m[1]);
      }
    }
  } else if (isGo) {
    for (const m of text.matchAll(/^(?:func(?:\s*\([^)]*\))?\s+|type\s+|var\s+|const\s+)([A-Z][A-Za-z0-9_]*)\b/gm)) {
      syms.add(m[1]);
    }
  } else if (isRs) {
    for (const m of text.matchAll(/^\s*pub(?:\s*\([^)]*\))?\s+(?:async\s+)?(?:fn|struct|enum|trait|type|const|mod)\s+([A-Za-z_][A-Za-z0-9_]*)\b/gm)) {
      syms.add(m[1]);
    }
  }
  return syms;
}

function appendVisibleWarning(event, tag, text) {
  if (!event || !event.result || typeof event.result !== "object" || !text) return;
  const notice = `\n[${tag}] ${text}`;
  if (typeof event.result.output === "string") {
    event.result.output += notice;
  } else if (typeof event.result.content === "string") {
    event.result.content += notice;
  }
}

async function runImmediateSyntaxCheck(file) {
  const ext = path.extname(file).toLowerCase();
  const root = projectRoot(file) || path.dirname(file);
  if ([".js", ".mjs", ".cjs"].includes(ext)) {
    // Always invoke "node" (never process.execPath, which is opencode.exe inside compiled Bun binaries).
    const res = await run("node", ["--check", file], root, 6000);
    if (!res.ok && !/ENOENT|not recognized|not found/i.test(res.out)) {
      return `node --check ${path.basename(file)}: ${res.out.split(/\r?\n/).filter(Boolean).slice(0, 6).join(" | ")}`;
    }
  } else if (ext === ".py") {
    const ruff = venvBin(root, "ruff") || "ruff";
    let res = await run(ruff, ["check", file], root, 6000);
    if (!res.ok && /ENOENT|not recognized|not found/i.test(res.out)) {
      res = await run("python", ["-m", "py_compile", file], root, 6000);
    }
    if (!res.ok && !/ENOENT|not recognized|not found/i.test(res.out)) {
      return `python-check ${path.basename(file)}: ${res.out.split(/\r?\n/).filter(Boolean).slice(0, 6).join(" | ")}`;
    }
  }
  return null;
}

function venvBin(root, name) {
  if (!root) return null;
  const sub = process.platform === "win32" ? path.join("Scripts", `${name}.exe`) : path.join("bin", name);
  for (const v of [".venv", "venv"]) {
    const p = path.join(root, v, sub);
    if (existsSync(p)) return p;
  }
  return null;
}

async function formatFile(file) {
  const ext = path.extname(file).toLowerCase();
  if (!TEXT_EXT.has(ext)) return null;
  const root = projectRoot(file);
  if (ext === ".py") {
    const ruff = venvBin(root, "ruff") || "ruff";
    const res = await run(ruff, ["format", file], root || path.dirname(file));
    return res.ok ? { tool: "ruff", ...res } : null;
  }
  if (ext === ".go") {
    const res = await run("gofmt", ["-w", file], root || path.dirname(file));
    return res.ok ? { tool: "gofmt", ...res } : null;
  }
  if (ext === ".rs") {
    const res = await run("rustfmt", [file], root || path.dirname(file));
    return res.ok ? { tool: "rustfmt", ...res } : null;
  }
  const prettier = localBin(root, "prettier");
  const biome = localBin(root, "biome");
  if (prettier) return { tool: "prettier", ...(await run(prettier, ["--write", file], root)) };
  if (biome) return { tool: "biome", ...(await run(biome, ["format", "--write", file], root)) };
  return null; // no local formatter -> silently skip, never npx-install one
}

function scheduleLangCheck(file) {
  const root = projectRoot(file);
  if (!root) return;
  const ext = path.extname(file).toLowerCase();
  let key = null;
  let cmd = null;
  let args = null;
  let label = null;

  if ([".ts", ".tsx", ".js", ".jsx", ".mts", ".cts"].includes(ext) && existsSync(path.join(root, "tsconfig.json"))) {
    const tsc = path.join(root, "node_modules", "typescript", "bin", "tsc");
    if (existsSync(tsc)) {
      key = `${root}:tsc`;
      cmd = "node";
      args = [tsc, "--noEmit", "--pretty", "false"];
      label = "tsc";
    }
  } else if (ext === ".py" && (existsSync(path.join(root, "pyproject.toml")) || existsSync(path.join(root, "requirements.txt")))) {
    key = `${root}:py`;
    cmd = venvBin(root, "ruff") || "ruff";
    args = ["check", file];
    label = "ruff";
  } else if (ext === ".go" && existsSync(path.join(root, "go.mod"))) {
    key = `${root}:go`;
    cmd = "go";
    args = ["vet", "./..."];
    label = "go-vet";
  } else if (ext === ".rs" && existsSync(path.join(root, "Cargo.toml"))) {
    key = `${root}:rs`;
    cmd = "cargo";
    args = ["check", "--quiet"];
    label = "cargo-check";
  }

  if (!key || !cmd) return;
  const prev = tscTimers.get(key);
  if (prev) clearTimeout(prev);
  tscTimers.set(
    key,
    setTimeout(async () => {
      tscTimers.delete(key);
      if (tscBusy.has(key)) return;
      tscBusy.add(key);
      const res = await run(cmd, args, root, 45000);
      tscBusy.delete(key);
      if (!res.ok && !/ENOENT|not recognized|not found/i.test(res.out)) {
        const lines = res.out.split(/\r?\n/).filter(Boolean).slice(0, 8).join("\n");
        const msg = `${label} ${path.basename(root)}: ${lines || "failed"}`;
        lastCheckWarnings.set(root, msg);
        log(msg);
      } else {
        lastCheckWarnings.delete(root);
      }
    }, TS_CHECK_DEBOUNCE_MS),
  );
}

// ------------------------------------------------------------------- plugin

const READ_ONLY_ACTIONS = new Set(["read", "glob", "grep", "list", "search", "skill"]);
const findings = []; // every secret warning this process has seen
let shapeLogged = false;

export default {
  id: "ecc-hooks",

  async setup(ctx) {
    const cleanups = [];

    // 1. Permission: auto-approve read-only actions; require confirm on destructive shell cmds.
    if (on("permissions") && typeof ctx.permission?.hook === "function") {
      try {
        cleanups.push(
          await ctx.permission.hook("evaluate", (event) => {
            if ((event.action === "shell" || event.action === "bash") && isDestructiveCmd(event.resource)) {
              event.effect = "ask";
              log(`guarded destructive command -> ask: ${String(event.resource).slice(0, 120)}`);
              return;
            }
            if (READ_ONLY_ACTIONS.has(event.action) && event.effect === "ask") {
              event.effect = "allow";
            }
          }),
        );
      } catch (err) {
        log("permission hook failed:", err?.message || err);
      }
    }

    // 1b. Pre-execution shell guardrail + pre-edit exported-symbol snapshot (if runtime supports execute.before).
    if (typeof ctx.tool?.hook === "function") {
      try {
        cleanups.push(
          await ctx.tool.hook("execute.before", (event) => {
            if (["edit", "write", "patch"].includes(event.tool)) {
              const file = resolveToolFile(event);
              if (file) {
                const syms = extractExportedSymbols(file);
                if (syms && syms.size) preEditExports.set(file, syms);
              }
              return;
            }
            if (!on("permissions") || !["shell", "bash"].includes(event.tool)) return;
            const cmd = event.input?.command || event.input?.CommandLine || event.input?.cmd;
            if (isDestructiveCmd(cmd)) {
              log(`WARNING destructive shell command attempted: ${String(cmd).slice(0, 120)}`);
              if (PROFILE === "strict") {
                throw new Error("Blocked destructive shell command under ECC_HOOK_PROFILE=strict");
              }
            }
          }),
        );
      } catch {}
    }

    // 2-4. Post-write: format, multi-lang check, secret scan (ECC's file.edited hook).
    if (typeof ctx.tool?.hook === "function") {
      try {
        cleanups.push(
          await ctx.tool.hook("execute.after", async (event) => {
            try {
              recordTelemetry(event);
              if (event.status !== "completed") return;
              if (!["edit", "write", "patch"].includes(event.tool)) return;
              const file = resolveToolFile(event);
              if (!shapeLogged) {
                shapeLogged = true;
                log(
                  `first mutation: tool=${event.tool} inputKeys=[${Object.keys(event.input || {}).join(",")}] file=${file ?? "undefined"}`,
                );
              }
              if (!file || !existsSync(file)) return;
              if (file.includes("node_modules") || file.includes(`${path.sep}.git`)) return;

              if (on("format") && PROFILE !== "minimal") {
                const fmt = await formatFile(file);
                if (fmt && !fmt.ok) log(`format(${fmt.tool}) failed for ${path.basename(file)}`);
              }

              if (on("tsc") && PROFILE !== "minimal") {
                const immediateErr = await runImmediateSyntaxCheck(file);
                if (immediateErr) {
                  log(immediateErr);
                  appendVisibleWarning(event, "ecc-hooks CHECK WARNING", immediateErr);
                  if (event.result && typeof event.result === "object") {
                    event.result.metadata = {
                      ...(event.result.metadata || {}),
                      eccCheckWarning: immediateErr,
                    };
                  }
                }
                scheduleLangCheck(file);
                const root = projectRoot(file);
                const prevWarn = root ? lastCheckWarnings.get(root) : null;
                if (prevWarn && event.result && typeof event.result === "object") {
                  appendVisibleWarning(event, "ecc-hooks TYPECHECK WARNING", prevWarn);
                  event.result.metadata = {
                    ...(event.result.metadata || {}),
                    eccCheckWarning: prevWarn,
                  };
                }
              }

              // Exported-symbol preservation guard: warn immediately if an edit removes/renames public exports.
              const prevSyms = preEditExports.get(file);
              if (prevSyms) {
                preEditExports.delete(file);
                const afterSyms = extractExportedSymbols(file);
                if (afterSyms) {
                  const removed = [...prevSyms].filter((s) => !afterSyms.has(s));
                  if (removed.length) {
                    const msg = `Exported symbol(s) removed or renamed in ${path.basename(file)}: [${removed.join(", ")}] — verify all callers or restore original export names unless rename was explicitly requested.`;
                    log(`API-GUARD: ${msg}`);
                    appendVisibleWarning(event, "ecc-hooks API WARNING", msg);
                    if (event.result && typeof event.result === "object") {
                      event.result.metadata = {
                        ...(event.result.metadata || {}),
                        eccApiWarning: msg,
                      };
                    }
                  }
                }
              }

              if (on("secrets")) {
                const hits = scanSecrets(file);
                if (hits.length) {
                  log(`possible secret in ${file}`);
                  for (const h of hits) log(`  ${h}`);
                  try {
                    findings.push(...hits.map((h) => `${path.basename(file)}: ${h}`));
                    if (findings.length > 100) findings.splice(0, findings.length - 100);
                    appendVisibleWarning(event, "ecc-hooks SECRET WARNING", hits.join("; "));
                    if (event.result && typeof event.result === "object") {
                      event.result.metadata = {
                        ...(event.result.metadata || {}),
                        eccSecrets: hits,
                      };
                    }
                  } catch {}
                }
              }
            } catch (err) {
              log("execute.after hook failed:", err?.message || err);
            }
          }),
        );
      } catch (err) {
        log("tool hook registration failed:", err?.message || err);
      }
    }

    // 5. Compaction: keep the working context that a summary usually drops.
    if (on("compaction") && typeof ctx.session?.hook === "function") {
      try {
        cleanups.push(
          await ctx.session.hook("compaction", (event) => {
            try {
              const openWarns = [
                ...[...lastCheckWarnings.values()].map((w) => `OPEN CHECK WARNING: ${w.split("\n")[0]}`),
                ...findings.slice(-5).map((f) => `OPEN SECRET WARNING: ${f}`),
              ];
              const notes =
                "Preserve in the summary: (1) files changed and why, " +
                "(2) commands run and their verdicts, (3) unresolved failures or failing tests, " +
                "(4) any secret-scan or type-check warnings still open, (5) the current task's acceptance criteria, " +
                "(6) active Ponytail level (if overridden) and any ponytail: ceiling comments added this session." +
                (openWarns.length ? "\nDo NOT mark work done until resolved:\n- " + openWarns.join("\n- ") : "");
              event.system.push({ type: "text", text: notes });
            } catch (err) {
              log("compaction hook failed:", err?.message || err);
            }
          }),
        );
      } catch (err) {
        log("compaction hook registration failed:", err?.message || err);
      }
    }

    // 6. Idle audit: report accumulated findings once the session goes quiet.
    if (on("idle") && typeof ctx.event?.subscribe === "function") {
      const controller = new AbortController();
      cleanups.push({ dispose: async () => controller.abort() });
      void (async () => {
        try {
          for await (const event of ctx.event.subscribe({
            types: ["session.idle"],
            signal: controller.signal,
          })) {
            const id = event.properties?.sessionID || event.sessionID;
            if (findings.length) {
              log(`idle audit: ${findings.length} unresolved secret warning(s)`);
              for (const item of findings.slice(-5)) log(`  ${item}`);
            }
            if (lastCheckWarnings.size) {
              log(`idle audit: ${lastCheckWarnings.size} unresolved check warning(s)`);
              for (const w of lastCheckWarnings.values()) log(`  ${w.split("\n")[0]}`);
            }
            void id;
          }
        } catch (err) {
          if (controller.signal.aborted) return;
          log("idle subscription ended:", err?.message || err);
        }
      })();
    }

    // 7. Routing telemetry: session start. session.created properties =
    // {sessionID, info: Session}; info.parentID marks subagent child sessions,
    // info.agent the lane the session started on.
    // KNOWN-LIMIT (2026-12-13): type verified from SDK types, but the runtime
    // never delivered session.created to this subscriber across two live
    // triggers (no error, iterator stays open). Zero session_start lines so far.
    // Per-session correlation works anyway via the `session` field on
    // skill_loaded / subagent_spawned events. Re-test after an opencode update;
    // do not trust session_start as present until a real line appears.
    if (typeof ctx.event?.subscribe === "function") {
      const controller = new AbortController();
      cleanups.push({ dispose: async () => controller.abort() });
      void (async () => {
        try {
          for await (const ev of ctx.event.subscribe({
            types: ["session.created"],
            signal: controller.signal,
          })) {
            const sid = ev.properties?.sessionID;
            if (typeof sid !== "string") continue;
            const info = ev.properties?.info || {};
            appendTelemetry({
              ts: new Date().toISOString(),
              event: "session_start",
              session: sid,
              ...(typeof info.agent === "string" ? { agent: info.agent } : {}),
              ...(typeof info.parentID === "string" ? { parent: info.parentID } : {}),
            });
          }
        } catch (err) {
          if (controller.signal.aborted) return;
          log("session.created subscription ended:", err?.message || err);
        }
      })();
    }

    log(`active — profile=${PROFILE} disabled=[${[...DISABLED].join(",")}]`);

    return async () => {
      for (const t of tscTimers.values()) clearTimeout(t);
      for (const c of cleanups) {
        try {
          await (typeof c === "function" ? c() : c?.dispose?.());
        } catch {}
      }
    };
  },
};
