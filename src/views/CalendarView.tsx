import { useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import multiMonthPlugin from "@fullcalendar/multimonth";
import frLocale from "@fullcalendar/core/locales/fr";
import type { DatesSetArg, DayCellContentArg, EventContentArg, EventDropArg, EventInput } from "@fullcalendar/core";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { TaskDnd } from "../components/TaskDnd";
import { TaskGhost, TaskList, useOpenTask } from "../components/TaskList";
import { Button, IconButton } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { useBump, useData } from "../lib/data";
import { fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import { notes, type PageSummary } from "../lib/notes";
import { useRoute } from "../lib/route";
import { tasks, type Task } from "../lib/tasks";

/** From widest to closest: Ctrl + wheel up zooms in (to the right), down zooms out. */
const VIEWS = ["multiMonthYear", "dayGridMonth", "week", "workWeek"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, MessageKey> = {
  multiMonthYear: "calendar.viewYear",
  dayGridMonth: "calendar.viewMonth",
  week: "calendar.viewWeek",
  workWeek: "calendar.viewWorkweek",
};
const VIEW_KEY = "vity.calendarView.v3";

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

/**
 * The calendar sits small next to the day's list and grows while the pointer (or
 * focus) is on it, to pick a day or drag something. Picking a day shrinks it back.
 * `wide` drives the width; `detail` (full chips instead of dots) follows once the
 * width has settled, so chips never squeeze into a narrow grid.
 */
function useCalendarZoom() {
  const [wide, setWide] = useState(false);
  const [detail, setDetail] = useState(false);
  const timer = useRef<number>(undefined);
  const dragging = useRef(false);
  const later = (fn: () => void, ms: number) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(fn, ms);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const open = () => later(() => setWide(true), 120);
  const close = (now = false) => {
    if (dragging.current) return;
    later(
      () => {
        setDetail(false);
        setWide(false);
      },
      now ? 0 : 260,
    );
  };
  return {
    wide,
    detail,
    open,
    close,
    /** Width transition finished: show full chips when wide. */
    settled: () => setDetail(wide),
    dragStart: () => {
      dragging.current = true;
      window.clearTimeout(timer.current);
    },
    dragStop: () => {
      dragging.current = false;
    },
  };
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

type Extended = { kind: "task"; task: Task } | { kind: "page"; page: PageSummary };

/** A task and a dated note look the same: both are notes. Done ones are struck through. */
function EventChip({ arg }: { arg: EventContentArg }) {
  const ext = arg.event.extendedProps as Extended;
  const done = ext.kind === "task" ? ext.task.done : ext.page.status === "done";
  return (
    <span
      className={`flex min-w-0 items-center gap-1 px-1 text-[11px] leading-[18px] ${done ? "text-faint line-through" : "text-ink"}`}
    >
      <FileText aria-hidden className="size-3 shrink-0 text-faint" />
      <span className="truncate">{arg.event.title}</span>
    </span>
  );
}

export function CalendarView() {
  const { t, locale } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const openTask = useOpenTask();
  const today = todayIso();
  const cal = useRef<FullCalendar>(null);
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const yearFit = useYearFit(body);
  const [view, setView] = useStoredView();
  const [selected, setSelected] = useState(today);
  const [title, setTitle] = useState("");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);
  const zoom = useCalendarZoom();

  const api = () => cal.current?.getApi();

  const { data: rangeTasks } = useData(
    () => (range ? tasks.range(range.from, range.to) : Promise.resolve([])),
    [range?.from, range?.to],
  );
  const { data: rangePages } = useData(
    () => (range ? notes.due(range.from, range.to) : Promise.resolve([])),
    [range?.from, range?.to],
  );
  const { data: dayTasks } = useData(() => tasks.day(selected), [selected]);
  const { data: dayPages } = useData(() => notes.due(selected, selected), [selected]);

  const events = useMemo<EventInput[]>(
    () => [
      ...(rangeTasks ?? []).map((task) => ({
        id: `t${task.id}`,
        title: task.title,
        start: task.date,
        allDay: true,
        extendedProps: { kind: "task", task, kindOrder: 0, doneOrder: task.done ? 1 : 0, position: task.position },
      })),
      // A task's own note is already shown by the task on that day.
      ...(rangePages ?? [])
        .filter((page) => !(rangeTasks ?? []).some((x) => x.page_id === page.id && x.date === page.next_step_date))
        .map((page) => ({
        id: `p${page.id}`,
        title: page.title || t("common.untitled"),
        start: page.next_step_date!,
        allDay: true,
        extendedProps: { kind: "page", page, kindOrder: 1, doneOrder: page.status === "done" ? 1 : 0, position: 0 },
        })),
    ],
    [rangeTasks, rangePages, t],
  );

  /** Days with something planned, for the dots of the year view. */
  const busy = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const x of rangeTasks ?? []) m.set(x.date, (m.get(x.date) ?? false) || !x.done);
    for (const p of rangePages ?? []) {
      const d = p.next_step_date!;
      m.set(d, (m.get(d) ?? false) || p.status !== "done");
    }
    return m;
  }, [rangeTasks, rangePages]);

  const changeView = (next: View, date = selected) => {
    if (next === view) return;
    const motion: Motion = VIEWS.indexOf(next) > VIEWS.indexOf(view) ? "in" : "out";
    animate(motion, () => {
      api()?.changeView(next, date);
      setView(next);
    });
  };
  const viewRef = useRef(view);
  viewRef.current = view;
  const changeRef = useRef(changeView);
  changeRef.current = changeView;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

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

  const onDrop = async (arg: EventDropArg) => {
    const ext = arg.event.extendedProps as Extended;
    const date = arg.event.startStr.slice(0, 10);
    try {
      if (ext.kind === "task") await tasks.update(ext.task.id, { date });
      else await notes.updatePage(ext.page.id, { next_step_date: date });
      bump();
    } catch {
      arg.revert();
    }
  };

  const dayCell = (arg: DayCellContentArg) => {
    if (arg.view.type !== "multiMonthYear") return arg.dayNumberText;
    const iso = toIsoDay(arg.date);
    const state = busy.get(iso);
    return (
      <span className="vity-mini-day">
        {arg.date.getDate()}
        {state !== undefined && <i className={state ? "is-open" : "is-done"} />}
      </span>
    );
  };

  const selectedLabel = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(
    fromIsoDay(selected),
  );

  return (
    <div ref={root} className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-10 py-10">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="vity-cal-title font-head text-[28px] font-semibold tracking-[-0.02em] first-letter:uppercase">
          {title}
        </h1>
        <div className="ml-auto flex items-center gap-3">
          <div className="flex items-center gap-1">
            {/* Same view, another day: no animation. */}
            <Button
              onClick={() => {
                api()?.today();
                setSelected(today);
              }}
            >
              {t("calendar.today")}
            </Button>
            <IconButton label={t("calendar.prev")} onClick={() => animate("prev", () => api()?.prev())}>
              <ChevronLeft />
            </IconButton>
            <IconButton label={t("calendar.next")} onClick={() => animate("next", () => api()?.next())}>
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

      <div className="flex min-w-0 items-start gap-8">
        <div
          className="vity-cal-col shrink-0"
          data-wide={zoom.wide || undefined}
          onPointerEnter={zoom.open}
          onPointerLeave={() => zoom.close()}
          onFocus={zoom.open}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) zoom.close();
          }}
          onTransitionEnd={(e) => {
            if (e.target !== e.currentTarget || e.propertyName !== "width") return;
            zoom.settled();
            api()?.updateSize();
          }}
        >
        <div
          ref={body}
          className="vity-cal-body"
          data-cal-view={view}
          data-compact={!zoom.detail || undefined}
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
              // fixedWeekCount (6 rows) is for the month only: elsewhere it would add a week.
              week: { type: "dayGrid", duration: { weeks: 1 }, dayMaxEvents: false, fixedWeekCount: false },
              workWeek: {
                type: "dayGrid",
                duration: { weeks: 1 },
                weekends: false,
                dayMaxEvents: false,
                fixedWeekCount: false,
              },
              // Small calendar: every item is a dot, so none is hidden behind "+ more".
              dayGridMonth: { dayMaxEvents: zoom.detail ? 3 : false, fixedWeekCount: true },
              // Year: the twelve months fit on one screen, four by three.
              multiMonthYear: {
                multiMonthMaxColumns: yearFit.cols,
                multiMonthMinWidth: 1,
                showNonCurrentDates: false,
                dayHeaderFormat: { weekday: "narrow" },
              },
            }}
            events={view === "multiMonthYear" ? [] : events}
            eventOrder="kindOrder,doneOrder,position,title"
            editable
            eventDurationEditable={false}
            eventContent={(arg) => <EventChip arg={arg} />}
            eventClick={(arg) => {
              const ext = arg.event.extendedProps as Extended;
              if (ext.kind === "task") void openTask(ext.task);
              else go({ view: "page", id: ext.page.id, place: ext.page.space_id ?? "inbox" });
            }}
            eventClassNames={(arg) => {
              const ext = arg.event.extendedProps as Extended;
              const done = ext.kind === "task" ? ext.task.done : ext.page.status === "done";
              return done ? ["is-done"] : [];
            }}
            eventDrop={onDrop}
            eventDragStart={zoom.dragStart}
            eventDragStop={zoom.dragStop}
            dateClick={(arg) => {
              setSelected(toIsoDay(arg.date));
              zoom.close(true);
            }}
            dayCellContent={dayCell}
            dayCellClassNames={(arg) => (toIsoDay(arg.date) === selected ? ["vity-selected"] : [])}
            datesSet={onDatesSet}
          />
        </div>

        </div>

        <section className="flex min-w-[220px] flex-1 flex-col gap-2">
          <h2 className="px-3 font-head text-[20px] font-semibold tracking-[-0.01em] first-letter:uppercase">
            {selectedLabel}
          </h2>
          <TaskDnd overlay={(task) => <TaskGhost task={task} />}>
            <TaskList date={selected} items={dayTasks} pages={dayPages} />
          </TaskDnd>
        </section>
      </div>
      <p className="text-xs text-faint">{t("calendar.zoomHint")}</p>
    </div>
  );
}
