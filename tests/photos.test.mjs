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
const reply = (n, unreadable) => JSON.stringify({ items: Array.from({ length: n }, () => ({ name: "A", qty: 1, price: 10 })), total: 10 * n, unreadable });
const four = [{}, {}, {}, {}];
const story = async (...answers) => { const asked = []; const out = await readPhotos(four, async (m) => { asked.push(m); const a = answers[asked.length - 1]; if (a instanceof Error) throw a; return a; }); return { asked: asked.length, ...out }; };
const s1 = await story(new Error("stopped halfway"), reply(8, []));
check("a model that stops halfway is replaced, and the next one gets all 4 photos", s1.asked === 2 && s1.items.length === 8 && s1.scan.photos === 4 && s1.scan.model === "gemini-3.6-flash" && s1.scan.failed.join() === "gemini-4-hydrogen", s1.scan);
const s2 = await story('{"items": [{"name": "A", "pri', reply(8, []));
check("an answer cut off in the middle is never used", s2.asked === 2 && s2.items.length === 8, s2);
const s3 = await story(reply(6, [3]), reply(8, []));
check("an unreadable photo gets one more model, and the fuller answer wins", s3.asked === 2 && s3.items.length === 8 && !s3.missed.length, s3);
const s4 = await story(reply(6, [3]), reply(5, [3, 4]));
check("if the second model does worse, the first answer is kept with a warning", s4.asked === 2 && s4.items.length === 6 && s4.missed.join() === "3" && s4.scan.model === "gemini-4-hydrogen" && s4.scan.failed.join() === "gemini-3.6-flash", s4);
const s5 = await story(reply(6, [3]), new Error("x"), new Error("x"), new Error("x"));
check("if every other model fails, the first answer is still used", s5.asked === 4 && s5.items.length === 6 && s5.missed.join() === "3", s5);
process.exitCode = failed() ? 1 : 0;
