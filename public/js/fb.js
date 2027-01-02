// Firebase layer for Vitwar — shared by the site, the admin panel and the owner panel.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, getDocsFromServer, addDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, limit, serverTimestamp, runTransaction, writeBatch,
  arrayUnion, Timestamp, increment, deleteField
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword,
  signOut, createUserWithEmailAndPassword, linkWithCredential, EmailAuthProvider,
  sendPasswordResetEmail, GoogleAuthProvider, signInWithPopup, signInWithRedirect,
  getRedirectResult, setPersistence, browserLocalPersistence, updateEmail, signInWithCredential,
  sendEmailVerification
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const cfg = {
  apiKey: "AIzaSyBSNmsuYYpWppLfFMrKkpC_wPytZl0-DHA",
  authDomain: "vitwar-egypt.firebaseapp.com",
  projectId: "vitwar-egypt",
  storageBucket: "vitwar-egypt.firebasestorage.app",
  messagingSenderId: "483688257148",
  appId: "1:483688257148:web:693fa2e92adcde91ab9bf9"
};

/* Three different people can be signed in on one phone: the owner, a branch
   account, and the customer. Firebase keeps an auth session per app name, so
   each surface gets its own app and its own session - signing into the owner
   panel no longer replaces the customer's, and the branch panel no longer
   inherits the owner's. */
const ROLE = (() => {
  const p = location.pathname;
  if (p.startsWith("/owner") || p.startsWith("/apk/owner")) return "owner";
  if (p.startsWith("/admin") || p.startsWith("/apk/admin") || p.startsWith("/mohand")) return "admin";
  return "site";
})();
export const ROLE_NAME = ROLE;
export const app = ROLE === "site" ? initializeApp(cfg) : initializeApp(cfg, "vitwar-" + ROLE);
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
export const auth = getAuth(app);
/* the session is meant to outlive the tab: keep it in this browser until the
   person signs out themselves */
setPersistence(auth, browserLocalPersistence).catch(() => {});
export { Timestamp, serverTimestamp };

export const STATUS = {
  /* The traffic-light set (green accepted, blue on the way) was C Rancho's, and
     on a pink site it read as a foreign control. These are the brand's own
     steps: the pink family carries the live states, ink carries movement, and
     the muted grey carries finished. Red stays red on a refusal, because a
     refusal has to read as one. */
  new:       { ar: "طلب جديد",        en: "New",        icon: "🆕", color: "#7A183C" },
  accepted:  { ar: "تم القبول",        en: "Accepted",   icon: "✅", color: "#98204D" },
  preparing: { ar: "بيتجهّز",          en: "Preparing",  icon: "👨‍🍳", color: "#C2446F" },
  ready:     { ar: "جاهز",             en: "Ready",      icon: "🛍️", color: "#7A183C" },
  on_way:    { ar: "في الطريق إليك",   en: "On the way", icon: "🛵", color: "#171114" },
  done:      { ar: "تم التسليم",       en: "Delivered",  icon: "🎉", color: "#7B6C72" },
  rejected:  { ar: "مرفوض",            en: "Rejected",   icon: "✕",  color: "#A81E2B" },
  deleted:   { ar: "متلغي",             en: "Removed",    icon: "🗑", color: "#A79AA0" }
};
export const FLOW = ["new", "accepted", "preparing", "ready", "on_way", "done"];

/* ---------- auth ---------- */
let authPromise = null;
/* Wait for Firebase to say who is signed in before doing anything. A visitor
   who signed in yesterday is restored from storage a moment after load; signing
   in anonymously before that moment replaces their session with a fresh guest
   one, which is why a returning customer looked signed out every time. */
export function ensureAuth() {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  if (authPromise) return authPromise;
  authPromise = new Promise((resolve, reject) => {
    let done = false;
    const stop = onAuthStateChanged(auth, (u) => {
      if (done) return;
      if (u) { done = true; stop(); resolve(u); return; }
      done = true; stop();
      signInAnonymously(auth).then((r) => resolve(r.user)).catch(reject);
    }, (e) => { if (!done) { done = true; stop(); reject(e); } });
    setTimeout(() => { if (!done) { done = true; stop(); reject(new Error("auth-timeout")); } }, 12000);
  });
  return authPromise;
}
export { onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword };

/* Signing out leaves the page with no identity at all, and an order needs one:
   the rules want a signed-in uid that matches the order's customerUid. So the
   guest session is made again straight away - signing out of an account must
   never leave a customer unable to order as a guest. */
export async function accountSignOut() {
  authPromise = null;
  try { await signOut(auth); } catch (e) { console.warn("signOut", e); }
  authPromise = null;
  try { return await ensureAuth(); } catch (e) { return null; }
}

/* ---------- customer accounts ----------
 * Firebase only knows email + password. A customer who signs up with a mobile
 * number gets a private, non-deliverable address derived from it, so the thing
 * they type is their number and the thing Firebase stores is an email. The
 * number is never shown back as an address anywhere in the UI.
 *
 * An anonymous visitor who then creates an account is upgraded in place with
 * linkWithCredential, which keeps the same uid. That is what lets orders placed
 * as a guest stay attached to the account they later create.
 */
const MOBILE_DOMAIN = "mobile.vitwar.app";

export function digitsOnly(s) {
  return String(s || "").replace(/\D/g, "");
}

export function isMobileId(v) {
  const t = String(v || "").trim();
  return /^[+\d][\d\s-]{6,}$/.test(t) && digitsOnly(t).length >= 9;
}

export function mobileToEmail(mobile) {
  let d = digitsOnly(mobile);
  if (d.startsWith("0020")) d = d.slice(4);
  else if (d.startsWith("20") && d.length > 11) d = d.slice(2);
  if (!d.startsWith("0") && d.length === 10) d = "0" + d;
  return `${d}@${MOBILE_DOMAIN}`;
}

export function emailForId(v) {
  return isMobileId(v) ? mobileToEmail(v) : String(v || "").trim().toLowerCase();
}

export function currentAccount() {
  const u = auth.currentUser;
  if (!u || u.isAnonymous) return null;
  return u;
}

export function watchAccount(cb) {
  return onAuthStateChanged(auth, (u) => cb(u && !u.isAnonymous ? u : null));
}

async function ensureAnon() {
  if (auth.currentUser) return auth.currentUser;
  return ensureAuth();
}

export async function accountSignUp({ phone, email, password }) {
  const addr = String(email || "").trim().toLowerCase();
  const user = await ensureAnon();
  if (user && user.isAnonymous) {
    // upgrade in place: uid stays, guest orders stay attached
    const cred = EmailAuthProvider.credential(addr, password);
    const res = await linkWithCredential(user, cred);
    return res.user;
  }
  const res = await createUserWithEmailAndPassword(auth, addr, password);
  return res.user;
}

/* Google on the customer side only. The panels take an address and a password
   and nothing else, so this lives here rather than in a shared auth helper.
   In an in-app browser the popup is blocked, so it falls back to a redirect. */
export async function accountSignInWithGoogle() {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const res = await signInWithPopup(auth, provider);
    return res.user;
  } catch (e) {
    const code = (e && e.code) || "";
    if (code === "auth/popup-blocked" || code === "auth/popup-closed-by-user" ||
        code === "auth/operation-not-supported-in-this-environment" ||
        code === "auth/cancelled-popup-request") {
      await signInWithRedirect(auth, provider);
      return null; // the page comes back through getRedirectResult
    }
    throw e;
  }
}
/* The native app signs in with Google itself (a WebView cannot run Google's
   web sign-in), then hands the page the ID token. The page finishes the sign-in
   with the same credential the popup path would have produced. */
export async function signInWithGoogleIdToken(idToken) {
  const cred = GoogleAuthProvider.credential(String(idToken || ""));
  const res = await signInWithCredential(auth, cred);
  return res.user;
}

export async function googleRedirectResult() {
  try {
    const r = await getRedirectResult(auth);
    return r && r.user ? r.user : null;
  } catch (e) { return null; }
}

/* The account is mobile + email + password, all three. Firebase keeps one
   address per password account, so the address is the email; the number is
   resolved to it by the server route, which only answers when the password is
   right. That is what lets the number keep working after the address changes. */
export async function accountSignIn({ phone, email, password }) {
  const typed = String(email || "").trim().toLowerCase();
  const r = await fetch("/api/signin", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone, email: typed, password }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) {
    const e = new Error(j.error || "signin-failed");
    e.code = j.error === "bad-password" ? "auth/wrong-password"
      : j.error === "throttled" ? "auth/too-many-requests"
      : j.error === "email-mismatch" ? "acct/email-mismatch"
      : j.error === "no-account" ? "auth/user-not-found"
      : "auth/invalid-credential";
    throw e;
  }
  const address = String(j.email || "");
  const res = await signInWithEmailAndPassword(auth, address, password);
  const user = res.user;
  return user;
}

/* Email and password alone. The account's address is the email itself, so no
   lookup is needed: this is the path a customer takes when they type no mobile
   at all, and the one the sheet's own copy promises works. */
export async function accountSignInEmail({ email, password }) {
  const addr = String(email || "").trim().toLowerCase();
  const res = await signInWithEmailAndPassword(auth, addr, password);
  return res.user;
}

/* Ask Firebase for the confirmation mail. Ordering never waits on it: the mail
   only proves the address is theirs, and an unconfirmed customer checks out
   like anybody else. */
export async function sendVerifyEmail() {
  const u = currentAccount();
  if (!u) return false;
  try { await sendEmailVerification(u); return true; } catch (e) { console.warn("verify", e); return false; }
}

/* The account's orders as the server sees them, which is the only way to see
   an order placed as a guest under the same mobile number: the rules do not let
   the page read an order that was written under another uid. */
export async function myOrders() {
  const u = auth.currentUser;
  if (!u) return [];
  const t = await u.getIdToken().catch(() => null);
  if (!t) return [];
  const r = await fetch("/api/myorders", { method: "POST", headers: { authorization: "Bearer " + t } });
  if (!r.ok) return [];
  const j = await r.json().catch(() => ({}));
  return Array.isArray(j.orders) ? j.orders : [];
}

export async function accountReset(id) {
  const email = emailForId(id);
  if (isMobileId(id)) {
    const e = new Error("mobile-no-reset");
    e.code = "mobile-no-reset";
    throw e;
  }
  await sendPasswordResetEmail(auth, email);
}

/* Which state this account's email is in, asked before anyone is signed in.
   The route answers a state and nothing else: ok, no-email, email-mismatch,
   unknown-number. */
export async function accountCheck({ phone, email }) {
  const r = await fetch("/api/account-check", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ phone, email: String(email || "").trim().toLowerCase() }),
  });
  const j = await r.json().catch(() => ({}));
  return j && j.state ? j : { state: "" };
}

/* What address the account carries, and whether the customer proved they can
   receive mail there. A derived address counts as none: it is not an inbox. */
export function accountEmail() {
  const u = currentAccount();
  if (!u) return { kind: "none" };
  const em = String(u.email || "");
  if (!em || /@mobile\.vitwar\.app$/i.test(em)) return { kind: "none" };
  return { kind: u.emailVerified ? "confirmed" : "unconfirmed", email: em };
}

/* Firebase keeps the record the server reads, so the page refreshes it before
   saying anything about the address: a confirmation opened on another device
   must show up here without a sign-out. */
export async function refreshAccount() {
  const u = auth.currentUser;
  if (!u) return null;
  await u.reload().catch(() => {});
  return u;
}



/* ---------- profile ---------- */
/* ---------- the customer book ----------
 * One document per person, keyed by their uid, so the rules let a customer write
 * only their own record and staff read all of them. Every place a name or a phone
 * is typed writes here: a guest order, an account sign-up, a profile edit.
 * A failed write here must never fail the order or the sign-up.
 */
export async function recordCustomer({ name, phone, email, branchId, branchName, spent } = {}) {
  try {
    const user = await ensureAuth();
    const ref = doc(db, "vitwar_customers", user.uid);
    const snap = await getDoc(ref);
    const patch = { updatedAt: serverTimestamp() };
    const nm = String(name || "").trim();
    const ph = String(phone || "").replace(/[^\d+]/g, "");
    const em = String(email || "").trim().toLowerCase();
    patch.account = !user.isAnonymous; // an anonymous guest is still a customer, just not a signed-up one
    if (nm) patch.name = nm;
    if (ph) patch.phone = ph;
    if (em) patch.email = em;
    if (branchId) { patch.lastBranch = branchId; patch.lastBranchName = branchName || ""; }
    if (typeof spent === "number" && isFinite(spent)) {
      patch.orderCount = increment(1);
      patch.spent = increment(Math.round(spent));
      patch.lastOrderAt = serverTimestamp();
    }
    if (!snap.exists()) patch.firstSeen = serverTimestamp();
    await setDoc(ref, patch, { merge: true });
  } catch (e) {
    console.warn("recordCustomer", e);
  }
}

export async function listCustomers() {
  const snap = await getDocs(collection(db, "vitwar_customers"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

export async function getProfile(uid) {
  try {
    const snap = await getDoc(doc(db, "vitwar_customers", uid));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  } catch (e) {
    console.warn("getProfile", e);
    return null;
  }
}

export async function saveProfile(uid, data) {
  await setDoc(doc(db, "vitwar_customers", uid), { ...data, updatedAt: serverTimestamp() }, { merge: true });
}

export async function addOrderToHistory(uid, entry) {
  try {
    await setDoc(doc(db, "vitwar_customers", uid), {
      history: arrayUnion(entry),
      updatedAt: serverTimestamp()
    }, { merge: true });
  } catch (e) {
    console.warn("history", e);
  }
}

export async function getOrder(id) {
  try {
    const snap = await getDoc(doc(db, "vitwar_orders", id));
    return snap.exists() ? { id: snap.id, ...snap.data() } : null;
  } catch (e) {
    console.warn("getOrder", e);
    return null;
  }
}

/* ---------- menu / settings ---------- */
const MENU_KEY = "vitwar_menu_v1";
const SET_KEY = "vitwar_settings_v1";

/* Every item carries 1-3 variants: { key, ar, en, price, pieces? }. Older
   documents only had sizes, so anything read from the database is normalised
   here once and every caller downstream sees the same shape. */
export function normaliseItem(it) {
  const vs = Array.isArray(it.variants) && it.variants.length
    ? it.variants
    : (it.sizes || []).map((s) => {
        const label = String(s.label || s.k || "");
        const m = label.match(/[\s·]+(\d+)\s*قطع(?:ة)?/);
        return { key: s.k || "", ar: m ? label.replace(/[\s·]+\d+\s*قطع(?:ة)?/, "").trim() : label, en: s.labelEn || "", price: Number(s.price) || 0, pieces: s.pieces || (m ? Number(m[1]) : null) };
      });
  /* The size row reads exactly as the shop writes it: صغير 8 قطع / وسط 16 قطعة
     / كبير 24 قطعة, and Small 8 pieces / Medium 16 pieces / Large 24 pieces.
     Arabic takes قطع for 3-10 and قطعة from 11 up. */
  const sizes = vs.map((v) => ({
    k: v.key || "",
    label: v.pieces ? `${v.ar} ${v.pieces} ${v.pieces >= 3 && v.pieces <= 10 ? "قطع" : "قطعة"}` : (v.ar || v.key || ""),
    labelEn: v.pieces ? `${v.en || v.ar} ${v.pieces} pieces` : (v.en || v.ar || v.key || ""),
    price: Number(v.price) || 0,
    pieces: v.pieces || null,
  }));
  return { ...it, variants: vs, sizes };
}

/* ---------- the published menu ----------
 * The menu, its categories and the shop's settings are one document on
 * Cloudflare, rebuilt by /api/publish-menu whenever the panel saves. A customer
 * page load therefore costs no Firestore reads at all, which is the difference
 * between a busy evening and a shop that stops taking orders when the daily read
 * quota runs out.
 *
 * It is asked for once per page and shared by loadMenu and loadSettings. Every
 * way it can go wrong - the route missing, the document empty, the network gone,
 * the JSON unreadable - ends in null, and both callers then take the path they
 * have always taken, which ends at the list in menu-data.js. The site can be
 * slower to open on a bad day; it can never open empty.
 */
/* The build version is part of the address, so a new build can never be answered
   with the previous build's cached menu. The route revalidates as well. */
const PUBLISHED_URL = "/api/menu?v=" + encodeURIComponent(window.SITE_VERSION || "1");
let publishedOnce = null;
function published() {
  if (!publishedOnce) {
    publishedOnce = fetch(PUBLISHED_URL, { headers: { accept: "application/json" } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => (j && Array.isArray(j.items) && j.items.length ? j : null))
      .catch(() => null);
  }
  return publishedOnce;
}

/* The id token for whatever session this page has, customer or staff. The API
 * routes take this instead of trusting anything in the request body. */
export async function token() {
  const u = auth.currentUser;
  if (!u || !u.getIdToken) return null;
  try { return await u.getIdToken(); } catch (e) { return null; }
}

/* Tell the phones about an order. Fire and forget: the order is already saved,
 * and a notification that fails must never fail the order or the Telegram alert
 * that is sent next to it. */
export async function notifyOrder(kind, orderId, status) {
  try {
    const t = await token();
    if (!t || !orderId) return null;
    return await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + t },
      body: JSON.stringify({ action: "notify", kind, orderId, status: status || "" }),
    });
  } catch (e) { return null; }
}


/* The phones that are not looking at the page. Each one names a document and
 * nothing else: the server reads the document for the recipients and the words,
 * so a page cannot put its own text on someone's lock screen, and each send is
 * claimed on that document so it happens once. Fire and forget - a save must
 * never fail because a notification could not go out. */
export async function notifyDoc(kind, ids) {
  try {
    const t = await token();
    if (!t) return null;
    return await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + t },
      body: JSON.stringify({ action: "notify", kind, ...(ids || {}) }),
    });
  } catch (e) { return null; }
}

/* Ask the server to rebuild that document. Fire and forget: a save must never
 * wait on a publish, and a publish that fails changes nothing the panel just
 * did - the next save asks again. The server reads the database itself, so this
 * carries no menu data and cannot publish a filtered list. */
export function republish() {
  const u = auth.currentUser;
  if (!u || !u.getIdToken) return Promise.resolve(null);
  return u.getIdToken()
    .then((t) => fetch("/api/publish-menu", { method: "POST", headers: { authorization: "Bearer " + t } }))
    .catch(() => null);
}

export async function loadMenu() {
  /* The published copy first. If it is there it is the menu the panel last
     published, in the order the shop set. */
  const pub = await published();
  if (pub) {
    const items = pub.items.slice().sort((a, b) => (Number(a.order ?? 9999) - Number(b.order ?? 9999)));
    const cats = (pub.cats || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const payload = { items: items.map(normaliseItem), cats, at: Date.now(), pub: pub.stamp || "" };
    localStorage.setItem(MENU_KEY, JSON.stringify(payload));
    return payload;
  }
  try {
    const snap = await getDocs(collection(db, "vitwar_menu"));
    /* The order the shop set is the order on the page. Firestore returns documents
       by id, which is neither the menu order nor anything a customer should see. */
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .sort((a, b) => (Number(a.order ?? 9999) - Number(b.order ?? 9999)));
    const cats = (await getDocs(collection(db, "vitwar_cats"))).docs
      .map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0));
    if (items.length) {
      const payload = { items: items.map(normaliseItem), cats, at: Date.now() };
      localStorage.setItem(MENU_KEY, JSON.stringify(payload));
      return payload;
    }
  } catch (e) { console.warn("menu from firestore failed", e); }
  const cached = localStorage.getItem(MENU_KEY);
  if (!cached) return null;
  const p = JSON.parse(cached);
  return { ...p, items: (p.items || []).map(normaliseItem) };
}
export function cachedMenu() {
  const c = localStorage.getItem(MENU_KEY);
  if (!c) return null;
  const p = JSON.parse(c);
  return { ...p, items: (p.items || []).map(normaliseItem) };
}

export async function loadSettings() {
  /* This function decides what the shop's settings are, and a caller that
     awaits it has no way to carry on without them: a throw here used to take
     the whole settings object with it, so the delivery fee, the hours and the
     payment methods all read as absent and a fee of 15 became a free delivery.
     It therefore never throws - it answers with the best copy it has. */
  try {
    return await loadSettingsInner();
  } catch (e) {
    console.warn("settings load failed", e);
    const c = localStorage.getItem(SET_KEY);
    const cached = c ? (() => { try { return JSON.parse(c); } catch (e2) { return {}; } })() : {};
    return { settings: cached.settings || {}, branches: cached.branches || [] };
  }
}

/* A read that never settles is the same as a failed one to a customer waiting
   on a total, and Firestore's own read can sit there when the device is offline
   or the rules refuse it. Every await in here is raced against this, so the
   settings are answered with the best copy available instead of never. */
function within(promise, ms, fallback) {
  return Promise.race([
    Promise.resolve(promise).catch(() => fallback),
    new Promise((res) => setTimeout(() => res(fallback), ms)),
  ]);
}

async function loadSettingsInner() {
  /* The settings come from the published document when it is there: it is the
     same document the panel writes. The branches stay live, because a branch
     opens and closes during the day and the customer has to see that now. Each
     half is allowed to fail on its own - a Firestore read that fails today takes
     the whole thing down to the cached copy, and this must not be worse. */
  const pub = await within(published(), 4000, null);
  let branches = null;
  try {
    /* branches decide whether the shop can take an order at all, so they are
       asked of the server and not of this client's cache: a stale branch list
       shows a customer a branch that has been hidden or deleted */
    const b = await within(getDocsFromServer(collection(db, "vitwar_branches")).catch(() => getDocs(collection(db, "vitwar_branches"))), 4000, null);
    if (!b) throw new Error("branches-timeout");
    /* A branch the owner has hidden or removed must not reach the site: the
       filter lives here so every surface that reads branches gets the same
       list, and the panel asks for the full list through listBranches(). */
    branches = b.docs.map(d => ({ id: d.id, ...d.data() }))
      .filter(x => !x.deleted && !x.hidden)
      .sort((a, b2) => (Number(a.sort) || 0) - (Number(b2.sort) || 0));
  } catch (e) {
    console.warn("branches from firestore failed", e);
  }
  let settings = pub && pub.settings ? pub.settings : null;
  /* autoAcceptSec decides whether the customer is shown the wait at all, and the
     published snapshot only changes when the panel republishes - a shop that set
     sixty seconds was showing nothing because the snapshot still said zero. This
     one field is read live, the rest stays on the snapshot so the page keeps its
     single read. */
  if (settings) {
    try {
      const live = await within(getDoc(doc(db, "vitwar_settings", "app")), 3000, null);
      if (live && live.exists()) {
        const d = live.data() || {};
        if (d.autoAcceptSec !== undefined && d.autoAcceptSec !== null) {
          settings = { ...settings, autoAcceptSec: d.autoAcceptSec };
        }
      }
    } catch (e) {}
  }
  if (!settings) {
    try {
      const s = await within(getDoc(doc(db, "vitwar_settings", "app")), 4000, null);
      settings = s.exists() ? s.data() : {};
    } catch (e) {
      console.warn("settings from firestore failed", e);
    }
  }
  /* One half failing must never throw the other away. A guest the rules stop
     from listing branches still needs the shop's settings - the delivery fee,
     the hours, the payment methods - and a settings read that fails still needs
     the branch list. Before this, a failed branch read emptied the settings as
     well, and the delivery fee silently read zero on every customer's checkout. */
  const c = localStorage.getItem(SET_KEY);
  const cached = c ? JSON.parse(c) : { settings: {}, branches: [] };
  const out = {
    settings: settings && Object.keys(settings).length ? settings : (cached.settings || {}),
    branches: branches && branches.length ? branches : (cached.branches || [])
  };
  if (Object.keys(out.settings).length || out.branches.length) localStorage.setItem(SET_KEY, JSON.stringify(out));
  return out;
}
/* The owner panel edits branches, so it asks for all of them, including the
   ones the site is not showing. */
export async function listBranches() {
  const snap = await getDocs(collection(db, "vitwar_branches"));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .sort((a, b) => (Number(a.sort) || 0) - (Number(b.sort) || 0));
}
export async function saveBranch(id, data) {
  const body = { ...data, updatedAt: serverTimestamp() };
  if (id) {
    try { await setDoc(doc(db, "vitwar_branches", id), body, { merge: true }); return id; }
    catch (e) {
      /* A branch account may change its own switchboard and nothing else, and
         updatedAt is not on that list - so a branch's own save came back
         permission-denied and the panel showed "مش عارف أغيّر الحالة". The
         owner path above is untouched; a branch retries without the stamp
         rather than losing the change it was asked to make. */
      if (!e || e.code !== "permission-denied") throw e;
      const { updatedAt, ...rest } = body;
      await setDoc(doc(db, "vitwar_branches", id), rest, { merge: true });
      return id;
    }
  }
  const ref = doc(collection(db, "vitwar_branches"));
  await setDoc(ref, { ...body, createdAt: serverTimestamp() });
  return ref.id;
}
export async function deleteBranch(id) { await deleteDoc(doc(db, "vitwar_branches", id)); }

/* Menu categories. They already live in vitwar_cats and the site already reads
   them; what was missing was a way to write them from the panel, which is why
   a new category could only arrive by editing the code. */
export async function saveCat(id, data) {
  const body = { ...data, updatedAt: serverTimestamp() };
  let out;
  if (id) { await setDoc(doc(db, "vitwar_cats", id), body, { merge: true }); out = id; }
  else {
    const ref = doc(collection(db, "vitwar_cats"));
    await setDoc(ref, { ...body, createdAt: serverTimestamp() });
    out = ref.id;
  }
  republish();
  return out;
}
export async function deleteCat(id) {
  await deleteDoc(doc(db, "vitwar_cats", id));
  republish();
}

/* ---------- add-ons (إضافات) ----------
 * These used to live only in menu-data.js, which meant the owner could see them
 * on the site and never change a price. They are documents now, read the same
 * way the menu is read, with the file as the fallback when Firestore cannot be
 * reached - the sheet has to open with its add-ons even offline.
 */
const EXTRAS_KEY = "vitwar_extras_v1";

/* One shape for the add-ons, whether they came from the published copy or
   straight from the database: a deleted add-on never reaches a customer, and
   the order the owner set is the order on the page. */
function shapeExtras(rows) {
  return rows.filter(x => !x.deleted)
    .sort((a, b) => (Number(a.order ?? 9999) - Number(b.order ?? 9999)) || String(a.g || "").localeCompare(String(b.g || "")));
}

export async function loadExtras() {
  try {
    const snap = await getDocs(collection(db, "vitwar_extras"));
    const list = shapeExtras(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    if (list.length) {
      localStorage.setItem(EXTRAS_KEY, JSON.stringify({ list, at: Date.now() }));
      return list;
    }
  } catch (e) { console.warn("extras from firestore failed", e); }
  const c = localStorage.getItem(EXTRAS_KEY);
  if (!c) return null;
  try { return (JSON.parse(c).list || []); } catch (e) { return null; }
}

/* The shop reads the add-ons from the published copy - the same KV file the menu
   comes from - so opening the page costs no database reads for them. Firestore
   stays the fallback, and the panel keeps calling loadExtras() so an edit shows
   there the moment it is saved. */
export async function loadExtrasFast() {
  try {
    const pub = await published();
    if (pub && Array.isArray(pub.extras)) {
      const list = shapeExtras(pub.extras);
      if (list.length) {
        localStorage.setItem(EXTRAS_KEY, JSON.stringify({ list, at: Date.now() }));
        return list;
      }
    }
  } catch (e) { console.warn("extras from published failed", e); }
  return loadExtras();
}

export function cachedExtras() {
  const c = localStorage.getItem(EXTRAS_KEY);
  if (!c) return null;
  try { return (JSON.parse(c).list || []); } catch (e) { return null; }
}

export async function saveExtra(id, data) {
  const body = { ...data, updatedAt: serverTimestamp() };
  if (id) { await setDoc(doc(db, "vitwar_extras", id), body, { merge: true }); republish(); return id; }
  const ref = doc(collection(db, "vitwar_extras"));
  await setDoc(ref, { ...body, createdAt: serverTimestamp() });
  republish();
  return ref.id;
}

export async function deleteExtra(id) { await deleteDoc(doc(db, "vitwar_extras", id)); republish(); }

/* Menu items. Same story: the site reads them from vitwar_menu, but nothing
   could create or remove one from the panel. */
export async function saveItem(id, data) {
  const body = { ...data, updatedAt: serverTimestamp() };
  let out;
  if (id) { await setDoc(doc(db, "vitwar_menu", id), body, { merge: true }); out = id; }
  else {
    const ref = doc(collection(db, "vitwar_menu"));
    await setDoc(ref, { ...body, createdAt: serverTimestamp() });
    out = ref.id;
  }
  republish();
  return out;
}

export async function deleteItem(id) {
  await deleteDoc(doc(db, "vitwar_menu", id));
  republish();
}


export async function listStaff() {
  const snap = await getDocs(collection(db, "vitwar_staff"));
  return snap.docs.map(d => ({ uid: d.id, ...d.data() }));
}
/* A branch's login is an ordinary email/password account, created from the
   owner's browser on a second Firebase app: signing up on the panel's own app
   would sign the owner out of his own session mid-edit. */
export async function createStaffAccount(email, password) {
  const { initializeApp, deleteApp } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js");
  const { getAuth, createUserWithEmailAndPassword, signOut } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js");
  const name = "staff-maker-" + Date.now().toString(36);
  const app = initializeApp(cfg, name);
  const a = getAuth(app);
  try {
    const cred = await createUserWithEmailAndPassword(a, email, password);
    const uid = cred.user.uid;
    await signOut(a);
    await deleteApp(app);
    return uid;
  } catch (e) {
    try { await deleteApp(app); } catch (_) {}
    throw e;
  }
}

export async function saveStaff(uid, data) {
  await setDoc(doc(db, "vitwar_staff", uid), { ...data, updatedAt: serverTimestamp() }, { merge: true });
}

export function cachedSettings() {
  const c = localStorage.getItem(SET_KEY);
  return c ? JSON.parse(c) : { settings: {}, branches: [] };
}

/* ---------- offers ----------
 * An offer is a bundle the shop builds itself: a name, one image, a discount,
 * and the menu items that go in it. The site reads the active ones; the panel
 * reads and writes all of them. Nothing is invented here - an offer exists only
 * because the shop made one, and it carries both an Arabic and an English name
 * because the site is heading for a language switch.
 */
const OFF_KEY = "vitwar_offers_v1";

export async function loadOffers() {
  try {
    /* server first: the cache in this client can hold an offer the shop has
       already deleted, and an offer is a promise about money */
    const snap = await getDocsFromServer(collection(db, "vitwar_offers")).catch(() => getDocs(collection(db, "vitwar_offers")));
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() }))
      .filter(o => o.active !== false)
      .sort((a, b) => (a.sort || 0) - (b.sort || 0));
    return list;
  } catch (e) {
    console.warn("offers from firestore failed", e);
    return [];
  }
}
export function cachedOffers() {
  /* kept for callers that still ask, but nothing is stored any more */
  return [];
}
export async function listOffers() {
  const snap = await getDocs(collection(db, "vitwar_offers"));
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.sort || 0) - (b.sort || 0));
}
export async function saveOffer(id, data) {
  const body = { ...data, updatedAt: serverTimestamp() };
  if (id) { await setDoc(doc(db, "vitwar_offers", id), body, { merge: true }); return id; }
  const ref = await addDoc(collection(db, "vitwar_offers"), { ...body, createdAt: serverTimestamp() });
  return ref.id;
}
export async function deleteOffer(id) {
  await deleteDoc(doc(db, "vitwar_offers", id));
}

/* ---------- reviews ----------
 * Reviews are published the moment a customer writes one: there is no queue and
 * no approval step, because the owner asked for that. The shop's control is the
 * delete button in the panel, not a waiting room.
 */
export async function loadReviews(n = 12) {
  try {
    const snap = await getDocs(query(collection(db, "vitwar_reviews"), orderBy("at", "desc"), limit(n)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { console.warn("reviews", e); return []; }
}
export async function listReviews() {
  const snap = await getDocs(query(collection(db, "vitwar_reviews"), orderBy("at", "desc"), limit(200)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
export async function addReview(data) {
  const ref = await addDoc(collection(db, "vitwar_reviews"), { ...data, at: serverTimestamp(), atMs: Date.now() });
  return ref.id;
}
export async function deleteReview(id) {
  await deleteDoc(doc(db, "vitwar_reviews", id));
}

/* ---------- shop messages ----------
 * One document per message the shop sends, read by every visitor. Nothing is
 * per-customer: the shop has one voice, and the inbox is the same for a guest
 * as for a signed-in customer. Messages carry an optional expiry (untilMs) so a
 * week-old offer does not sit in the inbox forever.
 */
export async function loadMsgs(n = 30) {
  try {
    const snap = await getDocs(query(collection(db, "vitwar_msgs"), orderBy("atMs", "desc"), limit(n)));
    return snap.docs.map(d => ({ id: d.id, ...d.data() }));
  } catch (e) { console.warn("msgs", e); return []; }
}
export async function listMsgs() {
  const snap = await getDocs(query(collection(db, "vitwar_msgs"), orderBy("atMs", "desc"), limit(200)));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}
export async function addMsg(data) {
  const ref = await addDoc(collection(db, "vitwar_msgs"), { ...data, atMs: Date.now() });
  return ref.id;
}
export async function deleteMsg(id) {
  await deleteDoc(doc(db, "vitwar_msgs", id));
}

/* ---------- orders ---------- */
async function nextNumber() {
  const ref = doc(db, "vitwar_counters", "orders");
  return await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const cur = snap.exists() ? (snap.data().next || 1001) : 1001;
    tx.set(ref, { next: cur + 1 }, { merge: true });
    return cur;
  });
}

export async function placeOrder(order) {
  const user = await ensureAuth();
  // the counter lives in its own doc; if the rules block it the order must still go through
  let num;
  try { num = await nextNumber(); }
  catch (e) { console.warn("order counter unavailable, using a client number", e); num = 100000 + Math.floor(Math.random() * 899999); }
  const payload = {
    ...order,
    num,
    status: "new",
    seen: false,
    customerUid: user.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    history: [{ status: "new", at: Date.now() }]
  };
  const ref = await addDoc(collection(db, "vitwar_orders"), payload);
  try {
    const mine = JSON.parse(localStorage.getItem("vitwar_my_orders") || "[]");
    mine.unshift({ id: ref.id, num, at: Date.now(), phone: (order.customer && order.customer.phone) || "" });
    localStorage.setItem("vitwar_my_orders", JSON.stringify(mine.slice(0, 12)));
  } catch {}
  // the customer book: whoever ordered, guest or account, is a customer now
  await recordCustomer({
    name: order.customer && order.customer.name,
    phone: order.customer && order.customer.phone,
    branchId: order.branchId,
    branchName: order.branchName,
    spent: Number(order.total) || 0
  });
  return { id: ref.id, num };
}

export function watchOrder(id, cb) {
  return onSnapshot(doc(db, "vitwar_orders", id), (snap) => {
    if (snap.exists()) cb({ id: snap.id, ...snap.data() });
  }, (e) => console.warn("watchOrder", e));
}

/* A guest cannot read an order the rules do not tie to their uid, so the lookup
   goes through the server route, which compares the number and phone there and
   answers with the tracking fields only. The direct query stays as a fallback for
   a customer whose own uid owns the order. */
export async function findOrder(num, phone) {
  const norm = (p) => String(p || "").replace(/\D/g, "").slice(-9);
  try {
    await ensureAuth();
    const u = auth.currentUser;
    if (u) {
      const t = await u.getIdToken();
      const r = await fetch("/api/track", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + t },
        body: JSON.stringify({ num, phone }),
      });
      if (r.ok) {
        const j = await r.json().catch(() => null);
        if (j && j.ok) return j.order || null;
      }
    }
  } catch (e) { /* fall through to the direct read */ }
  const q = query(collection(db, "vitwar_orders"), where("num", "==", Number(num)), limit(5));
  const snap = await getDocs(q);
  const hit = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .find(o => norm(o.customer && o.customer.phone) === norm(phone));
  return hit || null;
}

export async function uploadProof(orderId, dataUrl) {
  await updateDoc(doc(db, "vitwar_orders", orderId), { proof: dataUrl, updatedAt: serverTimestamp() });
}

/* ---------- chat ---------- */
/* the thread document itself, watched: it carries the two watermarks the ticks
   are drawn from, so the customer's screen updates the moment the shop reads */
export function watchChatThread(uid, cb) {
  return onSnapshot(doc(db, "vitwar_chats", uid),
    (snap) => cb(snap.exists() ? { id: snap.id, ...snap.data() } : null),
    (e) => console.warn("chatThread", e));
}

export function watchChat(uid, cb) {
  const q = query(collection(db, "vitwar_chats", uid, "messages"), orderBy("at", "asc"), limit(200));
  return onSnapshot(q, (snap) => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), (e) => console.warn("chat", e));
}

export async function sendChat(uid, text, from, profile, reply) {
  await ensureAuth();
  const now = Date.now();
  const docData = {
    lastAt: serverTimestamp(), lastText: text.slice(0, 120), lastFrom: from,
    unread: from === "customer" ? 1 : 0
  };
  if (profile?.name) docData.name = profile.name;
  if (profile?.phone) docData.phone = profile.phone;
  /* which branch this conversation belongs to. A branch account may delete a
     conversation on its own branch and no other, so the thread has to say
     which branch it is. It is written once, by whoever gets there first: the
     customer's selected branch, or the branch that answers a customer who had
     none. Never rewritten, or the last branch to reply would take the
     conversation, and with it the right to close and delete it, away from the
     branch that has been answering. */
  if (profile?.branchId) {
    const snap = await getDoc(doc(db, "vitwar_chats", uid));
    if (!snap.exists() || !snap.data().branchId) docData.branchId = String(profile.branchId);
  }
  /* the shop may have closed this conversation; the customer writing again
     opens a new one in the same thread, with the history still above it */
  if (from === "customer") { docData.status = "open"; docData.closedAt = null; }
  await setDoc(doc(db, "vitwar_chats", uid), docData, { merge: true });
  const msg = { text, from, at: now, atTs: serverTimestamp() };
  /* a reply points at the message it answers. older messages carry no replyTo at
     all, so every renderer has to treat it as optional */
  if (reply && reply.id) msg.replyTo = { id: String(reply.id), text: String(reply.text || "").slice(0, 140), kind: reply.kind === "voice" ? "voice" : "text", name: String(reply.name || "") };
  const ref = await addDoc(collection(db, "vitwar_chats", uid, "messages"), msg);
  return ref.id;
}

/* a conversation the shop has closed still belongs to the customer: it is
   readable, and only the shop's own «افتحها تاني» or the customer's explicit
   «افتح محادثة جديدة» brings it back. Nothing reopens it silently. */
export async function chatStatus(uid) {
  try {
    const snap = await getDoc(doc(db, "vitwar_chats", uid));
    return snap.exists() ? String(snap.data().status || "open") : "open";
  } catch (e) { return "open"; }
}

export async function reopenChat(uid) {
  await updateDoc(doc(db, "vitwar_chats", uid), { status: "open", closedAt: null, reopenedAt: Date.now(), reopenedBy: "customer" });
}

/* Deleting a conversation is two deletes, in this order: the messages first,
   then the thread. The messages rule reads the parent thread with get(), so a
   thread deleted first would leave its messages unreachable and the delete half
   done - a conversation gone from the list that still holds its text. */
export async function deleteChatThread(uid) {
  await ensureAuth();
  const msgs = await getDocs(collection(db, "vitwar_chats", uid, "messages"));
  for (const d of msgs.docs) await deleteDoc(d.ref);
  await deleteDoc(doc(db, "vitwar_chats", uid));
}

export async function setTyping(uid, who) {
  try { await updateDoc(doc(db, "vitwar_chats", uid), { typingAt: Date.now(), typingBy: who }); } catch (e) {}
}

/* One reaction per person per message, and only their own key. The rules
   enforce the same thing on the server, so a customer cannot touch anyone
   else's reaction or any other field on the message. */
export async function reactMsg(chatUid, msgId, uid, emoji) {
  await ensureAuth();
  const ref = doc(db, "vitwar_chats", chatUid, "messages", msgId);
  await updateDoc(ref, { ["reactions." + uid]: emoji ? emoji : deleteField() });
}

/* the customer's name and phone live on the chat document, so the branch sees
   who it is talking to before the first message is even sent */
export async function saveChatProfile(uid, profile) {
  await ensureAuth();
  const data = { lastAt: serverTimestamp() };
  if (profile?.name) data.name = profile.name;
  if (profile?.phone) data.phone = profile.phone;
  await setDoc(doc(db, "vitwar_chats", uid), data, { merge: true });
}


/* ---------- receipts ----------
 * One watermark per side on the thread, not a field per message: the thread
 * document is already read on every open, so the ticks cost no extra reads,
 * and a read marks a whole stretch of messages with one small write.
 *
 * Forward only, and throttled: a watermark never moves backwards, and a thread
 * that is open and busy writes at most once every 30 seconds. Two grey ticks
 * mean the other side's client has this thread, never that a phone buzzed -
 * FCM gives no delivery receipt for data messages, so nothing here claims one.
 */
const STAMP_GAP = 30000;
const stampAt = {};
const stampQueue = {};
const sideFields = (side) => side === "staff"
  ? { delivered: "deliveredToStaffAt", read: "readByStaffAt" }
  : { delivered: "deliveredToCustomerAt", read: "readByCustomerAt" };

export async function stampChat(uid, side, atMs, { read = true } = {}) {
  const upTo = Math.round(Number(atMs) || 0);
  if (!uid || !upTo) return null;
  const key = uid + ":" + side + (read ? ":r" : ":d");
  const now = Date.now();
  if (stampAt[key] && now - stampAt[key] < STAMP_GAP) {
    /* throttled, not dropped: remember the furthest mark asked for and let one
       trailing write carry it. Dropping it left the newest message one grey
       tick for good whenever the branch replied inside the same half minute. */
    const p = stampQueue[key] || (stampQueue[key] = { at: 0, timer: null });
    p.at = Math.max(p.at, upTo);
    if (!p.timer) {
      p.timer = setTimeout(() => {
        const at = p.at; p.at = 0; p.timer = null;
        stampChat(uid, side, at, { read: true }).catch(() => {});
      }, STAMP_GAP - (now - stampAt[key]) + 60);
    }
    return null;
  }
  stampAt[key] = now;
  try {
    const ref = doc(db, "vitwar_chats", uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return null;
    const d = snap.data() || {};
    const f = sideFields(side);
    const patch = {};
    if (upTo > Number(d[f.delivered] || 0)) patch[f.delivered] = upTo;
    if (read && upTo > Number(d[f.read] || 0)) patch[f.read] = upTo;
    if (!Object.keys(patch).length) return null;
    await updateDoc(ref, patch);
    return patch;
  } catch (e) { return null; }
}

/* ---------- the apps' two receipts, on the message itself ----------
 * This site's own screens draw their ticks from the thread watermarks above.
 * The Android apps read two fields on the message document instead:
 * deliveredToStaffAt and readByStaffAt. A branch that answers from the panel
 * rather than from the app writes no message field, so the customer's ticks
 * stay grey however the conversation goes - which is the gap these fill.
 *
 * Written once per message and never again: a field already on the message is
 * the whole guard, so a thread left open on the screen writes nothing after the
 * first pass, and the in-flight set stops two renders racing each other into a
 * second write. The set goes out as one batch, so opening a thread with twenty
 * unread messages costs one round trip, not twenty.
 */
const stampedMsg = new Set();
export async function stampThreadMessages(uid, msgs, { read = false } = {}) {
  if (!uid || !Array.isArray(msgs) || !msgs.length) return 0;
  const now = Date.now();
  const jobs = [];
  for (const m of msgs) {
    if (!m || !m.id || m.from === "staff") continue;
    const kd = uid + "/" + m.id + "/d", kr = uid + "/" + m.id + "/r";
    const patch = {};
    if (!m.deliveredToStaffAt && !stampedMsg.has(kd)) patch.deliveredToStaffAt = now;
    if (read && !m.readByStaffAt && !stampedMsg.has(kr)) patch.readByStaffAt = now;
    if (!Object.keys(patch).length) continue;
    const d = "deliveredToStaffAt" in patch, r = "readByStaffAt" in patch;
    if (d) stampedMsg.add(kd);
    if (r) stampedMsg.add(kr);
    jobs.push({ id: m.id, patch, kd, kr, d, r });
  }
  if (!jobs.length) return 0;
  try { await ensureAuth(); } catch (e) { return 0; }
  /* A batch is atomic, so one message the rules refuse used to take the whole
     thread's receipts down with it - which is why a real conversation could sit
     with the watermark written and not a single field on its messages. Batches
     are small now, and a refused batch is retried one message at a time so the
     rest still land. */
  const CHUNK = 25;
  let written = 0;
  for (let i = 0; i < jobs.length; i += CHUNK) {
    const slice = jobs.slice(i, i + CHUNK);
    try {
      const b = writeBatch(db);
      for (const j of slice) b.update(doc(db, "vitwar_chats", uid, "messages", j.id), j.patch);
      await b.commit();
      written += slice.length;
    } catch (e) {
      for (const j of slice) {
        try {
          await updateDoc(doc(db, "vitwar_chats", uid, "messages", j.id), j.patch);
          written += 1;
        } catch (e2) {
          /* a refused write must not leave the message marked done in memory,
             or the next open would skip it for good */
          if (j.d) stampedMsg.delete(j.kd);
          if (j.r) stampedMsg.delete(j.kr);
        }
      }
    }
  }
  return written;
}

/* the tick a message has earned, from the watermarks only - no local guessing */
export function tickFor(msgAt, threadDoc, side, msg) {
  const f = sideFields(side);
  const at = Number(msgAt) || 0;
  /* two places can carry the receipt: the thread's watermark (what this site
     writes) and the two fields on the message itself (what the branch's app
     writes). Take whichever is further, so a tick earned by either client is
     drawn - the branch answers from the app far more often than from the
     panel, and the customer's messages used to stay grey for exactly that. */
  const readAt = Math.max(Number((threadDoc && threadDoc[f.read]) || 0), Number((msg && msg[f.read]) || 0));
  const delAt = Math.max(Number((threadDoc && threadDoc[f.delivered]) || 0), Number((msg && msg[f.delivered]) || 0));
  if (readAt && at && readAt >= at) return "read";
  if (delAt && at && delAt >= at) return "delivered";
  return "sent";
}

/* a voice note: the recording travels as a data URL on the message, because the
   project has no storage bucket wired up and a short note is small. */
export async function sendVoice(uid, dataUrl, seconds, from, profile, reply) {
  await ensureAuth();
  const now = Date.now();
  const docData = {
    lastAt: serverTimestamp(), lastText: "🎤 رسالة صوتية", lastFrom: from,
    unread: from === "customer" ? 1 : 0,
  };
  if (profile?.name) docData.name = profile.name;
  if (profile?.phone) docData.phone = profile.phone;
  /* a voice note is a reply too: it claims an unanswered conversation for the
     branch that sent it, exactly as a typed one does */
  if (profile?.branchId) {
    const snap = await getDoc(doc(db, "vitwar_chats", uid));
    if (!snap.exists() || !snap.data().branchId) docData.branchId = String(profile.branchId);
  }
  if (from === "customer") { docData.status = "open"; docData.closedAt = null; }
  await setDoc(doc(db, "vitwar_chats", uid), docData, { merge: true });
  const vmsg = {
    text: "", kind: "voice", audio: dataUrl, dur: Math.max(1, Math.round(seconds || 0)),
    from, at: now, atTs: serverTimestamp(),
  };
  if (reply && reply.id) vmsg.replyTo = { id: String(reply.id), text: String(reply.text || "").slice(0, 140), kind: reply.kind === "voice" ? "voice" : "text", name: String(reply.name || "") };
  await addDoc(collection(db, "vitwar_chats", uid, "messages"), vmsg);
}

/* A photo rides inside the message as a compressed data URL, for the same
   reason a voice note does: this project has no storage bucket. The caller
   compresses and refuses anything above the ceiling before it gets here, so a
   write can never fail on the document limit. */
export async function sendImage(uid, dataUrl, w, h, bytes, from, profile, reply) {
  await ensureAuth();
  const now = Date.now();
  const docData = {
    lastAt: serverTimestamp(), lastText: "\ud83d\udcf7 \u0635\u0648\u0631\u0629", lastFrom: from,
    unread: from === "customer" ? 1 : 0,
  };
  if (profile?.name) docData.name = profile.name;
  if (profile?.phone) docData.phone = profile.phone;
  if (profile?.branchId) {
    const snap = await getDoc(doc(db, "vitwar_chats", uid));
    if (!snap.exists() || !snap.data().branchId) docData.branchId = String(profile.branchId);
  }
  if (from === "customer") { docData.status = "open"; docData.closedAt = null; }
  await setDoc(doc(db, "vitwar_chats", uid), docData, { merge: true });
  const msg = {
    text: "", kind: "image", photo: dataUrl,
    w: Math.max(1, Math.round(Number(w) || 1)), h: Math.max(1, Math.round(Number(h) || 1)),
    bytes: Math.max(0, Math.round(Number(bytes) || 0)),
    from, at: now, atTs: serverTimestamp(),
  };
  if (reply && reply.id) msg.replyTo = { id: String(reply.id), text: String(reply.text || "").slice(0, 140), kind: reply.kind === "voice" ? "voice" : reply.kind === "image" ? "image" : "text", name: String(reply.name || "") };
  const ref = await addDoc(collection(db, "vitwar_chats", uid, "messages"), msg);
  return ref.id;
}

/* ---------- who is on the site now ----------
 * One document per visitor, rewritten every minute while the tab is in front.
 * The panel counts the ones written in the last two and a half minutes, so a
 * phone that closes the tab drops off by itself and nothing has to be cleaned
 * up. A failed heartbeat is swallowed: being counted is never worth an error
 * on a customer's screen. */
const PRESENCE = "vitwar_presence";
export async function pingPresence(branchId) {
  try {
    const u = auth.currentUser || await ensureAuth();
    if (!u) return;
    await setDoc(doc(db, PRESENCE, u.uid), { at: Date.now(), branchId: branchId || "" }, { merge: true });
  } catch (e) { /* a heartbeat must never break the page */ }
}
export async function countPresence(branchId) {
  const snap = await getDocs(collection(db, PRESENCE));
  const cut = Date.now() - 150000;
  return snap.docs.map(d => d.data())
    .filter(x => Number(x.at) > cut && (!branchId || !x.branchId || String(x.branchId) === String(branchId)))
    .length;
}

/* ---------- registered accounts ----------
 * The customer book holds every person who ever left a name and a number; an
 * account is the subset that signed up. Both numbers are useful and they are
 * not the same number, so both come back. */
export async function countAccounts() {
  const list = await listCustomers();
  const accounts = list.filter(c => c.account === true).length;
  return { total: list.length, accounts };
}

/* ---------- an order the shop writes itself ----------
 * The counter takes orders on the phone and in person, and they belong in the
 * same list as the ones the site took. It is written already accepted and
 * already seen: nobody at the counter needs a sound and a popup for an order
 * they are holding in their hand. customerUid is null on purpose - this order
 * has no customer account behind it, so nothing is mirrored into one.
 */
export async function adminPlaceOrder(order) {
  let num;
  try { num = await nextNumber(); }
  catch (e) { num = 100000 + Math.floor(Math.random() * 899999); }
  const now = Date.now();
  const payload = {
    ...order,
    num,
    status: "accepted",
    seen: true,
    source: "admin",
    customerUid: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    history: [{ status: "new", at: now, by: "admin" }, { status: "accepted", at: now, by: "admin" }]
  };
  const ref = await addDoc(collection(db, "vitwar_orders"), payload);
  return { id: ref.id, num };
}

/* Removing an order outright, for «مسح كل الطلبات» and for a mistaken import.
   A single order is still removed by moving it to «المسحوبة» and keeping it
   restorable; this is the one action that really drops documents, and it is
   behind a confirmation that names how many. */
export async function deleteOrderDoc(id) {
  await deleteDoc(doc(db, "vitwar_orders", id));
}

export async function importOrders(list) {
  let ok = 0, failed = 0;
  for (const o of list || []) {
    try {
      const { id, ...rest } = o;
      const body = { ...rest };
      if (typeof body.createdAt === "number") body.createdAt = Timestamp.fromMillis(body.createdAt);
      if (!body.createdAt) body.createdAt = serverTimestamp();
      body.updatedAt = serverTimestamp();
      body.importedAt = Date.now();
      await addDoc(collection(db, "vitwar_orders"), body);
      ok++;
    } catch (e) { failed++; }
  }
  return { ok, failed };
}

/* ---------- misc ---------- */
export function money(n) { return `${Number(n || 0).toLocaleString("ar-EG")} ج.م`; }
export function stamp(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
export { collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit };
