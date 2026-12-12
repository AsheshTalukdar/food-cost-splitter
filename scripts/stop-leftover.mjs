// On Windows the local Firestore test server can outlive the command that started it and block the next start.
// This asks it to stop. It does nothing when there is none.
const url = "http://127.0.0.1:8085/";
try {
  if ((await (await fetch(url, { signal: AbortSignal.timeout(1500) })).text()).trim() === "Ok") {
    await fetch(url + "shutdown", { method: "POST" });
    await new Promise((r) => setTimeout(r, 1500));
  }
} catch { /* nothing running */ }
