/* Vitwar — a device that is left open has to take the new build by itself.
 *
 * The worker installs a new build on its own, but nothing reloads the page: a
 * phone that has had the panel open since yesterday keeps running yesterday's
 * screen, and a fix that shipped looks broken. This runs on the branch and
 * owner panels (the customer site has its own copy of the same idea): it checks
 * on load, on focus and whenever the tab comes back, takes the new worker as
 * soon as it is ready, and reloads once. If the person is typing, it waits
 * behind one quiet line instead of throwing their form away.
 */
(() => {
  if (!("serviceWorker" in navigator)) return;

  const KEY = "vitwar_upd";
  let reloading = false;

  const bar = () => {
    let el = document.getElementById("updBar");
    if (el) return el;
    el = document.createElement("button");
    el.id = "updBar";
    el.type = "button";
    el.hidden = true;
    el.textContent = "في نسخة جديدة — دوس للتحديث";
    el.style.cssText = [
      "position:fixed", "inset-inline:12px", "bottom:calc(12px + env(safe-area-inset-bottom))",
      "z-index:9999", "padding:13px 16px", "border-radius:999px", "border:0",
      "background:#98204D", "color:#fff", "font:700 14px 'IBM Plex Sans Arabic',system-ui",
      "box-shadow:0 18px 40px -18px rgba(23,17,20,.65)", "cursor:pointer"
    ].join(";");
    el.onclick = () => reload();
    document.body.appendChild(el);
    return el;
  };

  const busy = () => {
    const a = document.activeElement;
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true;
    if (document.getElementById("receipt")?.classList.contains("on")) return true;
    if (document.querySelector(".vedit:not([hidden])")) return true;
    return false;
  };

  const reload = () => {
    if (reloading) return;
    reloading = true;
    try { sessionStorage.setItem(KEY, String(Date.now())); } catch (e) {}
    location.reload();
  };

  const take = () => {
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY) || 0); } catch (e) {}
    /* never loop: the same build is not reloaded twice */
    if (Date.now() - last < 20000) { bar().hidden = false; return; }
    if (busy()) { bar().hidden = false; return; }
    reload();
  };

  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (!hadController) { hadController = true; return; }  /* first install */
    take();
  });

  navigator.serviceWorker.register("/sw.js", { scope: "/" }).then((reg) => {
    const check = () => reg.update().catch(() => {});
    check();
    addEventListener("focus", check);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") check();
    });
    setInterval(check, 60000);
    reg.addEventListener("updatefound", () => {
      const w = reg.installing;
      if (!w) return;
      w.addEventListener("statechange", () => {
        if (w.state === "installed" && navigator.serviceWorker.controller) take();
      });
    });
  }).catch(() => {});
})();
