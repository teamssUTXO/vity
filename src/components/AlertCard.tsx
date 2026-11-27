import { useEffect, useState } from "react";
import type { ReactNode, Ref } from "react";
import { AnimatePresence, MotionConfig, motion, useAnimate } from "motion/react";
import { ArrowRight, Bell, Check, FileText, Square } from "lucide-react";
import { useI18n } from "../i18n";
import { alerts, nextTime, type Alert } from "../lib/alerts";
import { localDate, useCountdown, useMinuteTick } from "../lib/countdown";
import { useBump, useData } from "../lib/data";
import { todayIso } from "../lib/dates";
import { elapsed, focus, type FocusItem } from "../lib/focus";
import { useRoute } from "../lib/route";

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

/** One slide of the card. Done stamps it; stop shakes it "no"; then it slides away. */
function Slide({
  ref,
  nowId,
  label,
  tone,
  title,
  meta,
  actions,
}: {
  /** Given by AnimatePresence ("popLayout"): the old slide pops out while the new one comes in. */
  ref?: Ref<HTMLDivElement>;
  /** The in-progress item shown, if any. */
  nowId?: number;
  label: ReactNode;
  tone: "now" | "next";
  title: string;
  meta: ReactNode;
  actions: (run: { stamp: (work: () => Promise<unknown>) => void; refuse: (work: () => Promise<unknown>) => void; go: (work: () => Promise<unknown>) => void; busy: boolean }) => ReactNode;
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
      data-now={nowId}
      initial={{ x: 90, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: -90, opacity: 0 }}
      transition={{ type: "spring", stiffness: 380, damping: 34 }}
    >
      <div ref={scope} className="relative flex flex-col gap-4">
        <div className={`flex items-center gap-2 text-[13px] font-medium ${tone === "now" ? "text-ok" : "text-muted"}`}>
          {tone === "now" ? (
            <span className="vity-focus-dot size-2 rounded-full bg-[#22c55e]" />
          ) : (
            <Bell className="size-3.5" />
          )}
          {label}
        </div>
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

function NoteLink({ id, title }: { id: number | null; title: string | null }) {
  const { go } = useRoute();
  if (!id || !title) return null;
  return (
    <button
      type="button"
      onClick={() => go({ view: "page", id, place: "inbox" })}
      className="flex items-center gap-1.5 hover:text-ink"
    >
      <FileText className="size-3.5" />
      {title}
    </button>
  );
}

const DONE_BTN =
  "flex h-10 items-center gap-2 rounded-xl bg-ok px-4 text-[14px] font-medium text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(21,128,61,0.35)] transition-colors hover:bg-[#166534] disabled:opacity-70";
const QUIET_BTN =
  "flex h-10 items-center gap-2 rounded-xl border border-line bg-white px-4 text-[14px] text-ink transition-colors hover:border-line-strong disabled:opacity-70";

function NowSlide({ item, ref }: { item: FocusItem; ref?: Ref<HTMLDivElement> }) {
  const { t } = useI18n();
  useTick();
  return (
    <Slide
      ref={ref}
      nowId={item.alert_id}
      tone="now"
      label={t("now.title")}
      title={item.message}
      meta={
        <>
          <span className="font-medium text-ok tabular-nums" data-now-timer>
            {elapsed(item.started_at)}
          </span>
          <NoteLink id={item.page_id} title={item.page_title} />
        </>
      }
      actions={({ stamp, refuse, busy }) => (
        <>
          <button type="button" data-now-done disabled={busy} onClick={() => stamp(() => focus.close(item.alert_id, true))} className={DONE_BTN}>
            <Check className="size-4" strokeWidth={2.4} />
            {t("now.done")}
          </button>
          <button
            type="button"
            data-now-stop
            disabled={busy}
            title={t("now.stopHint")}
            onClick={() => refuse(() => focus.close(item.alert_id, false))}
            className={QUIET_BTN}
          >
            <Square className="size-3.5" />
            {t("now.stop")}
          </button>
        </>
      )}
    />
  );
}

function NextSlide({ alert, ref }: { alert: Alert; ref?: Ref<HTMLDivElement> }) {
  const { t } = useI18n();
  const countdown = useCountdown();
  const when = nextTime(alert);
  const due = alert.state === "fired" || localDate(when).getTime() <= Date.now();
  return (
    <Slide
      ref={ref}
      tone="next"
      label={
        <>
          {due ? t("alert.itsTime") : t("card.next")}
          <span className="text-faint">·</span>
          <span className="tabular-nums">{when.slice(11, 16)}</span>
          {!due && <span className="font-normal text-faint">{countdown(when)}</span>}
        </>
      }
      title={alert.message}
      meta={<NoteLink id={alert.page_id} title={alert.page_title} />}
      actions={({ stamp, go, busy }) => (
        <>
          <button
            type="button"
            data-next-start
            disabled={busy}
            onClick={() => go(() => alerts.answer(alert.id, "start", false))}
            className="flex h-10 items-center gap-2 rounded-xl bg-ink px-4 text-[14px] font-medium text-white transition-colors hover:bg-ink-hover disabled:opacity-70"
          >
            {t("card.startNow")}
            <ArrowRight className="size-4" />
          </button>
          <button type="button" data-next-done disabled={busy} onClick={() => stamp(() => alerts.answer(alert.id, "done"))} className={QUIET_BTN}>
            <Check className="size-4" />
            {t("card.already")}
          </button>
        </>
      )}
    />
  );
}

/** Another item in progress at the same time: one quiet line. */
function OtherNow({ item }: { item: FocusItem }) {
  const { t } = useI18n();
  const bump = useBump();
  useTick();
  const end = async (done: boolean) => {
    await focus.close(item.alert_id, done);
    bump();
  };
  return (
    <div data-now={item.alert_id} className="flex items-center gap-3 border-t border-line pt-3 text-[14px]">
      <span className="vity-focus-dot size-1.5 rounded-full bg-[#22c55e]" />
      <span className="min-w-0 flex-1 truncate font-medium">{item.message}</span>
      <span className="text-[13px] text-ok tabular-nums">{elapsed(item.started_at)}</span>
      <button type="button" title={t("now.done")} onClick={() => end(true)} className="grid size-7 place-items-center rounded-lg text-faint hover:bg-ok-bg hover:text-ok">
        <Check className="size-4" />
      </button>
      <button type="button" title={t("now.stopHint")} onClick={() => end(false)} className="grid size-7 place-items-center rounded-lg text-faint hover:bg-soft hover:text-ink">
        <Square className="size-3.5" />
      </button>
    </div>
  );
}

/**
 * The alert card at the top of Today: what the user started (live timer, "done",
 * "stop"), or else the next alert of the day ("start now", "already done").
 * Done stamps the card and slides to the next one; stop shakes it, like a "no".
 */
export function AlertCard() {
  useMinuteTick();
  const { data: items } = useData(focus.list, []);
  const { data: upcoming } = useData(() => alerts.list(30), []);
  if (items === undefined || upcoming === undefined) return null;
  const today = todayIso();
  const current = items[0];
  const next = upcoming.find((a) => nextTime(a).slice(0, 10) <= today);
  const key = current ? `now-${current.alert_id}` : next ? `next-${next.id}` : null;

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence initial={false}>
        {key && (
          <motion.section
            key="card"
            data-alert-card
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0, height: "auto", marginBottom: 0 }}
            exit={{ opacity: 0, x: -90, height: 0, marginBottom: -32 }}
            transition={{ type: "spring", stiffness: 300, damping: 32 }}
            className="relative overflow-hidden rounded-2xl border border-line bg-white"
          >
            {current && <div aria-hidden className="vity-now-glow" />}
            <div className="px-6 pt-5 pb-6">
              <AnimatePresence mode="popLayout" initial={false}>
                {current ? <NowSlide key={key} item={current} /> : next && <NextSlide key={key} alert={next} />}
              </AnimatePresence>
              {items.length > 1 && (
                <div className="mt-5 flex flex-col gap-3">
                  {items.slice(1).map((it) => (
                    <OtherNow key={it.alert_id} item={it} />
                  ))}
                </div>
              )}
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}

/** "Today's alerts": the alerts still to come today, in the same style as the notes planned. */
export function TodayAlerts() {
  const { t } = useI18n();
  const { go } = useRoute();
  const countdown = useCountdown();
  useMinuteTick();
  const { data: upcoming } = useData(() => alerts.list(50), []);
  const today = todayIso();
  const list = (upcoming ?? []).filter((a) => nextTime(a).slice(0, 10) <= today);
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-center gap-3">
        <h2 className="text-[13px] font-medium text-muted">{t("today.alerts")}</h2>
        <button
          type="button"
          onClick={() => go({ view: "alerts" })}
          className="ml-auto flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted hover:bg-soft hover:text-ink"
        >
          <Bell aria-hidden className="size-3.5" />
          {t("nav.alerts")}
        </button>
      </div>
      <div className="rounded-2xl border border-line p-1.5">
        {upcoming && list.length === 0 ? (
          <p className="px-3 py-2.5 text-[13px] text-faint">{t("today.noAlerts")}</p>
        ) : (
          <ul className="flex flex-col">
            {list.map((a) => {
              const when = nextTime(a);
              const open = () => (a.page_id && a.page_title ? go({ view: "page", id: a.page_id, place: "inbox" }) : go({ view: "alerts" }));
              return (
                <li
                  key={a.id}
                  role="button"
                  tabIndex={0}
                  data-today-alert={a.id}
                  onClick={open}
                  onKeyDown={(e) => e.key === "Enter" && open()}
                  className="flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-soft"
                >
                  <span className="w-11 shrink-0 font-head text-[15px] font-semibold tabular-nums">{when.slice(11, 16)}</span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="truncate font-medium">{a.message}</span>
                    {a.page_title && (
                      <span className="flex items-center gap-1 truncate text-[13px] text-muted">
                        <FileText className="size-3" />
                        {a.page_title}
                      </span>
                    )}
                  </span>
                  <span className="shrink-0 pt-0.5 text-[13px] text-faint tabular-nums">{countdown(when)}</span>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
