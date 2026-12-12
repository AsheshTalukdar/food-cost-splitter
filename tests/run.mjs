// Runs every test file in this folder, one Node process each. Usage: node tests/run.mjs
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
let bad = 0;
for (const f of fs.readdirSync(here).filter((f) => f.endsWith(".test.mjs")).sort()) {
  const r = spawnSync(process.execPath, [path.join(here, f)], { stdio: "inherit" });
  if (r.status !== 0) { bad++; console.log("  -> " + f + " failed\n"); }
}
fs.rmSync(path.join(here, ".tmp"), { recursive: true, force: true });
console.log(bad ? bad + " test file(s) failed" : "All tests passed");
process.exitCode = bad ? 1 : 0;
