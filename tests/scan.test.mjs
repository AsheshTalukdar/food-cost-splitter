// Receipt reading: model fallback order, timeouts, and the split of the 16 Nov order.
import { freshServer, memory, caller, check, failed } from "./harness.mjs";

process.env.SESSION_SECRET = "0123456789abcdef0123";
process.env.ADMIN_PIN = "setup-1";
process.env.GEMINI_API_KEY = "test-key";
process.env.GEMINI_MODEL = "gemini-flash-lite-latest";
process.env.SCAN_TIMEOUT_MS = "3000";
const mem = memory();
for (const k of Object.keys(mem)) delete mem[k];

// Stand-in for Gemini: the first model hangs, the second is over its limit, the rest answer.
const calls = [];
globalThis.fetch = (u, o) => {
  const model = decodeURIComponent(String(u).split("/models/")[1].split(":")[0]);
  calls.push(model);
  if (model === "gemini-flash-lite-latest") return new Promise((_, rej) => o.signal.addEventListener("abort", () => rej(new Error("aborted"))));
  if (model === "gemini-3.5-flash-lite") return Promise.resolve(new Response("{}", { status: 429 }));
  return Promise.resolve(new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: '{"place":"Jhal Khelei Laal","items":[{"name":"Dim Vaja Khichuri","qty":2,"price":340}],"total":664,"paid":664}' }] } }] })));
};

const api = (await import(freshServer("scan"))).default;
const call = caller(api);

console.log("Receipt reading");
const site = await call("POST", "site/signin", { adminPin: "setup-1" });
const link = (await call("POST", "site/create-link", null, site.d.token)).d.links[0];
const t = await call("POST", "teams", { code: link, team: "Lunch", name: "Ashesh" }, site.d.token);
const T = t.d.token, tid = t.d.teamId;
const img = { mime: "image/jpeg", data: "aGVsbG8=" };

const a0 = await call("POST", "scan", { ...img, try: 0 }, T);
check("slow first model times out and asks for the next one", a0.s === 504 && a0.d.retry === true && a0.d.more === true, a0.d);
const a1 = await call("POST", "scan", { ...img, try: 1 }, T);
check("model over its limit asks for the next one", a1.s === 429 && a1.d.more === true, a1.d);
const a2 = await call("POST", "scan", { ...img, try: 2 }, T);
check("third model reads the receipt", a2.s === 200 && a2.d.items.length === 1 && a2.d.items[0].qty === 2 && a2.d.model === "gemini-3.1-flash-lite", a2.d);
check("models are tried in the configured order", calls.join(",") === "gemini-flash-lite-latest,gemini-3.5-flash-lite,gemini-3.1-flash-lite", calls);
const counts = JSON.parse(mem["scan-counts"]);
check("fallback retries do not count against the daily limit", Object.values(counts.by)[0] === 1, counts);

const order = {
  date: "2026-11-16", place: "Jhal Khelei Laal",
  items: [{ name: "Jhura Tandoori", price: 800, people: ["Ashesh", "Shamms"] }, { name: "Premium Beef Tehari", price: 400, people: ["Nawaz"] }, { name: "Jhal Murgi Chaap", price: 350, people: ["Shafin"] }, { name: "Vuna Murgi Khichuri", price: 220, people: ["Ahsan"] }],
  payments: [{ name: "Ashesh", amount: 546 }, { name: "Shamms", amount: 1000 }], refundAmount: 340, refundTo: "Ashesh",
};
for (const n of ["Shamms", "Nawaz", "Shafin", "Ahsan"]) await call("POST", "t/" + tid + "/people", { name: n }, T);
const saved = await call("POST", "t/" + tid + "/orders", { order }, T);
const o = saved.d.orders[0];
const owed = Object.fromEntries(o.transfers.map((x) => [x.from, x.amount]));
check("16 Nov order: final bill is Tk 1,206", o.final === 1206, o.final);
check("16 Nov order: everyone pays Shamms the expected amounts", owed.Nawaz === 272 && owed.Shafin === 238 && owed.Ahsan === 150 && owed.Ashesh === 67 && o.transfers.every((x) => x.to === "Shamms"), owed);

process.exitCode = failed() ? 1 : 0;
