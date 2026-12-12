// Photo reading on the Firebase page: model order, fallback and splitting quantities.
import { check, failed } from "./harness.mjs";
import { readPhotos } from "../web/scan.js";

console.warn = () => {};
console.log("Photo reading (Firebase page)");
const calls = [];
const good = JSON.stringify({ place: "X", date: "2026-11-16", items: [{ name: "Naan", qty: 3, price: 100 }, { name: "Free", price: 0 }], total: 100, paid: 150 });
const r = await readPhotos([{}, {}], async (m, p, photos) => { calls.push([m, photos.length]); if (calls.length === 1) throw new Error("busy"); if (calls.length === 2) return "not json"; return "```json\n" + good + "\n```"; });
check("Hydrogen first, then 3.6, then 3.8", calls.map((c) => c[0]).join() === "gemini-4-hydrogen,gemini-3.6-flash,gemini-3.8-flash", calls);
check("all photos go in one request", calls.every((c) => c[1] === 2));
check("3x Tk 100 becomes 34, 33 and 33", r.items.map((i) => i.price).join() === "34,33,33", r.items);
check("paid above the total is a refund", r.paid === 150 && r.refund === 50);
check("when every model fails, the message says what to do", await readPhotos([{}], async () => { throw new Error("429"); }).catch((e) => /type the items in/.test(e.message)));
process.exitCode = failed() ? 1 : 0;
