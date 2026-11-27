import { useEffect, useState } from "react";
import type { ReactNode, Ref } from "react";
import { AnimatePresence, MotionConfig, motion, useAnimate } from "motion/react";
import { ArrowRight, Check, FileText, Pause, Play, Square } from "lucide-react";
import { useI18n } from "../i18n";
import { useCountdown, useMinuteTick } from "../lib/countdown";
import { useBump } from "../lib/data";
import { useRoute } from "../lib/route";
import {
  TINT,
  clock,
  colorOf,
  endMin,
  formatDuration,
  fromMin,
  isActive,
  nowMin,
  sessions,
  toMin,
  workedSecs,
  type Session,
} from "../lib/sessions";

/** Re-renders every second, for live timers. */
function useTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => set((n) => n + 1), 1000);
    return () => window.clearInterval(t);
  }, []);
}

const wait = (ms: number) => new Promise((r) => window.setTimeout(r, ms));

/** The green rubber stamp put on what was just done. */
function Stamp() {
  const { t } = useI18n();
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 z-10 grid place-items-center">
      {/* The ink spreading out where the stamp lands. */}
      <motion.span
        className="absolute size-56 rounded-full bg-ok/15"
        initial={{ scale: 0.3, opacity: 0 }}
        animate={{ scale: [0.3, 1.5], opacity: [0, 0.9, 0] }}
        transition={{ duration: 0.7, delay: 0.14, ease: "easeOut" }}
      />
      <motion.span
        data-stamp
        className="vity-stamp relative flex items-center gap-3 rounded-2xl border-4 border-ok px-6 py-2.5 font-head text-[34px] leading-none font-bold tracking-[0.08em] text-ok uppercase"
        initial={{ scale: 2.6, opacity: 0, rotate: -26 }}
        animate={{ scale: 1, opacity: 1, rotate: -9 }}
        transition={{ type: "spring", stiffness: 560, damping: 22, mass: 0.9 }}
      >
        <Check className="size-8" strokeWidth={3.2} />
        {t("card.stamp")}
      </motion.span>
    </div>
  );
}

type Run = (work: () => Promise<unknown>) => void;

/** One slide of the card. Done stamps it; stop shakes it "no"; then it slides away. */
function Slide({
  ref,
  session,
  label,
  title,
  meta,
  actions,
}: {
  /** Given by AnimatePresence ("popLayout"): the old slide pops out while the new one comes in. */
  ref?: Ref<HTMLDivElement>;
  session: Session;
  label: ReactNode;
  title: string;
  meta: ReactNode;
  actions: (run: { stamp: Run; refuse: Run; go: Run; busy: boolean }) => ReactNode;
}) {
  const bump = useBump();
  const [scope, animate] = useAnimate();
  const [stamped, setStamped] = useState(false);
  const [busy, setBusy] = useState(false);

  const once = (fx: () => Promise<unknown>) => (work: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    void (async () => {
      try {
        await fx();
        await work();
      } finally {
        bump();
        setBusy(false);
      }
    })();
  };
  const stamp = once(async () => {
    setStamped(true);
    // The card gives under the stamp, then the stamp stays a moment.
    await animate(scope.current, { scale: [1, 0.975, 1] }, { duration: 0.32, delay: 0.1, ease: "easeOut" });
    await wait(420);
  });
  // A head shake, "no": stopping is allowed, but it's not the goal.
  const refuse = once(async () => {
    await animate(scope.current, { x: [0, -18, 15, -11, 7, -3, 0] }, { duration: 0.8, ease: "easeInOut" });
  });
  const go = once(async () => {});

  return (
    <motion.div
      ref={ref}
      data-now={session.id}
      data-state={session.state}
      initial={{ x: 90, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: -90, opacity: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 34 }}
    >
      <div ref={scope} className="relative flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-[13px] font-medium">{label}</div>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h2 className="font-head text-[34px] leading-[1.1] font-semibold tracking-[-0.02em] break-words">{title}</h2>
            <div className="flex flex-wrap items-center gap-3 text-[13px] text-muted">{meta}</div>
          </div>
          <div className="flex shrink-0 items-center gap-2">{actions({ stamp, refuse, go, busy })}</div>
        </div>
        {stamped && <Stamp />}
      </div>
    </motion.div>
  );
}

/** Its notes, each opening the note. */
function Notes({ session }: { session: Session }) {
  const { t } = useI18n();
  const { go } = useRoute();
  return session.pages.map((p) => (
    <button
      key={p.id}
      type="button"
      onClick={() => go({ view: "page", id: p.id, place: p.space_id ?? "inbox" })}
      className="flex max-w-[240px] items-center gap-1.5 hover:text-ink"
    >
      <FileText aria-hidden className="size-3.5 shrink-0" />
      <span className="truncate">{p.title || t("common.untitled")}</span>
    </button>
  ));
}

const DONE_BTN =
  "flex h-10 items-center gap-2 rounded-xl bg-ok px-4 text-[14px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(21,128,61,0.35)] transition-colors hover:bg-[#166534] disabled:opacity-70";
const QUIET_BTN =
  "flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-[14px] text-ink transition-colors hover:border-line-strong disabled:opacity-70";

function NowSlide({ session, ref }: { session: Session; ref?: Ref<HTMLDivElement> }) {
  const { t } = useI18n();
  useTick();
  const paused = session.state === "paused";
  const end = endMin(session);
  const over = end !== null && nowMin() >= end;
  const worked = workedSecs(session);
  const slot = session.start && end !== null ? end - toMin(session.start) : null;
  const pausedFor = paused && session.last_run_end ? (Date.now() - new Date(session.last_run_end).getTime()) / 1000 : 0;
  const warm = paused || over;
  return (
    <Slide
      ref={ref}
      session={session}
      label={
        <>
          <span className={`size-2 rounded-full ${warm ? "bg-warn" : "vity-focus-dot bg-[#22c55e]"}`} />
          <span className={warm ? "text-warn" : "text-ok"}>
            {paused
              ? t("now.paused", { dur: clock(pausedFor) })
              : over
                ? t("now.over", { dur: formatDuration(t, (nowMin() - end!) * 60) })
                : t("now.title")}
          </span>
          {session.start && end !== null && (
            <span className="font-normal text-faint tabular-nums">
              {session.start} → {fromMin(end)}
            </span>
          )}
        </>
      }
      title={session.title}
      meta={
        <>
          <span className={`font-medium tabular-nums ${warm ? "text-warn" : "text-ok"}`} data-now-timer>
            {clock(worked)}
          </span>
          {slot !== null && slot > 0 && (
            <span
              aria-hidden
              className="relative h-1.5 w-28 overflow-hidden rounded-full bg-soft"
              title={t("now.workedOf", { worked: formatDuration(t, worked), slot: formatDuration(t, slot * 60) })}
            >
              <span
                className={`absolute inset-y-0 left-0 rounded-full transition-[width] duration-700 ${warm ? "bg-warn" : "bg-ok"}`}
                style={{ width: `${Math.min(100, (worked / 60 / slot) * 100)}%` }}
              />
            </span>
          )}
          <Notes session={session} />
        </>
      }
      actions={({ stamp, refuse, go, busy }) => (
        <>
          <button
            type="button"
            data-now-pause
            disabled={busy}
            onClick={() => go(() => (paused ? sessions.resume(session.id) : sessions.pause(session.id)))}
            className={QUIET_BTN}
          >
            {paused ? <Play className="size-3.5" fill="currentColor" /> : <Pause className="size-3.5" fill="currentColor" />}
            {paused ? t("now.resume") : t("now.pause")}
          </button>
          <button type="button" data-now-done disabled={busy} onClick={() => stamp(() => sessions.finish(session.id, true))} className={DONE_BTN}>
            <Check className="size-4" strokeWidth={2.4} />
            {t("now.done")}
          </button>
          <button
            type="button"
            data-now-stop
            disabled={busy}
            title={t("now.stopHint")}
            onClick={() => refuse(() => sessions.finish(session.id, false))}
            className="flex h-10 items-center gap-2 rounded-xl px-3 text-[14px] text-muted transition-colors hover:bg-soft hover:text-ink disabled:opacity-70"
          >
            <Square className="size-3.5" />
            {t("now.stop")}
          </button>
        </>
      )}
    />
  );
}

function NextSlide({ session, ref }: { session: Session; ref?: Ref<HTMLDivElement> }) {
  const { t } = useI18n();
  const countdown = useCountdown();
  const at = `${session.day}T${session.start}`;
  return (
    <Slide
      ref={ref}
      session={session}
      label={
        <>
          <span className="size-2 rounded-full" style={{ background: TINT[colorOf(session)].ink }} />
          <span className="text-muted">{t("card.next")}</span>
          <span className="text-faint">·</span>
          <span className="text-muted tabular-nums">{session.start}</span>
          <span className="font-normal text-faint">{countdown(at)}</span>
        </>
      }
      title={session.title}
      meta={<Notes session={session} />}
      actions={({ go, busy }) => (
        <button
          type="button"
          data-next-start
          disabled={busy}
          onClick={() => go(() => sessions.start(session.id))}
          className="flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-[14px] font-medium text-white transition-colors hover:bg-ink-hover disabled:opacity-70"
        >
          {t("card.startNow")}
          <ArrowRight className="size-4" />
        </button>
      )}
    />
  );
}

/**
 * Top of Today: the session in progress (live time worked, pause, done, stop), or
 * else the next one of the day ("start now"). Done stamps the card and slides to
 * the next one; stop shakes it, like a "no".
 */
export function NowCard({ day }: { day: Session[] }) {
  useMinuteTick();
  const now = nowMin();
  const current = day.find(isActive);
  const next = day
    .filter((s) => s.state === "planned" && s.start && endMin(s)! > now)
    .sort((a, b) => toMin(a.start!) - toMin(b.start!))[0];
  const shown = current ?? next;
  const key = shown ? `${current ? "now" : "next"}-${shown.id}` : null;

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence initial={false}>
        {key && (
          <motion.section
            key="card"
            data-now-card
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0, height: "auto", marginBottom: 0 }}
            exit={{ opacity: 0, x: -90, height: 0, marginBottom: -32 }}
            transition={{ type: "spring", stiffness: 300, damping: 32 }}
            className="relative overflow-hidden rounded-2xl border border-line bg-white"
          >
            {current && <div aria-hidden className="vity-now-glow" />}
            <div className="px-6 pt-5 pb-6">
              <AnimatePresence mode="popLayout" initial={false}>
                {current ? <NowSlide key={key} session={current} /> : next && <NextSlide key={key} session={next} />}
              </AnimatePresence>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}
