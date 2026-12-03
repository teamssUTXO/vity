import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import multiMonthPlugin from "@fullcalendar/multimonth";
import frLocale from "@fullcalendar/core/locales/fr";
import type { DatesSetArg, DayCellContentArg, EventContentArg, EventInput } from "@fullcalendar/core";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { WeekAgenda } from "../components/DayAgenda";
import { SessionEditor, newInput, type EditorOpen, type Slot } from "../components/SessionEditor";
import { SessionList } from "../components/SessionList";
import { Button, IconButton } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { useBump, useData } from "../lib/data";
import { ariaKeys, useShortcuts, withKeys, type ShortcutId } from "../lib/shortcuts";
import { fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import {
  TINT,
  canMove,
  colorOf,
  endMin,
  formatDuration,
  fromMin,
  inputOf,
  isActive,
  moveSession,
  sessions,
  toMin,
  workedSecs,
  type Session,
  type SessionInput,
} from "../lib/sessions";

/** From widest to closest: Ctrl + wheel up zooms in (to the right), down zooms out. */
const VIEWS = ["multiMonthYear", "dayGridMonth", "week"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, MessageKey> = {
  multiMonthYear: "calendar.viewYear",
  dayGridMonth: "calendar.viewMonth",
  week: "calendar.viewWeek",
};
const VIEW_KEY = "vity.calendarView.v4";
const VIEW_SHORTCUT: Record<View, ShortcutId> = { multiMonthYear: "calYear", dayGridMonth: "calMonth", week: "calWeek" };

/** The seven days (Monday first) of the week holding `day`. */
function weekOf(day: string) {
  const d = fromIsoDay(day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d);
    x.setDate(d.getDate() + i);
    return toIsoDay(x);
  });
}

const shiftDays = (day: string, n: number) => {
  const d = fromIsoDay(day);
  d.setDate(d.getDate() + n);
  return toIsoDay(d);
};

type Motion = "in" | "out" | "next" | "prev";

/**
 * Runs a calendar change inside a View Transition, so the old and new views animate
 * into each other. The direction picks the animation (see styles.css).
 */
let running: ViewTransition | null = null;

function animate(motion: Motion, change: () => void) {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // A hidden window paints nothing to animate; just apply the change.
  if (!document.startViewTransition || reduced || document.visibilityState !== "visible") return change();
  // A quick second click finishes the running animation instead of queueing behind it.
  running?.skipTransition();
  const root = document.documentElement;
  root.dataset.vt = motion;
  const t = document.startViewTransition(async () => {
    change();
    // FullCalendar re-renders right after; a short timer (not an animation frame,
    // which an occluded window never gets) lets the "new" snapshot show the new view.
    await new Promise((r) => setTimeout(r, 30));
  });
  running = t;
  t.finished
    .catch(() => {})
    .finally(() => {
      if (running === t) {
        running = null;
        delete root.dataset.vt;
      }
    });
  t.ready.catch(() => {});
  t.updateCallbackDone.catch(() => {});
}

/**
 * Year view sizing: picks 2, 3 or 4 columns and a row height so the twelve months
 * fit in the visible space, with the biggest day cells possible.
 */
const MONTH_CHROME = 54; // title, weekday letters and padding of one mini month
const YEAR_PAD = 20; // padding and border around the months

function fitYear(width: number, height: number) {
  let best = { cols: 4, row: 12, cell: 0 };
  for (const cols of [4, 3, 2]) {
    const cellW = (width - YEAR_PAD) / cols / 7 - 2;
    const row = ((height - YEAR_PAD) / (12 / cols) - MONTH_CHROME) / 6;
    const cell = Math.min(cellW, row);
    if (cell > best.cell) best = { cols, row: Math.max(12, Math.min(28, Math.floor(row))), cell };
  }
  return { cols: best.cols, row: best.row };
}

function useYearFit(body: React.RefObject<HTMLDivElement | null>) {
  const [fit, setFit] = useState({ cols: 4, row: 22 });
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => {
      const scroller = el.closest("main");
      const top = el.getBoundingClientRect().top + (scroller?.scrollTop ?? 0);
      const next = fitYear(el.clientWidth, window.innerHeight - top - 16);
      setFit((f) => (f.cols === next.cols && f.row === next.row ? f : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [body]);
  return fit;
}

function useStoredView() {
  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY) as View | null;
      return v && VIEWS.includes(v) ? v : "dayGridMonth";
    } catch {
      return "dayGridMonth";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      // Not remembered: the calendar opens on the month next time.
    }
  }, [view]);
  return [view, setView] as const;
}

export function CalendarView() {
  const { t, locale, intl } = useI18n();
  const bump = useBump();
  const today = todayIso();
  const cal = useRef<FullCalendar>(null);
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const yearFit = useYearFit(body);
  const [view, setView] = useStoredView();
  const [selected, setSelected] = useState(today);
  const [title, setTitle] = useState("");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);

  const api = () => cal.current?.getApi();

  const [editor, setEditor] = useState<(EditorOpen & { n: number }) | null>(null);
  /** A slot picked on the week while the editor is open. */
  const [slot, setSlot] = useState<Slot | null>(null);
  const edit = (o: EditorOpen) => {
    setSlot(null);
    setEditor((e) => ({ ...o, n: (e?.n ?? 0) + 1 }));
  };
  /** What the editor holds, as typed: the week draws it where it would go. */
  const [draft, setDraft] = useState<SessionInput | null>(null);
  const close = useCallback(() => {
    setEditor(null);
    setDraft(null);
  }, []);
  /**
   * Plans on a day (at these times): a new session, or, with the editor open, the
   * one it holds moves there. A day alone keeps the times it has.
   */
  const plan = (day: string, start?: string, end?: string) =>
    editor
      ? setSlot((x) => ({ day, start, end, n: (x?.n ?? 0) + 1 }))
      : edit({ input: newInput(day, start ?? null, end ?? null), pages: [] });

  const { data: rangeSessions } = useData(
    () => (range ? sessions.list(range.from, range.to) : Promise.resolve([])),
    [range?.from, range?.to],
  );
  const { data: daySessions } = useData(() => sessions.list(selected, selected), [selected]);
  const week = weekOf(selected);
  const { data: weekSessions } = useData(
    () => (view === "week" ? sessions.list(week[0], week[6]) : Promise.resolve([])),
    [view, week[0]],
  );

  /** Per day: how many sessions there are, and how many are still to do. Skipped ones don't count. */
  const counts = useMemo(() => {
    const m = new Map<string, { open: number; total: number }>();
    for (const s of rangeSessions ?? []) {
      if (s.state === "skipped") continue;
      const c = m.get(s.day) ?? { open: 0, total: 0 };
      c.total += 1;
      if (s.state === "planned" || s.state === "running" || s.state === "paused") c.open += 1;
      m.set(s.day, c);
    }
    return m;
  }, [rangeSessions]);
  const open = (s: Session) => edit({ session: s, input: inputOf(s), pages: s.pages });

  /** The month shows each day's sessions, those at no set time first, then by the hour. */
  const events = useMemo<EventInput[]>(
    () =>
      (rangeSessions ?? [])
        .filter((s) => s.state !== "skipped")
        .map((s) => ({
          id: String(s.id),
          title: s.title,
          start: s.start ? `${s.day}T${s.start}` : s.day,
          allDay: !s.start,
          // Dragged to another day: only one not yet under way or over.
          startEditable: canMove(s),
          extendedProps: { session: s },
        })),
    [rangeSessions],
  );

  const changeView = (next: View, date = selected) => {
    if (next === view) return;
    const motion: Motion = VIEWS.indexOf(next) > VIEWS.indexOf(view) ? "in" : "out";
    animate(motion, () => {
      // The week is ours; the month and the year are FullCalendar's (mounted back with the view).
      if (next !== "week") api()?.changeView(next, date);
      setView(next);
    });
  };
  const planRef = useRef(plan);
  planRef.current = plan;
  const viewRef = useRef(view);
  viewRef.current = view;
  const changeRef = useRef(changeView);
  changeRef.current = changeView;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  /** The day being planned in the editor is the day shown, in the month on screen. */
  const follow = (d: SessionInput) => {
    setDraft(d);
    if (d.day === selectedRef.current) return;
    setSelected(d.day);
    if (range && (d.day < range.from || d.day > range.to)) api()?.gotoDate(d.day);
  };

  // Month: a double click on a day plans a session there.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onDouble = (e: MouseEvent) => {
      const at = e.target as Element;
      if (at.closest(".fc-event, .fc-more-link, .fc-multimonth")) return;
      const date = at.closest<HTMLElement>(".fc-daygrid-day[data-date]:not(.fc-day-disabled)")?.dataset.date;
      if (date) planRef.current(date);
    };
    el.addEventListener("dblclick", onDouble);
    return () => el.removeEventListener("dblclick", onDouble);
  }, []);

  // Ctrl + wheel zooms between views instead of zooming the whole window.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let acc = 0;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const now = performance.now();
      if (now - last < 320) return;
      acc += e.deltaY;
      if (Math.abs(acc) < 40) return;
      const i = VIEWS.indexOf(viewRef.current) + (acc < 0 ? 1 : -1);
      acc = 0;
      last = now;
      if (i >= 0 && i < VIEWS.length) changeRef.current(VIEWS[i]);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Year: a month's name opens that month.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const title = (e.target as Element).closest(".fc-multimonth-title");
      const first = title?.closest(".fc-multimonth-month")?.querySelector<HTMLElement>("td[data-date]:not(.fc-day-disabled)");
      const date = first?.dataset.date;
      if (!date) return;
      if (selectedRef.current.slice(0, 7) !== date.slice(0, 7)) setSelected(date);
      changeRef.current("dayGridMonth", selectedRef.current.slice(0, 7) === date.slice(0, 7) ? selectedRef.current : date);
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, []);

  const onDatesSet = (arg: DatesSetArg) => {
    setTitle(arg.view.title);
    const end = new Date(arg.end);
    end.setDate(end.getDate() - 1); // FullCalendar's end is exclusive.
    const next = { from: toIsoDay(arg.start), to: toIsoDay(end) };
    setRange((r) => (r && r.from === next.from && r.to === next.to ? r : next));
  };

  /**
   * Day cell: its number. In the year, on its corner, how many sessions it has
   * (those still to do, or all of them once done: then grey); the month shows them.
   */
  const dayCell = (arg: DayCellContentArg) => {
    if (arg.view.type !== "multiMonthYear") {
      const day = toIsoDay(arg.date);
      return (
        <>
          <span className="vity-day-num">{arg.date.getDate()}</span>
          {/* Keyboards plan with N, on the day picked: no stop in every cell. */}
          <button
            type="button"
            tabIndex={-1}
            data-cal-add={day}
            aria-label={t("calendar.addOn", { day: dayLabel(day) })}
            title={t("calendar.addOn", { day: dayLabel(day) })}
            onClick={() => edit({ input: newInput(day), pages: [] })}
            className="vity-day-add"
          >
            <Plus aria-hidden className="size-3.5" />
          </button>
        </>
      );
    }
    const c = counts.get(toIsoDay(arg.date));
    return (
      <span className="vity-mini-day">
        {arg.date.getDate()}
        {c && (
          <i className={`vity-day-mark ${c.open ? "" : "is-done"}`} aria-hidden>
            {c.open || c.total}
          </i>
        )}
      </span>
    );
  };
  /** A session in the month: its colour, its time, its title; faded once over. */
  const chip = (arg: EventContentArg) => {
    const s = arg.event.extendedProps.session as Session;
    const over = s.state === "done" || s.state === "stopped" || s.state === "missed";
    return (
      <span
        data-cal-chip={s.id}
        title={s.title}
        className={`vity-chip ${over ? "is-over" : ""} ${s.state === "done" ? "is-done" : ""}`}
        style={{ "--chip": TINT[colorOf(s)].ink, "--chip-bg": TINT[colorOf(s)].bg } as React.CSSProperties}
      >
        {s.start && <span className="vity-chip-time">{s.start}</span>}
        <span className="vity-chip-title">{s.title}</span>
        {s.start && <span className="sr-only">{`, ${s.start} – ${fromMin(endMin(s)!)}`}</span>}
      </span>
    );
  };

  function dayLabel(day: string) {
    return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(day));
  }
  const selectedLabel = dayLabel(selected);
  const dayList = daySessions ?? [];
  const dayCount = dayList.filter((s) => s.state !== "skipped").length;
  const dayWorked = dayList.reduce((sum, s) => sum + workedSecs(s), 0);
  const weekTitle = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).formatRange(
    fromIsoDay(week[0]),
    fromIsoDay(week[6]),
  );
  const goToday = () => {
    api()?.today();
    setSelected(today);
  };
  useShortcuts({
    calToday: goToday,
    calPrev: () => move(-1),
    calNext: () => move(1),
    calYear: () => changeView("multiMonthYear"),
    calMonth: () => changeView("dayGridMonth"),
    calWeek: () => changeView("week"),
    // A new session on the day picked.
    add: () => edit({ input: newInput(selected), pages: [] }),
  });
  const move = (dir: 1 | -1) =>
    animate(dir > 0 ? "next" : "prev", () => (view === "week" ? setSelected(shiftDays(selected, 7 * dir)) : dir > 0 ? api()?.next() : api()?.prev()));
  /** The session whose times the editor takes; a started one keeps its own, changed on the week. */
  const held = editor?.session && !isActive(editor.session) ? editor.session.id : undefined;
  const ghost =
    draft?.start && draft.end ? { day: draft.day, start: toMin(draft.start), end: toMin(draft.end), title: draft.title, id: held } : null;
  // Moved or resized on the week; only a session that can move changes day.
  const save = (s: Session, start: string, end: string, day: string) =>
    sessions.update(s.id, { ...inputOf(s), day, start, end }).finally(bump);

  return (
    <div ref={root} className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-10 py-10">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="vity-cal-title font-head text-[28px] font-semibold tracking-[-0.02em] first-letter:uppercase">
          {view === "week" ? weekTitle : title}
        </h1>
        <div className="ml-auto flex items-center gap-3">
          <Button
            variant="primary"
            data-cal-new
            title={withKeys(t("session.new"), "add")}
            aria-keyshortcuts={ariaKeys("add")}
            onClick={() => edit({ input: newInput(selected), pages: [] })}
          >
            <Plus aria-hidden className="size-[14px]" />
            {t("session.new")}
          </Button>
          <div className="flex items-center gap-1">
            {/* Same view, another day: no animation. */}
            <Button data-cal-today title={withKeys(t("calendar.today"), "calToday")} aria-keyshortcuts={ariaKeys("calToday")} onClick={goToday}>
              {t("calendar.today")}
            </Button>
            <IconButton
              label={t("calendar.prev")}
              title={withKeys(t("calendar.prev"), "calPrev")}
              aria-keyshortcuts={ariaKeys("calPrev")}
              onClick={() => move(-1)}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              label={t("calendar.next")}
              title={withKeys(t("calendar.next"), "calNext")}
              aria-keyshortcuts={ariaKeys("calNext")}
              onClick={() => move(1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
          <div
            role="radiogroup"
            aria-label={t("calendar.views")}
            title={t("calendar.zoomHint")}
            className="flex gap-0.5 rounded-lg bg-soft p-0.5"
          >
            {VIEWS.map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={view === v}
                data-view={v}
                title={withKeys(t(VIEW_LABEL[v]), VIEW_SHORTCUT[v])}
                aria-keyshortcuts={ariaKeys(VIEW_SHORTCUT[v])}
                onClick={() => changeView(v)}
                className={`rounded-md px-2.5 py-1 text-[13px] transition-colors ${
                  view === v ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
                }`}
              >
                {t(VIEW_LABEL[v])}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-start gap-8">
        <div className="vity-cal-col">
          {view === "week" ? (
            <div className="vity-cal-body" data-cal-view="week">
              <WeekAgenda
                days={week}
                today={today}
                list={weekSessions ?? []}
                ready={weekSessions !== undefined}
                intl={intl}
                onPickDay={(d) => {
                  setSelected(d);
                  changeView("dayGridMonth", d);
                }}
                onOpenUntimed={open}
                // With the editor open, a slot picked on the week moves what it edits.
                onCreate={(day, start, end) => plan(day, start, end)}
                onAddUntimed={(day) => plan(day)}
                onOpen={open}
                ghost={ghost}
                // The session open in the editor takes its new day and times there, saved with the rest.
                onChange={(s, start, end, day) => (s.id === held ? plan(day, start, end) : save(s, start, end, day))}
              />
            </div>
          ) : (
            <div
              ref={body}
              // A day picked with the editor open is where it plans.
              data-keeps-editor
              className="vity-cal-body"
              data-cal-view={view}
              style={{ "--vity-year-row": `${yearFit.row}px` } as React.CSSProperties}
            >
              <FullCalendar
                ref={cal}
                plugins={[dayGridPlugin, interactionPlugin, multiMonthPlugin]}
                initialView={view}
                initialDate={selected}
                headerToolbar={false}
                locale={locale === "fr" ? frLocale : "en"}
                firstDay={1}
                height="auto"
                views={{
                  dayGridMonth: { fixedWeekCount: true },
                  // Year: the twelve months fit on one screen, four by three.
                  multiMonthYear: {
                    multiMonthMaxColumns: yearFit.cols,
                    multiMonthMinWidth: 1,
                    showNonCurrentDates: false,
                    dayHeaderFormat: { weekday: "narrow" },
                  },
                }}
                dateClick={(arg) => {
                  const day = toIsoDay(arg.date);
                  setSelected(day);
                  if (editor && arg.view.type === "dayGridMonth") plan(day);
                }}
                events={view === "dayGridMonth" ? events : []}
                eventContent={chip}
                eventDidMount={(arg) => arg.el.setAttribute("role", "button")}
                eventOrder="start,title"
                eventDurationEditable={false}
                eventDrop={(arg) => {
                  const s = arg.event.extendedProps.session as Session;
                  const day = toIsoDay(arg.event.start!);
                  setSelected(day);
                  moveSession(s, day, s.start, s.end)
                    .catch((e) => {
                      console.warn("[vity] session", e);
                      arg.revert();
                    })
                    .finally(bump);
                }}
                dayMaxEvents={3}
                // A session opens in the editor; "+ n more" picks its day, listed beside.
                eventClick={(arg) => {
                  const s = arg.event.extendedProps.session as Session;
                  setSelected(s.day);
                  open(s);
                }}
                moreLinkClick={(arg) => {
                  setSelected(toIsoDay(arg.date));
                  return "none" as never;
                }}
                moreLinkContent={(arg) => t("calendar.more", { count: arg.num })}
                dayCellContent={dayCell}
                dayCellClassNames={(arg) => (toIsoDay(arg.date) === selected ? ["vity-selected"] : [])}
                // Every day (of the shown period) accepts day items dragged from the list.
                dayCellDidMount={(arg) => {
                  if (!arg.isDisabled) arg.el.dataset.dropDate = toIsoDay(arg.date);
                }}
                datesSet={onDatesSet}
              />
            </div>
          )}
        </div>

        {/* The day, beside the month (under it when narrow); the editor takes its place, beside the week too. */}
        {(editor || view !== "week") && (
          <section className="vity-cal-side">
            {editor ? (
              <div className={`w-full ${view === "week" ? "h-[clamp(420px,72vh,820px)]" : "h-[560px]"}`}>
                <SessionEditor key={editor.n} docked open={editor} slot={slot} onDraft={follow} onClose={close} />
              </div>
            ) : (
              <div className="flex w-full flex-col gap-2" data-cal-day>
                <h2 className="px-3 font-head text-[20px] font-semibold tracking-[-0.01em] first-letter:uppercase">
                  {selectedLabel}
                </h2>
                {dayCount > 0 && (
                  <p data-cal-recap className="px-3 text-[13px] text-muted">
                    {dayWorked >= 60
                      ? t("calendar.recapWorked", { count: dayCount, time: formatDuration(t, dayWorked) })
                      : t(dayCount === 1 ? "calendar.recapOne" : "calendar.recap", { count: dayCount })}
                  </p>
                )}
                <SessionList day={selected} list={dayList} onOpen={open} />
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
