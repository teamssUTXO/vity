/**
 * The film set, inside the app's page, before the app loads. Time only passes when the
 * camera asks for it (`studio.pass`), so a picture can take as long as it needs and the
 * film still runs at an even 60 pictures a second. In Tauri's place, the app's own
 * in-memory backend answers (src/lib/mock.ts), on the data the scene gives it.
 */
(({ start, label }) => {
  const real = { frame: window.requestAnimationFrame.bind(window), later: window.setTimeout.bind(window), Date: window.Date };

  // ---- Time ----
  let now = start;
  let last = 0;
  const timers = new Map();
  let frames = new Map();
  window.Date = class Date extends real.Date {
    constructor(...a) {
      if (a.length) super(...a);
      else super(now);
    }
    static now() {
      return Math.floor(now);
    }
  };
  performance.now = () => now - start;
  const add = (every) => (fn, ms = 0, ...args) => {
    const id = ++last;
    const wait = Math.max(0, Number(ms) || 0);
    timers.set(id, { at: now + wait, every: every ? Math.max(1, wait) : 0, fn, args });
    if (studio.instant && !every && wait <= 30) void task().then(() => run(id));
    return id;
  };
  window.setTimeout = add(false);
  window.setInterval = add(true);
  window.clearTimeout = window.clearInterval = (id) => void timers.delete(id);
  window.requestAnimationFrame = (fn) => (frames.set(++last, fn), last);
  window.cancelAnimationFrame = (id) => void frames.delete(id);

  /** After what the page has queued: promises, React's own work. */
  const task = () =>
    new Promise((done) => {
      const c = new MessageChannel();
      c.port1.onmessage = done;
      c.port2.postMessage(0);
    });
  const painted = () => new Promise((done) => real.frame(() => real.frame(done)));
  function run(id) {
    const t = timers.get(id);
    if (!t) return;
    if (t.every) t.at = Math.max(now, t.at) + t.every;
    else timers.delete(id);
    t.fn(...t.args);
  }

  /**
   * A view transition being prepared: the page draws nothing until its change is made,
   * which waits for a timer. Those timers run at once, or both would wait for the other.
   */
  let changing = 0;
  const startViewTransition = document.startViewTransition.bind(document);
  document.startViewTransition = (change) => {
    const t = startViewTransition(change);
    changing++;
    t.ready.catch(() => {}).then(() => changing--);
    return t;
  };
  async function changed() {
    while (changing) {
      for (const [id, x] of timers) if (!x.every && x.at <= now + 60) run(id);
      await new Promise((r) => real.later(r, 5));
    }
  }

  /** Animations already met: a new one shows its first picture before it moves. */
  const met = new WeakSet();
  /** When the text cursor last had a reason to stay on. */
  let typed = start;

  let ready;
  const studio = (window.studio = {
    /** While the scene is set up, the backend answers at once, and the app waits for it to be ready. */
    instant: true,
    ready: new Promise((r) => (ready = r)),
    open() {
      studio.instant = false;
      ready();
    },
    /** The scene's own answers, by command. */
    commands: {},
    get now() {
      return now;
    },
    /** Sets the clock (to give sessions a past). */
    at(ms) {
      now = ms;
    },
    typed() {
      typed = now;
    },
    /** What the backend would send. */
    emit(event, payload) {
      for (const [id, handler] of listeners.get(event) ?? []) callbacks.get(handler)?.({ event, id, payload });
    },
    /** Waits for the page to be done with what it has started, time standing still. */
    async settle() {
      for (let i = 0; i < 4; i++) await task();
      await changed();
      await painted();
    },
    /** Lets `ms` pass: timers in their order, an animation frame, then the animations. */
    async pass(ms) {
      const to = now + ms;
      for (;;) {
        let id = 0;
        for (const [k, t] of timers) if (t.at <= to && (!id || t.at < timers.get(id).at)) id = k;
        if (!id) break;
        now = Math.max(now, timers.get(id).at);
        run(id);
        await task();
        await task();
      }
      now = to;
      const due = frames;
      frames = new Map();
      for (const fn of due.values()) fn(now - start);
      await task();
      await task();
      await changed();
      for (const a of document.getAnimations()) {
        if (!met.has(a)) {
          met.add(a);
          a.currentTime = 0;
          continue;
        }
        const next = Number(a.currentTime ?? 0) + ms;
        if (next >= Number(a.effect?.getComputedTiming().endTime ?? 0)) a.finish();
        else a.currentTime = next;
      }
      document.documentElement?.classList.toggle("caret-off", (now - typed) % 1060 > 530);
      await painted();
    },
  });

  // ---- Tauri's side of the bridge ----
  const callbacks = new Map();
  const listeners = new Map();
  let mock;
  const invoke = async (cmd, args = {}) => {
    if (cmd === "plugin:event|listen") {
      if (!listeners.has(args.event)) listeners.set(args.event, new Map());
      listeners.get(args.event).set(++last, args.handler);
      return last;
    }
    if (cmd === "plugin:event|unlisten") return void listeners.get(args.event)?.delete(args.eventId);
    if (cmd === "plugin:event|emit") return studio.emit(args.event, args.payload);
    if (cmd.startsWith("plugin:")) return null;
    await studio.ready;
    if (cmd in studio.commands) return studio.commands[cmd](args);
    mock ??= await import(window.studioMock);
    return mock.mockCall(cmd, args);
  };
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label }, currentWebview: { label, windowLabel: label } },
    transformCallback(fn, once = false) {
      const id = ++last;
      callbacks.set(id, (x) => {
        if (once) callbacks.delete(id);
        fn?.(x);
      });
      return id;
    },
    unregisterCallback: (id) => callbacks.delete(id),
    convertFileSrc: (path) => path,
    invoke,
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (event, id) => listeners.get(event)?.delete(id) };
});
