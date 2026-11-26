import { useState } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { ChevronLeft, ChevronRight } from "lucide-react";
import {
  chipDragId,
  dayDropId,
  TaskDnd,
  type DayDropData,
  type TaskDragData,
} from "../components/TaskDnd";
import { TaskGhost, TaskList, TaskProgress } from "../components/TaskList";
import { Button, IconButton } from "../components/ui";
import { useI18n } from "../i18n";
import { useData } from "../lib/data";
import { fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import { tasks, type Task } from "../lib/tasks";

const MAX_IN_CELL = 3;

/** The 42 days (6 weeks, Monday first) shown for the month that contains `month`. */
function monthGrid(month: Date) {
  const first = new Date(month.getFullYear(), month.getMonth(), 1, 12);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

/** A task inside a day cell: drag it to another day. */
function Chip({ task, inMonth }: { task: Task; inMonth: boolean }) {
  const data: TaskDragData = { task };
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: chipDragId(task.id),
    data,
  });
  return (
    <span
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      role="button"
      aria-roledescription="draggable task"
      className={`cursor-grab truncate rounded px-1 text-[11px] leading-[18px] ${isDragging ? "opacity-40" : ""} ${
        task.done
          ? "text-faint line-through"
          : inMonth
            ? "bg-white text-ink shadow-[0_0_0_1px_var(--color-line)]"
            : "text-muted"
      }`}
    >
      {task.title}
    </span>
  );
}

function DayCell({
  day,
  inMonth,
  isToday,
  selected,
  items,
  onSelect,
}: {
  day: Date;
  inMonth: boolean;
  isToday: boolean;
  selected: boolean;
  items: Task[];
  onSelect: () => void;
}) {
  const { t, intl } = useI18n();
  const iso = toIsoDay(day);
  const drop: DayDropData = { day: iso };
  const { setNodeRef, isOver } = useDroppable({
    id: dayDropId(iso),
    data: drop,
  });
  const shown = items.slice(0, MAX_IN_CELL);
  const label = new Intl.DateTimeFormat(intl, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(day);
  return (
    <div
      ref={setNodeRef}
      data-day={iso}
      onClick={onSelect}
      className={`relative flex min-h-[92px] min-w-0 cursor-pointer flex-col gap-1 border-line p-1.5 text-left transition-colors [&:not(:nth-child(7n))]:border-r [&:nth-child(n+8)]:border-t ${
        isOver ? "bg-info-bg" : selected ? "bg-soft" : "hover:bg-side"
      }`}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        aria-pressed={selected}
        aria-label={t("calendar.openDay", { day: label })}
        className="absolute inset-0 z-0"
      />
      <span
        className={`pointer-events-none relative grid size-6 place-items-center rounded-full text-xs tabular-nums ${
          isToday
            ? "bg-ink font-semibold text-white"
            : inMonth
              ? "text-ink"
              : "text-faint"
        }`}
      >
        {day.getDate()}
      </span>
      <span className="relative flex min-w-0 flex-col gap-0.5">
        {shown.map((task) => (
          <Chip key={task.id} task={task} inMonth={inMonth} />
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

export function CalendarView() {
  const { t, intl } = useI18n();
  const today = todayIso();
  const [month, setMonth] = useState(() => fromIsoDay(today));
  const [selected, setSelected] = useState(today);

  const days = monthGrid(month);
  const from = toIsoDay(days[0]);
  const to = toIsoDay(days[days.length - 1]);
  const { data: all } = useData(() => tasks.range(from, to), [from, to]);
  const byDay = new Map<string, Task[]>();
  for (const task of all ?? [])
    byDay.set(task.date, [...(byDay.get(task.date) ?? []), task]);

  const shift = (n: number) =>
    setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1, 12));
  const goToday = () => {
    setMonth(fromIsoDay(today));
    setSelected(today);
  };
  const select = (d: Date) => {
    setSelected(toIsoDay(d));
    if (d.getMonth() !== month.getMonth())
      setMonth(new Date(d.getFullYear(), d.getMonth(), 1, 12));
  };

  const monthLabel = new Intl.DateTimeFormat(intl, {
    month: "long",
    year: "numeric",
  }).format(month);
  const weekdays = days
    .slice(0, 7)
    .map((d) => new Intl.DateTimeFormat(intl, { weekday: "short" }).format(d));
  const selectedDate = fromIsoDay(selected);
  const selectedLabel = new Intl.DateTimeFormat(intl, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(selectedDate);
  // The selected day may sit outside the loaded grid only briefly; its own query keeps the panel exact.
  const { data: dayTasks } = useData(() => tasks.day(selected), [selected]);

  return (
    <TaskDnd overlay={(task) => <TaskGhost task={task} />}>
      <div className="mx-auto flex w-full max-w-[1180px] flex-col gap-6 px-10 py-10">
        <div className="flex items-center gap-3">
          <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em] first-letter:uppercase">
            {monthLabel}
          </h1>
          <div className="ml-auto flex items-center gap-1">
            <Button onClick={goToday}>{t("calendar.today")}</Button>
            <IconButton label={t("calendar.prev")} onClick={() => shift(-1)}>
              <ChevronLeft />
            </IconButton>
            <IconButton label={t("calendar.next")} onClick={() => shift(1)}>
              <ChevronRight />
            </IconButton>
          </div>
        </div>

        <div className="flex min-w-0 items-start gap-6">
          <div className="min-w-0 flex-1 overflow-hidden rounded-2xl border border-line">
            <div className="grid grid-cols-7 border-b border-line bg-side">
              {weekdays.map((w) => (
                <span
                  key={w}
                  className="px-2 py-1.5 text-xs text-faint first-letter:uppercase"
                >
                  {w}
                </span>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {days.map((d) => {
                const iso = toIsoDay(d);
                return (
                  <DayCell
                    key={iso}
                    day={d}
                    inMonth={d.getMonth() === month.getMonth()}
                    isToday={iso === today}
                    selected={iso === selected}
                    items={byDay.get(iso) ?? []}
                    onSelect={() => select(d)}
                  />
                );
              })}
            </div>
          </div>

          <aside className="sticky top-6 flex w-[320px] shrink-0 flex-col gap-3 rounded-2xl border border-line p-3">
            <div className="flex flex-col gap-0.5 px-2 pt-1">
              <span className="font-head text-[17px] font-semibold first-letter:uppercase">
                {selectedLabel}
              </span>
              <TaskProgress items={dayTasks} />
            </div>
            <TaskList date={selected} items={dayTasks} />
          </aside>
        </div>
      </div>
    </TaskDnd>
  );
}
