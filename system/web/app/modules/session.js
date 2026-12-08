"use strict";

Retro.PlayerSession = class {
  constructor(dialog, onStarted, notice, onOfflineChange) {
    this.dialog = dialog;
    this.onStarted = onStarted;
    this.notice = notice;
    this.onOfflineChange = onOfflineChange;
    this.session = null;
    this.receive = this.receive.bind(this);
    window.addEventListener("message", this.receive);
    dialog.addEventListener("cancel", event => {
      event.preventDefault();
      this.close();
    });
  }

  open(entry, config, restoreFocus) {
    if (this.session) return;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
    const frame = Retro.el("iframe", {
      src: Retro.file("system/web/player.html") + "#" + id, title: entry.game.title,
      allow: "autoplay 'self'; fullscreen 'self'; gamepad 'self'; cross-origin-isolated 'self'; screen-wake-lock 'self'",
    });
    this.session = { id, frame, entry, config, restoreFocus };
    this.dialog.replaceChildren(frame);
    this.background = document.querySelectorAll(".topbar, #main, .library-footer");
    this.background.forEach(element => { element.inert = true; });
    document.body.classList.add("session-open");
    this.dialog.show();
    frame.focus();
  }

  receive(event) {
    const session = this.session;
    if (!session || event.origin !== location.origin || event.source !== session.frame.contentWindow ||
        event.data?.session !== session.id || typeof event.data.type !== "string") return;
    if (event.data.type === "ready" && !session.initialized) {
      session.initialized = true;
      this.send("init", { entry: session.entry, config: session.config });
    } else if (event.data.type === "started" && !session.started) {
      session.started = true;
      this.onStarted(session.entry.game.id);
    } else if (event.data.type === "closed") {
      this.destroy();
    } else if (event.data.type === "offlineChanged") {
      session.offlineChanged = true;
    } else if (event.data.type === "reopen") {
      const { entry, config, restoreFocus } = session;
      this.destroy(false);
      this.open(entry, config, restoreFocus);
    }
  }

  send(type, extra = {}) {
    const session = this.session;
    session?.frame.contentWindow.postMessage({ type, session: session.id, ...extra }, location.origin);
  }

  close() {
    const session = this.session;
    if (!session || session.closing) return;
    if (!session.initialized) return this.destroy();
    session.closing = true;
    this.send("close");
    session.timer = setTimeout(() => {
      this.destroy();
      this.notice(RetroLocale.t("sessionCloseTimeout"));
    }, 7000);
  }

  destroy(restore = true) {
    const session = this.session;
    if (!session) return;
    clearTimeout(session.timer);
    this.session = null;
    document.exitFullscreen?.().catch(() => {});
    this.dialog.replaceChildren();
    this.dialog.close();
    this.background?.forEach(element => { element.inert = false; });
    document.body.classList.remove("session-open");
    if (restore && session.restoreFocus?.isConnected) session.restoreFocus.focus();
    if (session.offlineChanged) this.onOfflineChange?.();
  }
};
