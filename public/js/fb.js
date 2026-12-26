// Firebase layer for Vitwar — shared by the site, the admin panel and the owner panel.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc,
  onSnapshot, query, where, orderBy, limit, serverTimestamp, runTransaction,
  Timestamp
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {
  getAuth, onAuthStateChanged, signInAnonymously, signInWithEmailAndPassword,
  signOut, createUserWithEmailAndPassword
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

const cfg = {
  apiKey: "AIzaSyB3NB597qrc-dV4Em0-iJ0fsM--OHxs6wc",
  authDomain: "mohand-e526f.firebaseapp.com",
  projectId: "mohand-e526f",
  storageBucket: "mohand-e526f.firebasestorage.app",
  messagingSenderId: "282019448619",
  appId: "1:282019448619:web:0a7952d57632ab3e14e76e"
};

export const app = initializeApp(cfg);
export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
});
export const auth = getAuth(app);
export { Timestamp, serverTimestamp };

export const STATUS = {
  new:       { ar: "طلب جديد",        en: "New",        icon: "🆕", color: "#B3541E" },
  accepted:  { ar: "تم القبول",        en: "Accepted",   icon: "✅", color: "#1F7A4D" },
  preparing: { ar: "بيتجهّز",          en: "Preparing",  icon: "👨‍🍳", color: "#B3541E" },
  ready:     { ar: "جاهز",             en: "Ready",      icon: "🛍️", color: "#1F7A4D" },
  on_way:    { ar: "في الطريق إليك",   en: "On the way", icon: "🛵", color: "#2B5FA8" },
  done:      { ar: "تم التسليم",       en: "Delivered",  icon: "🎉", color: "#1F7A4D" },
  rejected:  { ar: "مرفوض",            en: "Rejected",   icon: "✕",  color: "#A81E2B" }
};
export const FLOW = ["new", "accepted", "preparing", "ready", "on_way", "done"];

/* ---------- auth ---------- */
let authPromise = null;
export function ensureAuth() {
  if (auth.currentUser) return Promise.resolve(auth.currentUser);
  if (authPromise) return authPromise;
  authPromise = new Promise((resolve, reject) => {
    const stop = onAuthStateChanged(auth, (u) => {
      if (u) { stop(); resolve(u); }
    });
    signInAnonymously(auth).catch((e) => { stop(); reject(e); });
    setTimeout(() => reject(new Error("auth-timeout")), 12000);
  });
  return authPromise;
}
export { onAuthStateChanged, signInWithEmailAndPassword, signOut, createUserWithEmailAndPassword };

/* ---------- menu / settings ---------- */
const MENU_KEY = "vitwar_menu_v1";
const SET_KEY = "vitwar_settings_v1";

export async function loadMenu() {
  try {
    const snap = await getDocs(collection(db, "vitwar_menu"));
    const items = snap.docs.map(d => ({ id: d.id, ...d.data() }));
    const cats = (await getDocs(collection(db, "vitwar_cats"))).docs
      .map(d => ({ id: d.id, ...d.data() })).sort((a, b) => (a.order || 0) - (b.order || 0));
    if (items.length) {
      const payload = { items, cats, at: Date.now() };
      localStorage.setItem(MENU_KEY, JSON.stringify(payload));
      return payload;
    }
  } catch (e) { console.warn("menu from firestore failed", e); }
  const cached = localStorage.getItem(MENU_KEY);
  return cached ? JSON.parse(cached) : null;
}
export function cachedMenu() {
  const c = localStorage.getItem(MENU_KEY);
  return c ? JSON.parse(c) : null;
}

export async function loadSettings() {
  try {
    const [s, b] = await Promise.all([
      getDoc(doc(db, "vitwar_settings", "app")),
      getDocs(collection(db, "vitwar_branches"))
    ]);
    const out = {
      settings: s.exists() ? s.data() : {},
      branches: b.docs.map(d => ({ id: d.id, ...d.data() }))
    };
    localStorage.setItem(SET_KEY, JSON.stringify(out));
    return out;
  } catch (e) {
    const c = localStorage.getItem(SET_KEY);
    return c ? JSON.parse(c) : { settings: {}, branches: [] };
  }
}
export function cachedSettings() {
  const c = localStorage.getItem(SET_KEY);
  return c ? JSON.parse(c) : { settings: {}, branches: [] };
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
  const num = await nextNumber();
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
    mine.unshift({ id: ref.id, num, at: Date.now() });
    localStorage.setItem("vitwar_my_orders", JSON.stringify(mine.slice(0, 12)));
  } catch {}
  return { id: ref.id, num };
}

export function watchOrder(id, cb) {
  return onSnapshot(doc(db, "vitwar_orders", id), (snap) => {
    if (snap.exists()) cb({ id: snap.id, ...snap.data() });
  }, (e) => console.warn("watchOrder", e));
}

export async function findOrder(num, phone) {
  const q = query(collection(db, "vitwar_orders"), where("num", "==", Number(num)), limit(5));
  const snap = await getDocs(q);
  const norm = (p) => String(p || "").replace(/\D/g, "").slice(-9);
  const hit = snap.docs.map(d => ({ id: d.id, ...d.data() }))
    .find(o => norm(o.customer && o.customer.phone) === norm(phone));
  return hit || null;
}

export async function uploadProof(orderId, dataUrl) {
  await updateDoc(doc(db, "vitwar_orders", orderId), { proof: dataUrl, updatedAt: serverTimestamp() });
}

/* ---------- chat ---------- */
export function watchChat(uid, cb) {
  const q = query(collection(db, "vitwar_chats", uid, "messages"), orderBy("at", "asc"), limit(200));
  return onSnapshot(q, (snap) => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))), (e) => console.warn("chat", e));
}

export async function sendChat(uid, text, from, profile) {
  await ensureAuth();
  const now = Date.now();
  const docData = {
    lastAt: serverTimestamp(), lastText: text.slice(0, 120), lastFrom: from,
    unread: from === "customer" ? 1 : 0
  };
  if (profile?.name) docData.name = profile.name;
  if (profile?.phone) docData.phone = profile.phone;
  await setDoc(doc(db, "vitwar_chats", uid), docData, { merge: true });
  await addDoc(collection(db, "vitwar_chats", uid, "messages"), { text, from, at: now, atTs: serverTimestamp() });
}

/* ---------- misc ---------- */
export function money(n) { return `${Number(n || 0).toLocaleString("ar-EG")} ج.م`; }
export function stamp(ts) {
  if (!ts) return "";
  const d = ts.toDate ? ts.toDate() : new Date(ts);
  return d.toLocaleString("ar-EG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
export { collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc, onSnapshot, query, where, orderBy, limit };
