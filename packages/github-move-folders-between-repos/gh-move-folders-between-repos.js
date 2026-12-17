#!/usr/bin/env node
/**
 * Move a subset of files/directories from a source GitHub repo into a target repo.
 * Supports preserving history for just those paths (via git-filter-repo) or doing a snapshot copy.
 *
 * Requirements:
 *  - git >= 2.30
 *  - Node.js >= 16
 *  - A GitHub PAT with 'repo' scope (GH_PAT env var)
 *  - For KEEP_HISTORY=true: git-filter-repo must be installed and available on PATH
 *
 * Usage examples:
 *   node gh-move-folders-between-repos.js \
 *     --src-repo org/source-repo \
 *     --target-repo org/target-repo \
 *     --src-ref main \
 *     --keep-history true \
 *     --dest-subdir imported \
 *     --paths '["docs","src/lib","README.md",".github/workflows"]'
 *
 *   Or use a config file:
 *   node gh-move-folders-between-repos.js --config ./config.json
 *
 * Sample config JSON:
 * {
 *   "srcRepo": "org/source-repo",
 *   "targetRepo": "org/target-repo",
 *   "srcRef": "main",
 *   "keepHistory": true,
 *   "destSubdir": "",
 *   "paths": ["docs","src/lib","README.md",".github/workflows"]
 * }
 */

const { execSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

// ----------------------
// Utility helpers
// ----------------------
function sh(cmd, opts = {}) {
  const options = {
    stdio: opts.stdio || "pipe",
    env: { ...process.env, ...(opts.env || {}) },
    cwd: opts.cwd || process.cwd(),
    shell: true,
  };
  try {
    const out = execSync(cmd, options);
    return out?.toString() ?? "";
  } catch (err) {
    if (opts.allowFail) return "";
    const msg = err?.stderr?.toString() || err?.message || String(err);
    throw new Error(`Command failed: ${cmd}\n${msg}`);
  }
}

function hasCommand(cmd) {
  const res = spawnSync(cmd, ["--version"], { stdio: "pipe", shell: true });
  return res.status === 0;
}

function ensureNoLeadingSlash(paths) {
  for (const p of paths) {
    if (p.startsWith("/")) {
      throw new Error(
        `Invalid path '${p}': use repo-root relative paths without leading '/'.`
      );
    }
  }
}

function nowBranchSuffix() {
  const pad = (n) => String(n).padStart(2, "0");
  const d = new Date();
  const ts =
    d.getFullYear().toString() +
    pad(d.getMonth() + 1) +
    pad(d.getDate()) +
    "-" +
    pad(d.getHours()) +
    pad(d.getMinutes()) +
    pad(d.getSeconds());
  return ts;
}

// ----------------------
// Parse args / config
// ----------------------
function parseArgs() {
  const args = process.argv.slice(2);
  const config = {};

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--config") {
      const file = args[++i];
      const json = JSON.parse(fs.readFileSync(file, "utf8"));
      Object.assign(config, json);
    } else if (a === "--src-repo") {
      config.srcRepo = args[++i];
    } else if (a === "--target-repo") {
      config.targetRepo = args[++i];
    } else if (a === "--src-ref") {
      config.srcRef = args[++i];
    } else if (a === "--keep-history") {
      const v = args[++i];
      config.keepHistory = v === "true" || v === true;
    } else if (a === "--dest-subdir") {
      config.destSubdir = args[++i];
    } else if (a === "--paths") {
      // Accept JSON array or comma-separated string
      const v = args[++i];
      try {
        const arr = JSON.parse(v);
        if (!Array.isArray(arr)) throw new Error();
        config.paths = arr;
      } catch {
        config.paths = v.split(",").map((s) => s.trim()).filter(Boolean);
      }
    }
  }

  // Defaults
  if (!("srcRef" in config)) config.srcRef = "main";
  if (!("keepHistory" in config)) config.keepHistory = true;
  if (!("destSubdir" in config)) config.destSubdir = "";

  return config;
}

function validateConfig(cfg) {
  if (!process.env.GH_PAT || !process.env.GH_PAT.trim()) {
    throw new Error(
      "GH_PAT environment variable is not set. Create a GitHub Personal Access Token with 'repo' scope and export GH_PAT."
    );
  }
  if (!cfg.srcRepo || !cfg.targetRepo) {
    throw new Error(
      "srcRepo and targetRepo are required (e.g., 'org/source-repo' and 'org/target-repo')."
    );
  }
  if (!cfg.paths || !Array.isArray(cfg.paths) || cfg.paths.length === 0) {
    throw new Error(
      "paths (array) is required. Example: [\"docs\",\"src/lib\",\"README.md\",\".github/workflows\"]"
    );
  }
  ensureNoLeadingSlash(cfg.paths);
}

// ----------------------
// Main
// ----------------------
(async function main() {
  const cfg = parseArgs();
  validateConfig(cfg);

  const GH_PAT = process.env.GH_PAT.trim();

  // Check basic tools
  if (!hasCommand("git")) {
    throw new Error("git is not installed or not on PATH.");
  }

  const workdir = fs.mkdtempSync(path.join(os.tmpdir(), "move-subset-"));
  process.on("exit", () => {
    try {
      fs.rmSync(workdir, { recursive: true, force: true });
    } catch {}
  });

  console.log(`Working directory: ${workdir}`);

  // Clone source
  console.log(`Cloning source repo: ${cfg.srcRepo} @ ${cfg.srcRef}`);
  sh(
    `git clone --no-tags --depth 1 --branch "${cfg.srcRef}" "https://${GH_PAT}@github.com/${cfg.srcRepo}.git" src`,
    { cwd: workdir, stdio: "inherit" }
  );

  const srcDir = path.join(workdir, "src");

  // Fetch full history for filter-repo correctness
  sh(`git fetch --unshallow || true`, { cwd: srcDir, stdio: "inherit" });
  sh(`git fetch --tags || true`, { cwd: srcDir, stdio: "inherit" });

  if (cfg.keepHistory) {
    if (!hasCommand("git-filter-repo")) {
      console.warn(
        "WARNING: git-filter-repo not found on PATH. Falling back to snapshot copy (no history)."
      );
      cfg.keepHistory = false;
    }
  }

  if (cfg.keepHistory) {
    console.log(
      "KEEP_HISTORY=true => Preserving history for selected paths via git-filter-repo"
    );

    const args = cfg.paths.map((p) => `--path "${p}"`).join(" ");
    // Rewrite history in-place to only include provided paths
    sh(`git filter-repo --force --quiet ${args}`, {
      cwd: srcDir,
      stdio: "inherit",
    });
  } else {
    console.log(
      "KEEP_HISTORY=false => Copying snapshot of selected paths at HEAD (no history)"
    );

    const extractedDir = path.join(workdir, "extracted");
    fs.mkdirSync(extractedDir, { recursive: true });

    // Validate existence and export each path
    for (const p of cfg.paths) {
      console.log(`Archiving path: ${p}`);

      // Check whether path exists in git tree (file or directory)
      // Try ls-tree directly on the path - will output something if it exists
      const checkResult = sh(
        `git ls-tree HEAD "${p}"`,
        { cwd: srcDir, allowFail: true }
      ).trim();

      if (!checkResult) {
        // List available top-level paths to help debug
        console.log("\nAvailable top-level paths in repository:");
        const availablePaths = sh(`git ls-tree --name-only HEAD`, { cwd: srcDir });
        console.log(availablePaths);
        throw new Error(
          `Path '${p}' not found in HEAD of ${cfg.srcRef}. Check path spelling and case (see available paths above).`
        );
      }

      sh(`git archive --format=tar HEAD "${p}" | tar -x -C "${extractedDir}"`, {
        cwd: srcDir,
        stdio: "inherit",
      });
    }

    // Re-init repo with only extracted content
    sh(`rm -rf "${srcDir}"`, { cwd: workdir });
    sh(`mv "${extractedDir}" "${srcDir}"`, { cwd: workdir });
    sh(`git init`, { cwd: srcDir, stdio: "inherit" });
    sh(`git add .`, { cwd: srcDir, stdio: "inherit" });
    try {
      sh(`git commit -m "Import selected paths (snapshot without history)"`, {
        cwd: srcDir,
        stdio: "inherit",
        allowFail: false,
      });
    } catch (e) {
      // No changes case (shouldn't happen if paths existed)
      console.warn("No changes to commit:", e.message);
    }
  }

  // Optional relocation
  if (cfg.destSubdir && cfg.destSubdir.trim() !== "") {
    console.log(`Relocating imported content into subdir: ${cfg.destSubdir}`);
    const dest = cfg.destSubdir.trim();

    // Create subdir and move all tracked files except .git dir
    sh(`mkdir -p "${dest}"`, { cwd: srcDir, stdio: "inherit" });

    // Move top-level items except the destination itself and .git
    const moveScript = `bash -c '
      shopt -s dotglob nullglob
      for f in *; do
        [ "$f" = ".git" ] && continue
        [ "$f" = "${dest}" ] && continue
        git mv -k "$f" "${dest}/" || true
      done
    '`;
    sh(moveScript, { cwd: srcDir, stdio: "inherit" });

    // Commit relocation (if any changes)
    sh(`git commit -m "Relocate imported content into '${dest}'" || true`, {
      cwd: srcDir,
      stdio: "inherit",
      allowFail: true,
    });
  }

  // Create branch and push to target
  const branch = `import/${path.basename(cfg.srcRepo)}-${nowBranchSuffix()}`;
  sh(`git checkout -b "${branch}"`, { cwd: srcDir, stdio: "inherit" });

  console.log(`Preparing to push to target repo: ${cfg.targetRepo}`);
  sh(
    `git remote add target "https://${GH_PAT}@github.com/${cfg.targetRepo}.git"`,
    { cwd: srcDir, stdio: "inherit" }
  );

  // Verify access before push
  try {
    sh(`git ls-remote target`, { cwd: srcDir, stdio: "inherit" });
  } catch (e) {
    throw new Error(
      `Cannot access target repo '${cfg.targetRepo}'. Check GH_PAT permissions or repo visibility.\n${e.message}`
    );
  }

  sh(`git push target "${branch}"`, { cwd: srcDir, stdio: "inherit" });

  console.log("✅ Done.");
  console.log(`Pushed branch: ${branch}`);
  console.log(
    `Open a PR in https://github.com/${cfg.targetRepo} against your base branch (e.g., main).`
  );
})().catch((err) => {
  console.error(`❌ Error: ${err.message}`);
  process.exit(1);
});
