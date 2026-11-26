import { useEffect, useRef, useState } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { chipDragId, dayDropId, TaskDnd, type DayDropData, type TaskDragData } from "../components/TaskDnd";
import { TaskGhost, TaskList, TaskProgress } from "../components/TaskList";
import { Button, IconButton } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { useData } from "../lib/data";
import { fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import { tasks, type Task } from "../lib/tasks";

/** From widest to closest: Ctrl + wheel up zooms in (to the right), down zooms out. */
const VIEWS = ["year", "month", "week", "workweek"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, MessageKey> = {
  year: "calendar.viewYear",
  month: "calendar.viewMonth",
  week: "calendar.viewWeek",
  workweek: "calendar.viewWorkweek",
};
const VIEW_KEY = "vity.calendarView";
const MAX_IN_CELL = 3;

const addDays = (d: Date, n: number) => {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
};
/** Monday of the week that contains `d`. */
const weekStart = (d: Date) => addDays(d, -((d.getDay() + 6) % 7));
const sameMonth = (a: Date, b: Date) => a.getMonth() === b.getMonth() && a.getFullYear() === b.getFullYear();

/** The 42 days (6 weeks, Monday first) shown for the month that contains `d`. */
function monthGrid(d: Date) {
  const start = weekStart(new Date(d.getFullYear(), d.getMonth(), 1, 12));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** The days a view covers, and the first and last ones to load tasks for. */
function rangeOf(view: View, anchor: Date) {
  if (view === "year") {
    const y = anchor.getFullYear();
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  if (view === "month") {
    const days = monthGrid(anchor);
    return { from: toIsoDay(days[0]), to: toIsoDay(days[41]) };
  }
  const start = weekStart(anchor);
  return { from: toIsoDay(start), to: toIsoDay(addDays(start, view === "week" ? 6 : 4)) };
}

function useCalendarView() {
  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY) as View | null;
      return v && VIEWS.includes(v) ? v : "month";
    } catch {
      return "month";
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

/** A task inside a day: drag it to another day. */
function Chip({ task, dim, wrap }: { task: Task; dim?: boolean; wrap?: boolean }) {
  const data: TaskDragData = { task };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: chipDragId(task.id), data });
  return (
    <span
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="button"
      aria-roledescription="draggable task"
      className={`cursor-grab rounded px-1 text-[11px] leading-[18px] ${wrap ? "line-clamp-2 py-0.5" : "truncate"} ${
        isDragging ? "opacity-40" : ""
      } ${
        task.done
          ? "text-faint line-through"
          : dim
            ? "text-muted"
            : "bg-white text-ink shadow-[0_0_0_1px_var(--color-line)]"
      }`}
    >
      {task.title}
    </span>
  );
}

/** Shared behaviour of every day box: drop target, select on click, accessible name. */
function useDay(day: Date, onSelect: () => void) {
  const { t, intl } = useI18n();
  const iso = toIsoDay(day);
  const drop: DayDropData = { day: iso };
  const { setNodeRef, isOver } = useDroppable({ id: dayDropId(iso), data: drop });
  const label = new Intl.DateTimeFormat(intl, { weekday: "long", day: "numeric", month: "long" }).format(day);
  const cover = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
      aria-label={t("calendar.openDay", { day: label })}
      className="absolute inset-0 z-0"
    />
  );
  return { iso, setNodeRef, isOver, cover };
}

type DayProps = {
  day: Date;
  isToday: boolean;
  selected: boolean;
  items: Task[];
  onSelect: () => void;
};

function MonthCell({ day, isToday, selected, items, onSelect, inMonth }: DayProps & { inMonth: boolean }) {
  const { t } = useI18n();
  const { iso, setNodeRef, isOver, cover } = useDay(day, onSelect);
  return (
    <div
      ref={setNodeRef}
      data-day={iso}
      onClick={onSelect}
      aria-current={selected ? "date" : undefined}
      className={`relative flex min-h-[92px] min-w-0 cursor-pointer flex-col gap-1 border-line p-1.5 transition-colors [&:not(:nth-child(7n))]:border-r [&:nth-child(n+8)]:border-t ${
        isOver ? "bg-info-bg" : selected ? "bg-soft" : "hover:bg-side"
      }`}
    >
      {cover}
      <span
        className={`pointer-events-none relative grid size-6 place-items-center rounded-full text-xs tabular-nums ${
          isToday ? "bg-ink font-semibold text-white" : inMonth ? "text-ink" : "text-faint"
        }`}
      >
        {day.getDate()}
      </span>
      <span className="relative flex min-w-0 flex-col gap-0.5">
        {items.slice(0, MAX_IN_CELL).map((task) => (
          <Chip key={task.id} task={task} dim={!inMonth} />
        ))}
        {items.length > MAX_IN_CELL && (
          <span className="pointer-events-none px-1 text-[11px] text-faint">
            {t("calendar.more", { count: items.length - MAX_IN_CELL })}
          </span>
        )}
      </span>
    </div>
  );
}

function MonthView({ anchor, ...p }: { anchor: Date } & GridProps) {
  const { intl } = useI18n();
  const days = monthGrid(anchor);
  return (
    <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-line">
      <div className="grid grid-cols-7 border-b border-line bg-side">
        {days.slice(0, 7).map((d) => (
          <span key={d.getDay()} className="px-2 py-1.5 text-xs text-faint first-letter:uppercase">
            {new Intl.DateTimeFormat(intl, { weekday: "short" }).format(d)}
          </span>
        ))}
      </div>
      <div className="grid grid-cols-7">
        {days.map((d) => {
          const iso = toIsoDay(d);
          return (
            <MonthCell
              key={iso}
              day={d}
              inMonth={sameMonth(d, anchor)}
              isToday={iso === p.today}
              selected={iso === p.selected}
              items={p.byDay.get(iso) ?? []}
              onSelect={() => p.onSelect(d)}
            />
          );
        })}
      </div>
    </div>
  );
}

function WeekColumn({ day, isToday, selected, items, onSelect }: DayProps) {
  const { intl } = useI18n();
  const { iso, setNodeRef, isOver, cover } = useDay(day, onSelect);
  return (
    <div
      ref={setNodeRef}
      data-day={iso}
      onClick={onSelect}
      aria-current={selected ? "date" : undefined}
      className={`relative flex min-h-[460px] min-w-0 cursor-pointer flex-col border-line transition-colors [&:not(:last-child)]:border-r ${
        isOver ? "bg-info-bg" : selected ? "bg-soft" : "hover:bg-side"
      }`}
    >
      {cover}
      <div className="pointer-events-none relative flex items-center gap-2 border-b border-line px-2.5 py-2">
        <span className="text-xs text-faint first-letter:uppercase">
          {new Intl.DateTimeFormat(intl, { weekday: "short" }).format(day)}
        </span>
        <span
          className={`grid size-6 place-items-center rounded-full text-[13px] tabular-nums ${
            isToday ? "bg-ink font-semibold text-white" : "text-ink"
          }`}
        >
          {day.getDate()}
        </span>
      </div>
      <div className="relative flex min-w-0 flex-col gap-1 p-1.5">
        {items.map((task) => (
          <Chip key={task.id} task={task} wrap />
        ))}
      </div>
    </div>
  );
}

function WeekView({ anchor, days: count, ...p }: { anchor: Date; days: 5 | 7 } & GridProps) {
  const start = weekStart(anchor);
  const days = Array.from({ length: count }, (_, i) => addDays(start, i));
  return (
    <div
      className="grid min-w-0 flex-1 overflow-hidden rounded-2xl border border-line"
      style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
    >
      {days.map((d) => {
        const iso = toIsoDay(d);
        return (
          <WeekColumn
            key={iso}
            day={d}
            isToday={iso === p.today}
            selected={iso === p.selected}
            items={p.byDay.get(iso) ?? []}
            onSelect={() => p.onSelect(d)}
          />
        );
      })}
    </div>
  );
}

function MiniDay({ day, isToday, selected, items, onSelect }: DayProps) {
  const { iso, setNodeRef, isOver, cover } = useDay(day, onSelect);
  const open = items.filter((x) => !x.done).length;
  return (
    <div
      ref={setNodeRef}
      data-day={iso}
      aria-current={selected ? "date" : undefined}
      className={`relative grid h-8 place-items-center rounded-md text-xs tabular-nums transition-colors ${
        isOver ? "bg-info-bg" : selected ? "bg-soft-2" : "hover:bg-soft"
      }`}
    >
      {cover}
      <span
        className={`pointer-events-none relative grid size-6 place-items-center rounded-full ${
          isToday ? "bg-ink font-semibold text-white" : items.length ? "font-semibold text-ink" : "text-muted"
        }`}
      >
        {day.getDate()}
      </span>
      {items.length > 0 && (
        <span
          aria-hidden
          className={`pointer-events-none absolute bottom-0.5 size-1 rounded-full ${open ? "bg-ink" : "bg-faint"}`}
        />
      )}
    </div>
  );
}

function YearView({ anchor, onOpenMonth, ...p }: { anchor: Date; onOpenMonth: (m: Date) => void } & GridProps) {
  const { intl } = useI18n();
  const months = Array.from({ length: 12 }, (_, m) => new Date(anchor.getFullYear(), m, 1, 12));
  const weekdays = monthGrid(months[0]).slice(0, 7);
  return (
    <div className="grid min-w-0 flex-1 grid-cols-2 gap-x-6 gap-y-5 lg:grid-cols-3">
      {months.map((m) => (
        <section key={m.getMonth()} className="flex min-w-0 flex-col gap-1">
          <button
            type="button"
            onClick={() => onOpenMonth(m)}
            className="w-fit rounded-md px-1.5 py-0.5 text-left font-head text-[15px] font-semibold first-letter:uppercase hover:bg-soft"
          >
            {new Intl.DateTimeFormat(intl, { month: "long" }).format(m)}
          </button>
          <div className="grid grid-cols-7">
            {weekdays.map((d) => (
              <span key={d.getDay()} className="text-center text-[10px] text-faint uppercase">
                {new Intl.DateTimeFormat(intl, { weekday: "narrow" }).format(d)}
              </span>
            ))}
            {monthGrid(m).map((d) => {
              const iso = toIsoDay(d);
              if (!sameMonth(d, m)) return <span key={iso} aria-hidden />;
              return (
                <MiniDay
                  key={iso}
                  day={d}
                  isToday={iso === p.today}
                  selected={iso === p.selected}
                  items={p.byDay.get(iso) ?? []}
                  onSelect={() => p.onSelect(d)}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

type GridProps = {
  today: string;
  selected: string;
  byDay: Map<string, Task[]>;
  onSelect: (d: Date) => void;
};

export function CalendarView() {
  const { t, intl } = useI18n();
  const today = todayIso();
  const [view, setView] = useCalendarView();
  const [anchor, setAnchor] = useState(() => fromIsoDay(today));
  const [selected, setSelected] = useState(today);
  const root = useRef<HTMLDivElement>(null);
  const selectedRef = useRef(selected);
  selectedRef.current = selected;

  /** Switches view; by default the selected day stays in sight. */
  const changeView = (v: View, at?: Date) => {
    setView(v);
    setAnchor(at ?? fromIsoDay(selectedRef.current));
  };

  const { from, to } = rangeOf(view, anchor);
  const { data: all } = useData(() => tasks.range(from, to), [from, to]);
  const byDay = new Map<string, Task[]>();
  for (const task of all ?? []) byDay.set(task.date, [...(byDay.get(task.date) ?? []), task]);
  const { data: dayTasks } = useData(() => tasks.day(selected), [selected]);

  // Ctrl + wheel zooms between views instead of zooming the whole window.
  const zoom = useRef({ acc: 0, last: 0 });
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const z = zoom.current;
      const now = performance.now();
      if (now - z.last < 220) return;
      z.acc += e.deltaY;
      if (Math.abs(z.acc) < 40) return;
      const step = z.acc < 0 ? 1 : -1;
      z.acc = 0;
      z.last = now;
      setView((v) => VIEWS[Math.min(VIEWS.length - 1, Math.max(0, VIEWS.indexOf(v) + step))]);
      setAnchor(fromIsoDay(selectedRef.current));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [setView]);

  const shift = (n: number) => {
    const a = anchor;
    if (view === "year") setAnchor(new Date(a.getFullYear() + n, a.getMonth(), 1, 12));
    else if (view === "month") setAnchor(new Date(a.getFullYear(), a.getMonth() + n, 1, 12));
    else setAnchor(addDays(a, 7 * n));
  };
  const goToday = () => {
    setAnchor(fromIsoDay(today));
    setSelected(today);
  };
  const select = (d: Date) => {
    setSelected(toIsoDay(d));
    if (view === "month" && !sameMonth(d, anchor)) setAnchor(d);
  };

  const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(intl, o);
  const title =
    view === "year"
      ? String(anchor.getFullYear())
      : view === "month"
        ? fmt({ month: "long", year: "numeric" }).format(anchor)
        : fmt({ day: "numeric", month: "short", year: "numeric" }).formatRange(fromIsoDay(from), fromIsoDay(to));
  const selectedLabel = fmt({ weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(selected));
  const grid: GridProps = { today, selected, byDay, onSelect: select };

  return (
    <TaskDnd overlay={(task) => <TaskGhost task={task} />}>
      <div ref={root} className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-10 py-10">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em] first-letter:uppercase">{title}</h1>
          <div className="ml-auto flex items-center gap-3">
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
            <div className="flex items-center gap-1">
              <Button onClick={goToday}>{t("calendar.today")}</Button>
              <IconButton label={t("calendar.prev")} onClick={() => shift(-1)}>
                <ChevronLeft />
              </IconButton>
              <IconButton label={t("calendar.next")} onClick={() => shift(1)}>
                <ChevronRight />
              </IconButton>
            </div>
          </div>
        </div>

        <div className="flex min-w-0 items-start gap-6">
          {view === "year" && (
            <YearView
              anchor={anchor}
              onOpenMonth={(m) => changeView("month", m)}
              {...grid}
            />
          )}
          {view === "month" && <MonthView anchor={anchor} {...grid} />}
          {(view === "week" || view === "workweek") && (
            <WeekView anchor={anchor} days={view === "week" ? 7 : 5} {...grid} />
          )}

          <aside className="sticky top-6 flex w-[320px] shrink-0 flex-col gap-3 rounded-2xl border border-line p-3">
            <div className="flex flex-col gap-0.5 px-2 pt-1">
              <span className="font-head text-[17px] font-semibold first-letter:uppercase">{selectedLabel}</span>
              <TaskProgress items={dayTasks} />
            </div>
            <TaskList date={selected} items={dayTasks} />
          </aside>
        </div>
        <p className="text-xs text-faint">{t("calendar.zoomHint")}</p>
      </div>
    </TaskDnd>
  );
}
