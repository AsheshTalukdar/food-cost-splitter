// Test harness: loads the real server function with an in-memory stand-in for Netlify Blobs.
// No network, no Netlify account and no npm install needed. Run with: node tests/run.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const tmp = path.join(here, ".tmp");

export function freshServer(tag) {
  const dir = path.join(tmp, tag);
  const pkg = path.join(dir, "node_modules", "@netlify", "blobs");
  fs.mkdirSync(pkg, { recursive: true });
  fs.writeFileSync(path.join(pkg, "package.json"), JSON.stringify({ name: "@netlify/blobs", type: "module", main: "index.js", exports: "./index.js" }));
  fs.writeFileSync(path.join(pkg, "index.js"),
    "const mem = (globalThis.__mem = globalThis.__mem || {});\n" +
    "export const getStore = () => ({ get: async (k) => (k in mem ? JSON.parse(mem[k]) : null), setJSON: async (k, v) => { mem[k] = JSON.stringify(v); } });\n");
  fs.copyFileSync(path.join(root, "netlify", "functions", "api.mjs"), path.join(dir, "api.mjs"));
  return pathToFileURL(path.join(dir, "api.mjs")).href;
}

export const memory = () => (globalThis.__mem = globalThis.__mem || {});
export const appSource = () => fs.readFileSync(path.join(root, "public", "app.js"), "utf8");

export function caller(api) {
  return async (method, p, body, token) => {
    const r = await api(new Request("https://site.test/api/" + p, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    }));
    return { s: r.status, d: await r.json() };
  };
}

let failures = 0;
export function check(label, ok, extra) {
  if (ok) console.log("  ok   " + label);
  else { failures++; console.log("  FAIL " + label + (extra !== undefined ? "  -> " + JSON.stringify(extra).slice(0, 200) : "")); }
}
export const failed = () => failures;
