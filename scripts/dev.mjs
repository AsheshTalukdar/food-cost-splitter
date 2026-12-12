// Runs the new page on this computer with pretend people and a throwaway database. Start it with: npm run dev
// Photo reading here uses the key in .env. Nothing touches the real Firebase project.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), web = path.join(root, "web");
const PORT = 5050, PROJECT = "demo-denapaona";
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json" };
try { process.loadEnvFile(path.join(root, ".env")); } catch { /* photo reading will explain */ }

const owner = { authorization: "Bearer owner", "content-type": "application/json" };
const person = (name) => { const id = "test-" + name.toLowerCase(), email = name.toLowerCase() + "@example.com";
  return { localId: id, email, emailVerified: true, displayName: name, providerUserInfo: [{ providerId: "google.com", rawId: id, email, displayName: name }] }; };
const seeded = await fetch(`http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:batchCreate`,
  { method: "POST", headers: owner, body: JSON.stringify({ users: ["Ashesh", "Shamms", "Nawaz", "Shafin"].map(person) }) });
const admin = await fetch(`http://127.0.0.1:8085/v1/projects/${PROJECT}/databases/(default)/documents/siteAdmins/test-ashesh`,
  { method: "PATCH", headers: owner, body: JSON.stringify({ fields: { name: { stringValue: "Ashesh" } } }) });
if (!seeded.ok || !admin.ok) { console.error("Could not set up the test people.", await seeded.text(), await admin.text()); process.exit(1); }

async function ask(req) {
  let raw = "";
  for await (const c of req) raw += c;
  const { model, prompt, photos, timeout } = JSON.parse(raw), key = (process.env.GEMINI_API_KEY || "").trim();
  if (!key) throw new Error("No Gemini key in .env");
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST", headers: { "content-type": "application/json", "x-goog-api-key": key }, signal: AbortSignal.timeout(Math.min(Number(timeout) || 45000, 60000)),
    body: JSON.stringify({ contents: [{ parts: [...photos.map((p) => ({ inline_data: { mime_type: p.mime, data: p.data } })), { text: prompt }] }], generationConfig: { responseMimeType: "application/json" } }),
  });
  const out = await res.json();
  if (!res.ok) throw new Error(out.error?.message || "error " + res.status);
  return (out.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
}

http.createServer(async (req, res) => {
  const send = (status, type, body) => { res.writeHead(status, { "content-type": type, "cache-control": "no-store" }); res.end(body); };
  // Only this page may use the key, not other sites open in the browser.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return send(403, "text/plain", "Not allowed");
  if (req.url === "/dev/ask" && req.method === "POST") {
    if (req.headers.origin !== "http://" + req.headers.host) return send(403, "application/json", '{"error":"Not allowed"}');
    try { return send(200, "application/json", JSON.stringify({ text: await ask(req) })); }
    catch (e) { return send(502, "application/json", JSON.stringify({ error: e.message })); }
  }
  let name;
  try { name = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch { return send(400, "text/plain", "Bad address"); }
  const file = path.join(web, name === "/" ? "index.html" : name);
  if (!file.startsWith(web + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(404, "text/plain", "Not found");
  send(200, TYPES[path.extname(file)] || "application/octet-stream", fs.readFileSync(file));
}).listen(PORT, "127.0.0.1", () => console.log(`\nDenaPaona is running at http://localhost:${PORT}\nAshesh is the site admin. Press Ctrl+C to stop.\n`));
