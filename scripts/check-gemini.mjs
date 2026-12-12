// Checks that the Gemini key works with every model we plan to use.
// Put GEMINI_API_KEY in .env and receipt photos in receipts/, then run: node scripts/check-gemini.mjs
// Uses one request per model. All photos (five at most) are sent together, as parts of one order.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const MODELS = ["gemini-4-hydrogen", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.5-flash-lite"];
const MIME = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
const PROMPT =
  "The images are receipts or screenshots of one food order. They may overlap, so list each order line once. " +
  'Reply with only one JSON object: {"place": string, "items": [{"name": string, "qty": number, "price": number}], "total": number}. ' +
  '"price" is the full price printed on that line. Delivery fees, discounts and VAT are not items.';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
try { process.loadEnvFile(path.join(root, ".env")); } catch { /* the check below explains what to do */ }
const key = (process.env.GEMINI_API_KEY || "").trim();
if (!key) {
  console.log("No key found. Open .env, paste your key after GEMINI_API_KEY= and save the file.");
  process.exit(1);
}

const dir = path.join(root, "receipts");
const photos = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => MIME[path.extname(f).toLowerCase()]).sort().slice(0, 5);
const parts = photos.map((f) => ({ inline_data: { mime_type: MIME[path.extname(f).toLowerCase()], data: fs.readFileSync(path.join(dir, f)).toString("base64") } }));
parts.push({ text: photos.length ? PROMPT : 'Reply with only this JSON: {"ok": true}' });
console.log(photos.length ? "Reading " + photos.length + " photo(s): " + photos.join(", ") : "No photos in receipts/, so this only checks that each model answers.");

let failures = 0;
for (const model of MODELS) {
  const t0 = Date.now();
  const secs = () => ((Date.now() - t0) / 1000).toFixed(1) + "s";
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({ contents: [{ parts }], generationConfig: { responseMimeType: "application/json" } }),
      signal: AbortSignal.timeout(90000),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error("error " + res.status + ": " + String(out.error?.message || "no details").slice(0, 300));
    const text = (out.candidates?.[0]?.content?.parts || []).filter((p) => !p.thought).map((p) => p.text || "").join("");
    const d = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
    if (photos.length && !(Array.isArray(d.items) && d.items.length)) throw new Error("answered, but found no items in the photos");
    console.log("\nok    " + model + "  " + secs());
    if (photos.length) {
      console.log("      " + (d.place || "(no restaurant name)") + ", total " + d.total);
      for (const it of d.items) console.log("      " + it.qty + " x " + it.name + "  " + it.price);
    }
  } catch (e) {
    failures++;
    console.log("\nFAIL  " + model + "  " + secs() + "  " + e.message);
  }
}
console.log("\n" + (MODELS.length - failures) + " of " + MODELS.length + " models worked.");
process.exitCode = failures ? 1 : 0;
