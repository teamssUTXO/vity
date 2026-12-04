import { useCallback, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ArrowRight, Bell, Check, Coffee, FileText, Play, Plus } from "lucide-react";
import { useI18n } from "../i18n";
import { api } from "../lib/api";
import { ALERTS_CHANGED, alerts, nextTime, type Alert } from "../lib/alerts";
import { playChime } from "../lib/chime";
import { toIsoDay, todayIso } from "../lib/dates";
import {
  SESSIONS_CHANGED,
  TINT,
  colorOf,
  LAST_MIN,
  formatDuration,
  fromMin,
  nowMin,
  sessions,
  toMin,
  workedSecs,
  type Session,
} from "../lib/sessions";

/** One short delay only, so putting things off stays the exception. */
const LATER = 5;
const EXTEND = 15;
/** Past its end by this much, a session can no longer be extended. */
const MAX_OVER = 60;
/** A session starting this soon after another one ends follows it. */
const FOLLOWS = 10;

/** The primary screen's window ("alert-0") plays the sound and takes the keyboard. */
const isPrimary = () => !isTauri() || getCurrentWindow().label === "alert-0";

/** Every call ringing, as the backend keys them: a call put off and back is new. */
const keyOf = (x: Session | Alert) => ("call_at" in x ? `s${x.id}@${x.call_at}` : `r${x.id}@${x.updated_at}`);

type Calls = { ringing: Session[]; reminders: Alert[]; day: Session[]; active: Session | null };

/** What takes the whole screen: a session's call, or an important reminder. */
const isFull = (ringing: Session[], reminders: Alert[]) => ringing.length > 0 || reminders.some((r) => r.important);

function useCalls() {
  const [calls, setCalls] = useState<Calls>({ ringing: [], reminders: [], day: [], active: null });
  const primary = useRef(isPrimary());
  const chimed = useRef(new Set<string>());
  const load = useCallback(async () => {
    const today = todayIso();
    const [ringing, reminders, day, active] = await Promise.all([
      sessions.ringing(),
      alerts.fired(),
      sessions.list(today, today),
      sessions.active(),
    ]);
    const keys = [...ringing, ...reminders].map(keyOf);
    const fresh = keys.some((k) => !chimed.current.has(k));
    for (const k of keys) chimed.current.add(k);
    // One sound for everything that rings at once, however many times this loads. Plain
    // reminders alone ring in their card: this window is hidden then.
    if (fresh && primary.current && isFull(ringing, reminders)) playChime();
    setCalls({ ringing, reminders, day, active });
  }, []);
  useEffect(() => {
    void load();
    if (!isTauri()) return;
    const offs = [listen(ALERTS_CHANGED, () => void load()), listen(SESSIONS_CHANGED, () => void load())];
    return () => {
      for (const off of offs) void off.then((f) => f());
    };
  }, [load]);
  return { calls, load, primary: primary.current };
}

const PRIMARY_BTN =
  "flex h-12 items-center gap-2 rounded-xl bg-ink px-6 text-[15px] font-medium text-white transition-colors hover:bg-ink-hover disabled:opacity-60";
const QUIET_BTN =
  "flex h-12 items-center gap-2 rounded-xl border border-line bg-white px-5 text-[15px] text-ink transition-colors hover:border-line-strong disabled:opacity-60";
const LINK =
  "rounded-md px-2 py-1 text-[13px] text-faint underline-offset-4 transition-colors hover:text-muted hover:underline disabled:opacity-60";

/** Its colour dot and title; its notes as plain words (nothing to click away to). */
function Title({ session, size = "big" }: { session: Session; size?: "big" | "small" }) {
  const { t } = useI18n();
  return (
    <div className={`flex flex-col gap-3 ${size === "big" ? "items-center" : "items-start"}`}>
      <h1
        className={`font-head leading-[1.08] font-semibold tracking-[-0.025em] break-words ${
          size === "big" ? "text-[52px]" : "text-[30px] text-left"
        }`}
      >
        {session.title}
      </h1>
      {session.pages.length > 0 && (
        <span className="flex max-w-[560px] items-center gap-1.5 text-[14px] text-muted">
          <FileText aria-hidden className="size-4 shrink-0" />
          <span className="truncate">{session.pages.map((p) => p.title || t("common.untitled")).join(", ")}</span>
        </span>
      )}
    </div>
  );
}

function Caption({ session, children }: { session?: Session; children: ReactNode }) {
  return (
    <span className="flex items-center gap-2 text-[15px] text-muted">
      {session && <span aria-hidden className="size-2 rounded-full" style={{ background: TINT[colorOf(session)].ink }} />}
      {children}
    </span>
  );
}

const slot = (s: Session) => (s.start ? `${s.start} → ${s.end}` : "");
/** "+15 min" is offered within an hour of its end, while its day has room (as the backend allows). */
const extendable = (s: Session, now: number) => s.end !== null && now < toMin(s.end) + MAX_OVER && toMin(s.end) < LAST_MIN;

/**
 * Full screen, on every screen, until answered: a session starting, ending or on a
 * long break, or an important reminder. What rings at the same moment shares the
 * screen: a session ending as the next one starts shows both, and reminders due
 * then are lines at the bottom. One sound for all of it. Enter does the main action.
 */
export function AlertOverlay() {
  const { t } = useI18n();
  const { calls, load, primary } = useCalls();
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState(false);
  const mainAction = useRef<(() => void) | null>(null);

  const act = (work: () => Promise<unknown>) => async () => {
    if (busy) return;
    setBusy(true);
    try {
      await work();
      await load();
    } finally {
      setBusy(false);
      setHint(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" && !(e.target instanceof HTMLButtonElement)) mainAction.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const now = nowMin();
  const { ringing, reminders, day, active } = calls;
  const start = ringing.find((s) => s.state === "planned");
  const ending = ringing.find((s) => s.state === "running");
  const paused = ringing.find((s) => s.state === "paused");
  const running = active && active.id !== start?.id ? active : null;
  const important = reminders.find((r) => r.important);
  const full = isFull(ringing, reminders);

  // The window opens hidden (or stays hidden between calls): drawn, it shows.
  useEffect(() => {
    if (full && isTauri()) void api.windowReady();
  }, [calls, full]);

  let body: ReactNode = null;
  let key = "";
  // Reminders not shown as the main call are lines at the bottom.
  let lines = reminders;

  if (start && running) {
    // One session ends as the next one starts: both on one screen.
    key = `t${running.id}-${start.id}`;
    const canExtend = extendable(running, now);
    const pushedTo = running.end ? Math.min(Math.max(toMin(running.end), Math.floor(now)) + EXTEND, LAST_MIN) : 0;
    const begin = act(() => sessions.start(start.id));
    mainAction.current = begin;
    body = (
      <div className="grid w-full max-w-[880px] grid-cols-[minmax(0,1fr)_1px_minmax(0,1.3fr)] items-start gap-12 text-left">
        <div className="flex flex-col gap-3 pt-2">
          <Caption session={running}>{t("call.ends")}</Caption>
          <span className="font-head text-[24px] leading-tight font-semibold text-muted line-through decoration-faint decoration-2">
            {running.title}
          </span>
          <span className="text-[15px] text-ink tabular-nums">{t("call.worked", { dur: formatDuration(t, workedSecs(running)) })}</span>
        </div>
        <div aria-hidden className="self-stretch bg-line" />
        <div className="flex flex-col gap-6">
          <Caption session={start}>
            {t("call.next")} · <span className="tabular-nums">{slot(start)}</span>
          </Caption>
          <Title session={start} size="small" />
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" autoFocus={primary} data-call-start disabled={busy} onClick={begin} className={PRIMARY_BTN}>
              {t("call.start")}
              <ArrowRight className="size-4" />
            </button>
            <button type="button" data-call-later disabled={busy} onClick={act(() => sessions.snooze(start.id, LATER))} className={QUIET_BTN}>
              {t("call.later", { n: LATER })}
            </button>
          </div>
          {canExtend && (
            <div className="flex flex-col gap-1.5">
              <button
                type="button"
                data-call-extend
                disabled={busy}
                onMouseEnter={() => setHint(true)}
                onMouseLeave={() => setHint(false)}
                onFocus={() => setHint(true)}
                onBlur={() => setHint(false)}
                onClick={act(() => sessions.extend(running.id, EXTEND))}
                className="flex w-fit items-center gap-1.5 rounded-lg px-2 py-1 text-[14px] text-muted transition-colors hover:bg-soft hover:text-ink"
              >
                <Plus className="size-3.5" />
                {t("call.extendOn", { n: EXTEND, title: running.title })}
              </button>
              <span className={`px-2 text-[13px] text-warn transition-opacity ${hint ? "opacity-100" : "opacity-0"}`} aria-live="polite">
                {start.end &&
                  (pushedTo < toMin(start.end)
                    ? t("call.shortened", { title: start.title, from: fromMin(pushedTo), to: start.end })
                    : t("call.unscheduled", { title: start.title }))}
              </span>
            </div>
          )}
        </div>
      </div>
    );
    return (
      <Screen
        body={body}
        k={key}
        lines={lines}
        act={act}
        busy={busy}
        foot={
          <button type="button" data-call-skip disabled={busy} onClick={act(() => sessions.skip(start.id))} className={LINK}>
            {t("call.notTodayFor", { title: start.title })}
          </button>
        }
      />
    );
  }

  if (start) {
    key = `s${start.id}`;
    // Right after another one ended: the break is over.
    const back = day.some(
      (s) => s.id !== start.id && (s.state === "done" || s.state === "stopped") && s.last_run_end && Date.now() - new Date(s.last_run_end).getTime() < FOLLOWS * 60_000,
    );
    const begin = act(() => sessions.start(start.id));
    mainAction.current = begin;
    body = (
      <div className="flex flex-col items-center gap-12">
        <div className="flex flex-col items-center gap-6">
          <Ring icon={back ? <Coffee className="size-5" strokeWidth={1.8} /> : <Bell className="size-5" strokeWidth={1.8} />} />
          <Caption session={start}>
            {back ? t("call.backToWork") : t("call.itsTime")}
            <span className="text-faint">·</span>
            <span className="tabular-nums">{slot(start)}</span>
          </Caption>
        </div>
        <Title session={start} />
        <div className="flex items-center gap-3">
          <button type="button" autoFocus={primary} data-call-start disabled={busy} onClick={begin} className={PRIMARY_BTN}>
            {t("call.start")}
            <ArrowRight className="size-4" />
          </button>
          <button type="button" data-call-later disabled={busy} onClick={act(() => sessions.snooze(start.id, LATER))} className={QUIET_BTN}>
            {t("call.later", { n: LATER })}
          </button>
        </div>
      </div>
    );
    return (
      <Screen
        body={body}
        k={key}
        lines={lines}
        act={act}
        busy={busy}
        foot={
          <button type="button" data-call-skip disabled={busy} onClick={act(() => sessions.skip(start.id))} className={LINK}>
            {t("call.notToday")}
          </button>
        }
      />
    );
  }

  if (ending) {
    key = `e${ending.id}`;
    const final = now >= toMin(ending.end!) + MAX_OVER;
    const stop = !ending.alert_end && !ending.extended;
    const next = day
      .filter((s) => s.state === "planned" && s.start && toMin(s.start) >= now && toMin(s.start) - now <= FOLLOWS)
      .sort((a, b) => toMin(a.start!) - toMin(b.start!))[0];
    const finish = act(() => sessions.finish(ending.id, true));
    mainAction.current = finish;
    body = (
      <div className="flex flex-col items-center gap-12">
        <div className="flex flex-col items-center gap-6">
          <Ring warm={stop || final} icon={<Check className="size-5" strokeWidth={2} />} />
          <Caption session={ending}>
            {final ? t("call.anHourOver") : stop ? t("call.timeToStop") : t("call.plannedEnd")}
            <span className="text-faint">·</span>
            <span className="tabular-nums">{t("call.worked", { dur: formatDuration(t, workedSecs(ending)) })}</span>
          </Caption>
        </div>
        <Title session={ending} />
        <div className="flex items-center gap-3">
          <button type="button" autoFocus={primary} data-call-finish disabled={busy} onClick={finish} className={PRIMARY_BTN}>
            <Check className="size-4" strokeWidth={2.4} />
            {t("call.finish")}
          </button>
          {extendable(ending, now) && (
            <button type="button" data-call-extend disabled={busy} onClick={act(() => sessions.extend(ending.id, EXTEND))} className={QUIET_BTN}>
              <Plus className="size-4" />
              {t("call.extend", { n: EXTEND })}
            </button>
          )}
        </div>
        {next && (
          <div className="flex items-center gap-3 rounded-2xl border border-line px-4 py-3 text-[14px]">
            <span aria-hidden className="size-2 rounded-full" style={{ background: TINT[colorOf(next)].ink }} />
            <span className="text-muted">{t("call.next")} · <span className="tabular-nums">{next.start}</span></span>
            <span className="max-w-[260px] truncate font-medium">{next.title}</span>
            <button
              type="button"
              data-call-start-next
              disabled={busy}
              onClick={act(() => sessions.start(next.id))}
              className="flex items-center gap-1.5 rounded-lg bg-soft px-3 py-1.5 text-[13px] font-medium hover:bg-soft-2"
            >
              <Play className="size-3" fill="currentColor" />
              {t("call.startNow")}
            </button>
          </div>
        )}
      </div>
    );
    return (
      <Screen
        body={body}
        k={key}
        lines={lines}
        act={act}
        busy={busy}
        foot={
          <button
            type="button"
            data-call-reschedule
            disabled={busy}
            onClick={act(() => {
              const d = new Date();
              d.setDate(d.getDate() + 1);
              return sessions.reschedule(ending.id, toIsoDay(d), null, null);
            })}
            className={LINK}
          >
            {t("call.tomorrow")}
          </button>
        }
      />
    );
  }

  if (paused) {
    key = `p${paused.id}`;
    const since = paused.last_run_end ? (Date.now() - new Date(paused.last_run_end).getTime()) / 1000 : 0;
    const resume = act(() => sessions.resume(paused.id));
    mainAction.current = resume;
    body = (
      <div className="flex flex-col items-center gap-12">
        <div className="flex flex-col items-center gap-6">
          <Ring warm icon={<Coffee className="size-5" strokeWidth={1.8} />} />
          <Caption session={paused}>
            {t("call.onBreakFor", { dur: formatDuration(t, since) })}
            <span className="text-faint">·</span>
            {paused.title}
          </Caption>
        </div>
        <h1 className="font-head text-[52px] leading-[1.08] font-semibold tracking-[-0.025em]">{t("call.stillOnBreak")}</h1>
        <div className="flex items-center gap-3">
          <button type="button" autoFocus={primary} data-call-resume disabled={busy} onClick={resume} className={PRIMARY_BTN}>
            <Play className="size-4" fill="currentColor" />
            {t("now.resume")}
          </button>
          <button type="button" data-call-later disabled={busy} onClick={act(() => sessions.snooze(paused.id, LATER))} className={QUIET_BTN}>
            {t("call.later", { n: LATER })}
          </button>
        </div>
      </div>
    );
    return (
      <Screen
        body={body}
        k={key}
        lines={lines}
        act={act}
        busy={busy}
        foot={
          <button type="button" data-call-finish disabled={busy} onClick={act(() => sessions.finish(paused.id, true))} className={LINK}>
            {t("call.finishIt")}
          </button>
        }
      />
    );
  }

  if (important) {
    key = `r${important.id}`;
    lines = reminders.filter((r) => r.id !== important.id);
    const done = act(() => alerts.done(important.id));
    mainAction.current = done;
    body = (
      <div className="flex flex-col items-center gap-12">
        <div className="flex flex-col items-center gap-6">
          <Ring icon={<Bell className="size-5" strokeWidth={1.8} />} />
          <Caption>
            {t("call.importantReminder")}
            <span className="text-faint">·</span>
            <span className="tabular-nums">{nextTime(important).slice(11, 16)}</span>
          </Caption>
        </div>
        <div className="flex flex-col items-center gap-3">
          <h1 className="font-head text-[52px] leading-[1.08] font-semibold tracking-[-0.025em] break-words">{important.message}</h1>
          {important.page_title && (
            <span className="flex items-center gap-1.5 text-[14px] text-muted">
              <FileText aria-hidden className="size-4" />
              {important.page_title}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3">
          <button type="button" autoFocus={primary} data-call-done disabled={busy} onClick={done} className={PRIMARY_BTN}>
            <Check className="size-4" strokeWidth={2.4} />
            {t("call.done")}
          </button>
          <button type="button" data-call-later disabled={busy} onClick={act(() => alerts.snooze(important.id, LATER))} className={QUIET_BTN}>
            {t("call.later", { n: LATER })}
          </button>
        </div>
      </div>
    );
    return <Screen body={body} k={key} lines={lines} act={act} busy={busy} />;
  }

  mainAction.current = null;
  // Nothing takes the screen: the window is hidden, or plain reminders' card takes over.
  return null;
}

function Ring({ icon, warm = false }: { icon: ReactNode; warm?: boolean }) {
  return (
    <span className={`vity-alert-ring grid size-12 place-items-center rounded-full text-white ${warm ? "bg-warn" : "bg-ink"}`}>
      {icon}
    </span>
  );
}

/** The plain white screen; dots come in from the edges and fade toward the text. */
function Screen({
  body,
  k,
  lines,
  act,
  busy,
  foot,
}: {
  body: ReactNode;
  k: string;
  lines: Alert[];
  act: (work: () => Promise<unknown>) => () => Promise<void>;
  busy: boolean;
  foot?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="relative isolate flex h-full flex-col items-center justify-center overflow-hidden bg-white px-10 select-none">
      <div aria-hidden className="vity-alert-dots" />
      {body && (
        <div key={k} data-call={k} className="vity-alert-in flex w-full flex-col items-center text-center">
          {body}
        </div>
      )}
      {lines.length > 0 && (
        <ul className="vity-alert-in mt-14 flex w-full max-w-[620px] flex-col border-t border-line pt-3">
          {lines.map((r) => (
            <li key={r.id} data-call-line={r.id} className="flex items-center gap-3 px-1 py-1.5 text-[14px]">
              <Bell aria-hidden className="size-3.5 shrink-0 text-muted" />
              <span className="shrink-0 text-muted tabular-nums">{nextTime(r).slice(11, 16)}</span>
              <span className="min-w-0 flex-1 truncate font-medium">{r.message}</span>
              <button type="button" disabled={busy} onClick={act(() => alerts.snooze(r.id, LATER))} className="rounded-md px-2 py-1 text-[13px] text-faint hover:bg-soft hover:text-ink">
                {t("call.later", { n: LATER })}
              </button>
              <button
                type="button"
                data-call-line-done
                disabled={busy}
                onClick={act(() => alerts.done(r.id))}
                className="flex items-center gap-1 rounded-md bg-soft px-2.5 py-1 text-[13px] font-medium hover:bg-soft-2"
              >
                <Check className="size-3.5" />
                {t("call.done")}
              </button>
            </li>
          ))}
        </ul>
      )}
      {foot && <div className="absolute bottom-8 left-1/2 -translate-x-1/2">{foot}</div>}
    </div>
  );
}
