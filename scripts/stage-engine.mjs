#!/usr/bin/env node
/**
 * Stage a stripped production copy of engine/ and its venv into
 * apps/src-tauri/resources/engine/ prior to `tauri build`.
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, "..");
const engineSrc = path.join(repoRoot, "engine");
const stageDir = path.join(repoRoot, "apps", "src-tauri", "resources", "engine");

const SKIP_DIRS = new Set(["__pycache__", ".pytest_cache", ".ruff_cache", ".venv", "tests"]);

function copyFiltered(src, dest) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    const base = path.basename(src);
    if (SKIP_DIRS.has(base)) return;
    fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyFiltered(path.join(src, entry), path.join(dest, entry));
    }
    return;
  }
  if (src.endsWith(".pyc") || src.endsWith(".pyo")) return;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest);
}

fs.rmSync(stageDir, { recursive: true, force: true });
fs.mkdirSync(stageDir, { recursive: true });

for (const item of ["app", "alembic", "alembic.ini", "pyproject.toml"]) {
  copyFiltered(path.join(engineSrc, item), path.join(stageDir, item));
}

const venvDir = path.join(stageDir, ".venv");
console.log(`Staging production Python venv at ${venvDir}...`);
execFileSync("uv", ["venv", venvDir, "--python", "3.13"], { stdio: "inherit" });

const pythonBin =
  process.platform === "win32"
    ? path.join(venvDir, "Scripts", "python.exe")
    : path.join(venvDir, "bin", "python3");

execFileSync("uv", ["pip", "install", "--python", pythonBin, stageDir], { stdio: "inherit" });
console.log("Engine bundle staged successfully.");
