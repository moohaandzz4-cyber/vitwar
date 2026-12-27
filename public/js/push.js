/* Web push for the customer site.
   A broadcast from the shop reaches the phone with the app closed: the service
   worker draws the notification, and a tap opens the inbox.

   Nothing here runs until PUSH_ON is true. The token is registered against the
   device, and the server decides what that device is allowed to receive - the
   page never sends a role.

   The VAPID key is the public half of the project's web push certificate. It is
   the same Firebase project C Rancho uses, so it is the same key; it is public
   by design and safe in the page. Regenerating it would invalidate every token
   already issued. */
import { app, auth } from "./fb.js";
import { getMessaging, getToken, isSupported } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js";

const VAPID_KEY = "BKJf1tC-zCk-AOvgdRSrxKTeRUITgwhSDb-iZMYDGZVsdKDsvRnT3kqAKM1dNdfPr5KD98ezWOcQrHgQAgOpl14";

/* Off until a real phone has received a real push. */
export const PUSH_ON = false;

export async function pushSupported() {
  try {
    if (!("serviceWorker" in navigator) || !("Notification" in window) || !("PushManager" in window)) return false;
    return await isSupported();
  } catch (e) { return false; }
}

/* Ask once, on a tap, never on load: a permission prompt nobody asked for is
   the fastest way to be blocked forever. */
export async function enablePush(branchId) {
  if (!PUSH_ON) return { ok: false, why: "off" };
  if (!(await pushSupported())) return { ok: false, why: "unsupported" };
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return { ok: false, why: "denied" };
  try {
    const reg = await navigator.serviceWorker.ready;
    const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
    if (!token) return { ok: false, why: "no-token" };
    const u = auth.currentUser;
    if (!u) return { ok: false, why: "no-user" };
    const idToken = await u.getIdToken();
    const r = await fetch("/api/push", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + idToken },
      body: JSON.stringify({ action: "register", token, platform: "web", branchId: branchId || "" })
    });
    const j = await r.json().catch(() => ({}));
    return { ok: !!j.ok, role: j.role, why: j.error || "" };
  } catch (e) {
    return { ok: false, why: "failed" };
  }
}
