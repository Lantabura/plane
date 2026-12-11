// plane-realtime browser script. Injected into Plane's index.html by the web Caddy.
// When another person (or another tab) changes work items in the project on screen,
// reload the page, but only at a moment when the reload cannot lose anyone's work.
(() => {
  if (window.__planeRealtime) return;
  window.__planeRealtime = true;

  const EVENTS_URL = "/realtime/events";
  const IDLE_MS = 4000; // no typing/clicking for this long before an automatic reload
  const OWN_CHANGE_MS = 10000; // own change right after acting in this tab: already on screen
  const MIN_RELOAD_GAP_MS = 8000;
  const NOTICE_AFTER_MS = 3000; // show the "update waiting" pill if blocked this long
  const SCROLL_KEY = "planeRealtime.scroll";
  const RELOAD_KEY = "planeRealtime.lastReload";

  // Pages that show lists or boards of work items for one project.
  const BOARD_RE = /^\/[^/]+\/projects\/([0-9a-f-]{36})\/(issues|cycles|modules|views|archives|intake)(\/|$)/;
  const currentProject = () => (location.pathname.match(BOARD_RE) || [])[1] || null;

  let me = null;
  let lastInput = 0;
  let pointerDown = false;
  let pendingSince = 0;
  let pendingProject = null;

  const markInput = () => (lastInput = Date.now());
  for (const t of ["keydown", "input", "pointerdown", "dragstart", "paste", "cut"]) {
    addEventListener(t, markInput, true);
  }
  addEventListener("pointerdown", () => (pointerDown = true), true);
  addEventListener("pointerup", () => (pointerDown = false), true);
  addEventListener("pointercancel", () => (pointerDown = false), true);
  addEventListener("dragend", () => (pointerDown = false), true);

  // Why an automatic reload would be unsafe right now, or null if it is safe.
  function blocker() {
    if (document.visibilityState !== "visible") return "hidden";
    const ae = document.activeElement;
    if (ae && (ae.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName))) return "editing";
    if (pointerDown) return "pointer";
    if (Date.now() - lastInput < IDLE_MS) return "busy";
    if (new URLSearchParams(location.search).has("peekId")) return "peek";
    if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'))
      return "overlay";
    const sel = window.getSelection && window.getSelection();
    if (sel && String(sel).trim()) return "selection";
    return null;
  }

  // ----- scroll position survives the reload -----
  function cssPath(el) {
    const parts = [];
    while (el && el !== document.body && el.parentElement) {
      const i = Array.prototype.indexOf.call(el.parentElement.children, el) + 1;
      parts.unshift(`${el.tagName.toLowerCase()}:nth-child(${i})`);
      el = el.parentElement;
    }
    return "body > " + parts.join(" > ");
  }
  function saveScroll() {
    const items = [];
    for (const el of document.querySelectorAll("body *")) {
      if (el.scrollTop > 0 || el.scrollLeft > 0) items.push({ s: cssPath(el), t: el.scrollTop, l: el.scrollLeft });
      if (items.length > 50) break;
    }
    sessionStorage.setItem(
      SCROLL_KEY,
      JSON.stringify({ href: location.href, at: Date.now(), x: scrollX, y: scrollY, items }),
    );
  }
  function restoreScroll() {
    let saved;
    try {
      saved = JSON.parse(sessionStorage.getItem(SCROLL_KEY) || "null");
    } catch {}
    sessionStorage.removeItem(SCROLL_KEY);
    if (!saved || saved.href !== location.href || Date.now() - saved.at > 30000) return;
    const left = new Set(saved.items.map((_, i) => i));
    const started = Date.now();
    const tick = () => {
      if (Date.now() - lastInput < 1000 && lastInput > started) return; // user took over
      for (const i of [...left]) {
        const it = saved.items[i];
        const el = document.querySelector(it.s);
        if (!el) continue;
        el.scrollTop = it.t;
        el.scrollLeft = it.l;
        if (Math.abs(el.scrollTop - it.t) < 2 && Math.abs(el.scrollLeft - it.l) < 2) left.delete(i);
      }
      if (saved.y || saved.x) scrollTo(saved.x, saved.y);
      if (left.size && Date.now() - started < 8000) setTimeout(tick, 300);
    };
    setTimeout(tick, 300);
  }
  restoreScroll();

  // ----- "update waiting" pill -----
  let pill = null;
  function showPill() {
    if (pill) return;
    pill = document.createElement("button");
    pill.type = "button";
    pill.textContent = "Ada perubahan di board · Muat ulang";
    pill.title = "Halaman dimuat ulang otomatis setelah Anda selesai mengetik atau menutup jendela yang terbuka.";
    Object.assign(pill.style, {
      position: "fixed",
      left: "50%",
      bottom: "16px",
      transform: "translateX(-50%)",
      zIndex: "2147483647",
      padding: "8px 14px",
      borderRadius: "999px",
      border: "1px solid rgba(0,0,0,.12)",
      background: "#1f2937",
      color: "#fff",
      font: "500 13px/1.2 Inter, system-ui, sans-serif",
      boxShadow: "0 4px 14px rgba(0,0,0,.18)",
      cursor: "pointer",
    });
    pill.addEventListener("click", () => doReload(true));
    document.body.appendChild(pill);
  }
  function hidePill() {
    if (pill) pill.remove();
    pill = null;
  }

  function doReload(manual) {
    if (!manual) {
      const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
      if (Date.now() - last < MIN_RELOAD_GAP_MS) return false;
    }
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    saveScroll();
    location.reload();
    return true;
  }

  function check() {
    if (!pendingProject) return;
    if (currentProject() !== pendingProject) {
      // User navigated away; the next page load fetches fresh data anyway.
      pendingProject = null;
      hidePill();
      return;
    }
    if (!blocker() && doReload(false)) return;
    if (Date.now() - pendingSince > NOTICE_AFTER_MS) showPill();
  }
  setInterval(check, 1000);
  document.addEventListener("visibilitychange", check);

  function onChange(msg) {
    const project = currentProject();
    if (!project || msg.p !== project) return;
    const onlyMine = me && msg.a.length > 0 && msg.a.every((a) => a === me);
    // This tab made the change a moment ago: Plane already shows it here.
    if (onlyMine && Date.now() - lastInput < OWN_CHANGE_MS && document.visibilityState === "visible") return;
    if (!pendingProject) pendingSince = Date.now();
    pendingProject = project;
    check();
  }

  // ----- connection -----
  let es = null;
  let retryTimer = null;
  function connect() {
    clearTimeout(retryTimer);
    if (es) es.close();
    es = new EventSource(EVENTS_URL);
    es.addEventListener("hello", (e) => {
      try {
        me = JSON.parse(e.data).me;
      } catch {}
    });
    es.addEventListener("change", (e) => {
      try {
        onChange(JSON.parse(e.data));
      } catch {}
    });
    es.onerror = () => {
      // CLOSED means the server said "not logged in" (204) or refused; try again later.
      if (es.readyState === EventSource.CLOSED) retryTimer = setTimeout(connect, 30000);
    };
  }
  connect();
})();
