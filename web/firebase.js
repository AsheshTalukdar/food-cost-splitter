// Connects to Firebase. On this computer (localhost) it uses the local test servers, never the real project.
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signInWithCredential, onAuthStateChanged, signOut, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/13.5.0/firebase-auth.js";
import * as fs from "https://www.gstatic.com/firebasejs/13.5.0/firebase-firestore.js";
import { firebaseConfig, recaptchaSiteKey } from "./firebase-config.js";

export const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
export { fs };

const app = initializeApp(LOCAL ? { ...firebaseConfig, projectId: "demo-denapaona" } : firebaseConfig);
const auth = getAuth(app);
// On the live site a copy is kept in the browser, so reopening the page is quick and uses fewer of the free daily reads.
export const db = fs.initializeFirestore(app, LOCAL ? {} : { localCache: fs.persistentLocalCache({ tabManager: fs.persistentMultipleTabManager() }) });
if (LOCAL) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  fs.connectFirestoreEmulator(db, "127.0.0.1", 8085);
}

export const onUser = (cb) => onAuthStateChanged(auth, cb);
export const leave = () => signOut(auth);
export function googleSignIn() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  return signInWithPopup(auth, provider);
}
// Pretend Google accounts. Only the local test server accepts these unsigned tokens.
export const testSignIn = (name) => signInWithCredential(auth, GoogleAuthProvider.credential(
  JSON.stringify({ sub: "test-" + name.toLowerCase(), email: name.toLowerCase() + "@example.com", email_verified: true, name })));

/* ---------- Gemini ---------- */
export const photosReady = LOCAL || !!recaptchaSiteKey;
let ai;
async function liveAi() {
  if (!ai) {
    const [{ initializeAppCheck, ReCaptchaEnterpriseProvider }, sdk] = await Promise.all([
      import("https://www.gstatic.com/firebasejs/13.5.0/firebase-app-check.js"), import("https://www.gstatic.com/firebasejs/13.5.0/firebase-ai.js")]);
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(recaptchaSiteKey), isTokenAutoRefreshEnabled: true });
    ai = { sdk, instance: sdk.getAI(app, { backend: new sdk.GoogleAIBackend() }) };
  }
  return ai;
}
// Asks one model about the photos and returns its text answer.
export async function askGemini(model, prompt, photos, timeout) {
  if (LOCAL) {
    const res = await fetch("/dev/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ model, prompt, photos, timeout }) });
    const d = await res.json();
    if (!res.ok) throw new Error(d.error);
    return d.text;
  }
  const { sdk, instance } = await liveAi();
  const m = sdk.getGenerativeModel(instance, { model, generationConfig: { responseMimeType: "application/json" } }, { timeout });
  const out = await m.generateContent([...photos.map((p) => ({ inlineData: { mimeType: p.mime, data: p.data } })), prompt]);
  return out.response.text();
}
