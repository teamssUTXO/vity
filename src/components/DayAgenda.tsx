import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type React from "react";
import type { CSSProperties, PointerEvent, Ref } from "react";
import { Bell, Check } from "lucide-react";
import { useI18n } from "../i18n";
import type { Alert } from "../lib/alerts";
import { TINT, colorOf, endMin, fromMin, nowMin, toMin, type Session } from "../lib/sessions";
import { RepeatMark } from "./RepeatPicker";

/** Height of one hour, and the step times snap to. */
const HOUR = 48;
const SNAP = 15;
/** Pixels a press moves before it becomes a drag. */
const DRAG_START = 4;
/** Grab zone at the bottom of a block that resizes it. */
const EDGE = 7;

const px = (min: number) => (min * HOUR) / 60;
const snap = (min: number) => Math.round(min / SNAP) * SNAP;

type Timed = Session & { start: string; end: string };
const isTimed = (s: Session): s is Timed => s.start !== null && s.end !== null;
const canMove = (s: Session) => s.state === "planned" || s.state === "missed" || s.state === "skipped";

/**
 * Side by side when they overlap, like any calendar: each block gets a column in
 * its group of overlapping blocks, and the group's column count.
 */
function columns(list: Timed[]) {
  const out = new Map<number, { col: number; cols: number }>();
  const sorted = [...list].sort((a, b) => toMin(a.start) - toMin(b.start) || toMin(b.end) - toMin(a.end));
  let group: Timed[] = [];
  let groupEnd = -1;
  let ends: number[] = [];
  const flush = () => {
    for (const s of group) out.get(s.id)!.cols = ends.length;
    group = [];
    ends = [];
  };
  for (const s of sorted) {
    const start = toMin(s.start);
    if (start >= groupEnd) {
      flush();
      groupEnd = -1;
    }
    let col = ends.findIndex((e) => e <= start);
    if (col === -1) col = ends.length;
    ends[col] = endMin(s)!;
    out.set(s.id, { col, cols: 0 });
    group.push(s);
    groupEnd = Math.max(groupEnd, endMin(s)!);
  }
  flush();
  return out;
}

type Drag =
  | { kind: "create"; from: number; to: number }
  | { kind: "move"; id: number; grab: number; start: number; len: number; moved: boolean }
  | { kind: "resize"; id: number; start: number; end: number };

export type AgendaHandle = {
  /** The time under a screen point, when it is over the day; for drops from outside. */
  minuteAt: (x: number, y: number) => number | null;
};

/** Re-renders every half minute, for the line of the current time. */
function useNow(active: boolean) {
  const [now, setNow] = useState(() => nowMin());
  useEffect(() => {
    if (!active) return;
    const t = window.setInterval(() => setNow(nowMin()), 30_000);
    return () => window.clearInterval(t);
  }, [active]);
  return now;
}

/** Hours shown: 7:00 to 22:00, stretched to fit anything planned outside. */
export function hourRange(list: Session[]) {
  const mins = list.filter(isTimed).flatMap((s) => [toMin(s.start), endMin(s)!]);
  return {
    first: Math.max(0, Math.min(7, Math.floor(Math.min(...mins, 24 * 60) / 60))),
    last: Math.min(24, Math.max(22, Math.ceil(Math.max(...mins, 0) / 60))),
  };
}

/** Where a time sits in a day from `first` o'clock. */
const topOf = (first: number) => (min: number) => px(min - first * 60);

type ColumnProps = {
  ref?: Ref<AgendaHandle>;
  day: string;
  isToday: boolean;
  list: Session[];
  reminders?: Alert[];
  ghost?: { start: number; end: number; title: string } | null;
  onCreate: (day: string, start: string, end: string, anchor: DOMRect) => void;
  onOpen: (s: Session, anchor: DOMRect) => void;
  onChange: (s: Session, start: string, end: string) => void;
};

/**
 * One day, hour by hour. Sessions are blocks in their colour; reminders are small
 * bells at their time. Drag on an empty part to plan a session (a click plans an
 * hour); drag a planned block to move it, its bottom edge to change its end.
 * `ghost` previews something dragged in from outside (see `minuteAt`).
 */
export function AgendaColumn({
  ref,
  day,
  isToday,
  list,
  reminders = [],
  ghost,
  onCreate,
  onOpen,
  onChange,
  first,
  last,
  compact = false,
}: ColumnProps & { first: number; last: number; compact?: boolean }) {
  const { t } = useI18n();
  const now = useNow(isToday);
  const track = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; target: Drag } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const timed = list.filter(isTimed);
  const top = topOf(first);

  const minuteAt = (y: number) => {
    const box = track.current!.getBoundingClientRect();
    return Math.max(first * 60, Math.min(last * 60, first * 60 + ((y - box.top) * 60) / HOUR));
  };
  useImperativeHandle(ref, () => ({
    minuteAt: (x, y) => {
      const box = track.current?.getBoundingClientRect();
      if (!box || x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
      return minuteAt(y);
    },
  }));

  const rectOf = (id: number) =>
    track.current?.querySelector<HTMLElement>(`[data-session-block="${id}"]`)?.getBoundingClientRect() ??
    track.current!.getBoundingClientRect();

  const onTrackDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const block = (e.target as Element).closest<HTMLElement>("[data-session-block]");
    const y = e.clientY;
    let target: Drag;
    if (block) {
      const s = timed.find((x) => x.id === Number(block.dataset.sessionBlock));
      if (!s) return;
      const box = block.getBoundingClientRect();
      const start = toMin(s.start);
      const end = endMin(s)!;
      if (box.bottom - y <= EDGE && (canMove(s) || s.state === "running" || s.state === "paused")) {
        target = { kind: "resize", id: s.id, start, end };
      } else {
        target = { kind: "move", id: s.id, grab: minuteAt(y) - start, start, len: end - start, moved: false };
      }
    } else {
      const at = Math.floor(minuteAt(y) / SNAP) * SNAP;
      target = { kind: "create", from: at, to: at };
    }
    press.current = { x: e.clientX, y, target };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onTrackMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p) return;
    if (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START) return;
    const at = minuteAt(e.clientY);
    const d = p.target;
    if (d.kind === "create") {
      setDrag({ ...d, to: snap(at) });
    } else if (d.kind === "resize") {
      setDrag({ ...d, end: Math.max(d.start + SNAP, snap(at)) });
    } else {
      const s = timed.find((x) => x.id === d.id)!;
      if (!canMove(s)) return;
      const start = Math.max(first * 60, Math.min(last * 60 - d.len, snap(at - d.grab)));
      setDrag({ ...d, start, moved: true });
    }
  };

  const onTrackUp = () => {
    const p = press.current;
    press.current = null;
    const d = drag ?? p?.target;
    setDrag(null);
    if (!p || !d) return;
    if (d.kind === "create") {
      const [a, b] = drag ? [Math.min(d.from, d.to), Math.max(d.from, d.to)] : [d.from, d.from + 60];
      const end = b - a < SNAP ? a + 60 : b;
      const box = track.current!.getBoundingClientRect();
      const anchor = new DOMRect(box.left, box.top + top(a), box.width, px(end - a));
      onCreate(day, fromMin(a), fromMin(Math.min(end, 24 * 60 - 1)), anchor);
      return;
    }
    const s = timed.find((x) => x.id === d.id);
    if (!s) return;
    if (d.kind === "resize") {
      if (d.end !== endMin(s)) onChange(s, s.start, fromMin(d.end - s.extra_min));
    } else if (d.moved && d.start !== toMin(s.start)) {
      onChange(s, fromMin(d.start), fromMin(d.start + d.len));
    } else if (!d.moved) {
      onOpen(s, rectOf(s.id));
    }
  };

  /** Where a block is drawn, following a drag in progress. */
  const span = (s: Timed) => {
    if (drag?.kind === "move" && drag.id === s.id && drag.moved) return [drag.start, drag.start + drag.len];
    if (drag?.kind === "resize" && drag.id === s.id) return [drag.start, drag.end];
    return [toMin(s.start), endMin(s)!];
  };
  const cols = columns(timed);
  const preview =
    drag?.kind === "create" && drag.to !== drag.from
      ? { start: Math.min(drag.from, drag.to), end: Math.max(drag.from, drag.to), title: "" }
      : ghost;

  return (
        <div
          ref={track}
          data-agenda-track={day}
          role="presentation"
          onPointerDown={onTrackDown}
          onPointerMove={onTrackMove}
          onPointerUp={onTrackUp}
          onPointerCancel={() => {
            press.current = null;
            setDrag(null);
          }}
          className={`relative touch-none border-l border-line select-none ${drag ? "cursor-grabbing" : "cursor-cell"} ${
            isToday && compact ? "bg-soft/40" : ""
          }`}
          style={{
            height: px((last - first) * 60),
            backgroundImage: `repeating-linear-gradient(to bottom, var(--color-line) 0 1px, transparent 1px ${HOUR}px)`,
          }}
        >
          {timed.map((s) => {
            const [a, b] = span(s);
            const { col, cols: n } = cols.get(s.id)!;
            const tint = TINT[colorOf(s)];
            const short = px(b - a) < 38;
            const faded = s.state === "missed" || s.state === "skipped";
            const style: CSSProperties = {
              top: top(a) + 1,
              height: Math.max(px(b - a) - 2, 16),
              left: `calc(${(col / n) * 100}% + 4px)`,
              width: `calc(${100 / n}% - 6px)`,
              background: faded ? "transparent" : tint.bg,
              borderColor: tint.ink,
              ["--ink" as string]: tint.ink,
            };
            const moving = drag && "id" in drag && drag.id === s.id;
            return (
              <button
                key={s.id}
                type="button"
                data-session-block={s.id}
                data-state={s.state}
                aria-label={`${s.title}, ${s.start} – ${fromMin(endMin(s)!)}`}
                onClick={(e) => {
                  // Pointer clicks open from pointer up; this is for the keyboard.
                  if (e.detail === 0) onOpen(s, e.currentTarget.getBoundingClientRect());
                }}
                style={style}
                className={`group absolute flex overflow-hidden rounded-lg border-l-[3px] text-left transition-[top,height,box-shadow,opacity] duration-150 ${
                  short ? "items-center gap-2 px-2" : "flex-col gap-0.5 px-2.5 py-1.5"
                } ${faded ? "border border-dashed opacity-60" : ""} ${
                  s.state === "done" || s.state === "stopped" ? "opacity-60" : ""
                } ${moving ? "z-10 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.3)]" : "hover:shadow-[0_2px_8px_-4px_rgba(0,0,0,0.25)]"} ${
                  canMove(s) ? "cursor-grab" : "cursor-pointer"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {s.state === "running" && <span aria-hidden className="vity-focus-dot size-1.5 shrink-0 rounded-full bg-[#22c55e]" />}
                  {s.state === "paused" && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warn" />}
                  {s.state === "done" && <Check aria-hidden className="size-3 shrink-0" style={{ color: tint.ink }} strokeWidth={3} />}
                  <span className={`truncate text-[12.5px] font-semibold text-ink ${s.state === "done" ? "line-through decoration-1" : ""}`}>
                    {s.title}
                  </span>
                  {s.repeat && <RepeatMark repeat={s.repeat} className="text-muted" />}
                </span>
                <span className="truncate text-[11px] text-muted tabular-nums">
                  {fromMin(a)} – {fromMin(b)}
                  {!short && s.state !== "planned" && ` · ${t(`session.state.${s.state}`)}`}
                </span>
                {/* The grip that changes the end. */}
                <span aria-hidden className="absolute inset-x-0 bottom-0 h-[7px] cursor-ns-resize" />
              </button>
            );
          })}

          {preview && (
            <div
              aria-hidden
              className="pointer-events-none absolute right-1.5 left-1 flex items-start rounded-lg border-[1.5px] border-dashed border-ink/50 bg-ink/[0.03] px-2.5 py-1 text-[11px] text-muted tabular-nums"
              style={{ top: top(preview.start) + 1, height: Math.max(px(preview.end - preview.start) - 2, 16) }}
            >
              {fromMin(preview.start)} – {fromMin(preview.end)}
              {preview.title && <span className="ml-1.5 truncate font-medium text-ink">{preview.title}</span>}
            </div>
          )}

          {reminders.map((r) => {
            const at = toMin(r.fire_at.slice(11, 16));
            return (
              <span
                key={r.id}
                data-agenda-reminder={r.id}
                title={t("today.reminder", { time: r.fire_at.slice(11, 16) }) + ` · ${r.message}`}
                className="absolute -right-1 z-[5] flex h-5 max-w-[45%] -translate-y-1/2 items-center gap-1 rounded-full border border-line bg-white pr-2 pl-1.5 text-[11px] text-muted shadow-[0_1px_3px_rgba(0,0,0,0.08)]"
                style={{ top: top(at) }}
              >
                <Bell aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{r.message}</span>
              </span>
            );
          })}

          {isToday && now >= first * 60 && now <= last * 60 && (
            <div aria-hidden className="pointer-events-none absolute right-0 -left-1 z-[6]" style={{ top: top(now) }}>
              <div className="h-[2px] bg-ok" />
              <div className="absolute -top-[4px] -left-[3px] size-2.5 rounded-full bg-ok" />
            </div>
          )}
        </div>
  );
}

/** The hours along the left of a day or a week. */
function HourGutter({ first, last }: { first: number; last: number }) {
  const top = topOf(first);
  return (
    <div aria-hidden className="relative">
      {Array.from({ length: last - first }, (_, i) => first + i).map((h) => (
        <span key={h} className="absolute right-2.5 -translate-y-1/2 text-[11px] text-faint tabular-nums" style={{ top: top(h * 60) }}>
          {fromMin(h * 60)}
        </span>
      ))}
    </div>
  );
}

/** Scrolls a day (or week) to the hour before now, or to its first session. */
function useOpenAt(el: React.RefObject<HTMLDivElement | null>, key: string, list: Session[], isToday: boolean, first: number) {
  useLayoutEffect(() => {
    if (!el.current) return;
    const timed = list.filter(isTimed);
    const focus = isToday ? nowMin() - 60 : timed.length ? Math.min(...timed.map((s) => toMin(s.start))) - 30 : 8 * 60;
    el.current.scrollTop = Math.max(0, topOf(first)(focus));
    // Only when the day or week changes: later updates keep the user's scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}

/** One day in its own scrolling box: Today's agenda. */
export function DayAgenda(props: ColumnProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const { first, last } = hourRange(props.list);
  useOpenAt(scroller, props.day, props.list, props.isToday, first);
  return (
    <div
      ref={scroller}
      data-agenda={props.day}
      className="relative h-[clamp(360px,62vh,640px)] overflow-y-auto overscroll-contain rounded-2xl border border-line"
    >
      <div className="grid grid-cols-[52px_minmax(0,1fr)] pt-2 pr-2 pb-2">
        <HourGutter first={first} last={last} />
        <AgendaColumn {...props} first={first} last={last} />
      </div>
    </div>
  );
}

/**
 * A week, day by day and hour by hour: the same columns as Today side by side,
 * under a row for each day's sessions at no set time. A click on a day's name
 * opens that day.
 */
export function WeekAgenda({
  days,
  today,
  list,
  intl,
  onPickDay,
  onOpenUntimed,
  ...rest
}: Omit<ColumnProps, "day" | "isToday" | "list" | "ref" | "ghost" | "reminders"> & {
  days: string[];
  today: string;
  list: Session[];
  intl: string;
  onPickDay: (day: string) => void;
  onOpenUntimed: (s: Session, anchor: DOMRect) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const { first, last } = hourRange(list);
  useOpenAt(scroller, days[0], list.filter((s) => s.day === today), days.includes(today), first);
  const cols = { gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` };
  const name = (day: string) => new Intl.DateTimeFormat(intl, { weekday: "short" }).format(new Date(`${day}T12:00:00`));
  return (
    // Day names and sessions at no set time stay on top while the hours scroll, in
    // the same box so their columns line up with the hours' (the scrollbar included).
    <div
      ref={scroller}
      data-week={days[0]}
      className="h-[clamp(420px,72vh,820px)] overflow-y-auto overscroll-contain rounded-2xl border border-line"
    >
      <div className="sticky top-0 z-20 bg-white">
      <div className="grid border-b border-line pr-2" style={cols}>
        <span />
        {days.map((d) => (
          <button
            key={d}
            type="button"
            data-week-day={d}
            onClick={() => onPickDay(d)}
            className="flex items-baseline gap-1.5 border-l border-line px-2 py-2 text-left text-[12px] text-muted capitalize transition-colors hover:bg-soft"
          >
            {name(d)}
            <span
              className={`grid min-w-6 place-items-center rounded-full px-1 font-head text-[14px] font-semibold tabular-nums ${
                d === today ? "h-6 bg-ink text-white" : "text-ink"
              }`}
            >
              {Number(d.slice(8))}
            </span>
          </button>
        ))}
      </div>
      <div className="grid border-b border-line pr-2" style={cols}>
        <span />
        {days.map((d) => (
          <div key={d} data-drop-date={d} className="flex min-h-8 min-w-0 flex-col gap-1 border-l border-line p-1">
            {list
              .filter((s) => s.day === d && s.start === null && s.state !== "skipped")
              .map((s) => (
                <button
                  key={s.id}
                  type="button"
                  data-week-untimed={s.id}
                  onClick={(e) => onOpenUntimed(s, e.currentTarget.getBoundingClientRect())}
                  style={{ background: TINT[colorOf(s)].bg, borderColor: TINT[colorOf(s)].ink }}
                  className={`truncate rounded-md border-l-2 px-1.5 py-0.5 text-left text-[11.5px] font-medium ${
                    s.state === "done" ? "text-faint line-through" : "text-ink"
                  }`}
                >
                  {s.title}
                </button>
              ))}
          </div>
        ))}
      </div>
      </div>
        <div className="grid pt-2 pr-2 pb-2" style={cols}>
          <HourGutter first={first} last={last} />
          {days.map((d) => (
            <AgendaColumn
              key={d}
              {...rest}
              compact
              day={d}
              isToday={d === today}
              list={list.filter((s) => s.day === d)}
              first={first}
              last={last}
            />
          ))}
        </div>
    </div>
  );
}
