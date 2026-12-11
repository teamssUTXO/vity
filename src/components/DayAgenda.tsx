import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import type React from "react";
import type { CSSProperties, PointerEvent, ReactNode, Ref } from "react";
import { Bell, Check } from "lucide-react";
import { useI18n } from "../i18n";
import type { Alert } from "../lib/alerts";
import { fromIsoDay } from "../lib/dates";
import { TINT, canMove, colorOf, fromMin, nowMin, toMin, type Session } from "../lib/sessions";
import { useDraggableSession } from "./NoteDnd";
import { RepeatMark } from "./RepeatPicker";

/** Height of one hour, and the step times snap to. */
const HOUR = 48;
const SNAP = 15;
/** Pixels a press moves before it becomes a drag. */
const DRAG_START = 4;
/** Grab zone at the bottom of a block that resizes it. */
const EDGE = 7;
/** The whole day, midnight to midnight. */
const DAY_END = 24 * 60;
/** Space above the first hour, so its label is not cut. */
const PAD = 16;
/** A day opens at 6:00 with this much of the night above, so the hours before show. */
const OPEN_AT = 6 * 60;
const PEEK = 20;
/** A drag this close to the top or bottom of the hours scrolls them, up to this fast. */
const SCROLL_ZONE = 48;
const SCROLL_MAX = 8;

const px = (min: number) => (min * HOUR) / 60;
const snap = (min: number) => Math.round(min / SNAP) * SNAP;

type Timed = Session & { start: string; end: string };
const isTimed = (s: Session): s is Timed => s.start !== null && s.end !== null;
const same = (a: [number, number], b: [number, number]) => a[0] === b[0] && a[1] === b[1];

/**
 * Side by side when they overlap, like any calendar: each block gets a column in
 * its group of overlapping blocks, and the group's column count. `at` gives where
 * each block stands.
 */
function columns(list: Timed[], at: (s: Timed) => [number, number]) {
  const out = new Map<number, { col: number; cols: number }>();
  const sorted = [...list].sort((a, b) => at(a)[0] - at(b)[0] || at(b)[1] - at(a)[1]);
  let group: Timed[] = [];
  let groupEnd = -1;
  let ends: number[] = [];
  const flush = () => {
    for (const s of group) out.get(s.id)!.cols = ends.length;
    group = [];
    ends = [];
  };
  for (const s of sorted) {
    const [start, end] = at(s);
    if (start >= groupEnd) {
      flush();
      groupEnd = -1;
    }
    let col = ends.findIndex((e) => e <= start);
    if (col === -1) col = ends.length;
    ends[col] = end;
    out.set(s.id, { col, cols: 0 });
    group.push(s);
    groupEnd = Math.max(groupEnd, end);
  }
  flush();
  return out;
}

type Drag =
  | { kind: "create"; from: number; to: number }
  /** `to`: the day it is over (a week's other column), `dx` how far that column is. */
  /** `unplan`: over the "to fit in" list (`[data-fit-drop]`), where it would lose its time. */
  | { kind: "move"; id: number; grab: number; start: number; len: number; moved: boolean; to: string; dx: number; unplan: boolean }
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

type ColumnProps = {
  ref?: Ref<AgendaHandle>;
  day: string;
  isToday: boolean;
  list: Session[];
  reminders?: Alert[];
  /** With an `id`, the times typed in that session's editor: the block shows them, in its column. */
  ghost?: { start: number; end: number; title: string; id?: number } | null;
  /** The session open in a card or the editor: outlined, started or not. */
  openId?: number;
  onCreate: (day: string, start: string, end: string) => void;
  onOpen: (s: Session) => void;
  /** A block moved (maybe to another day of the week) or resized; a promise that fails puts it back. */
  onChange: (s: Session, start: string, end: string, day: string) => Promise<unknown> | void;
  /** Given, a block still to come dropped on the "to fit in" list (`[data-fit-drop]`) loses its time. */
  onUnplan?: (s: Session) => void;
};

/** The "to fit in" list under a point, lit up while a block is over it. */
const FIT_DROP = "[data-fit-drop]";
function fitDropAt(x: number, y: number) {
  const el = document.querySelector<HTMLElement>(FIT_DROP);
  const box = el?.getBoundingClientRect();
  return box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom ? el! : null;
}
function lightFitDrop(on: boolean) {
  const el = document.querySelector<HTMLElement>(FIT_DROP);
  if (el) el.toggleAttribute("data-drop-over", on);
}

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
  openId,
  onCreate,
  onOpen,
  onChange,
  onUnplan,
  compact = false,
}: ColumnProps & { compact?: boolean }) {
  const { t } = useI18n();
  const now = useNow(isToday);
  const track = useRef<HTMLDivElement>(null);
  const press = useRef<{ x: number; y: number; target: Drag } | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const timed = list.filter(isTimed);
  /** The session open in an editor: drawn in place, at the times typed there. */
  const editing = ghost?.id !== undefined ? timed.find((s) => s.id === ghost.id) : undefined;
  /** Where its data puts a block: its times, or the ones in its editor. */
  const given = (s: Timed): [number, number] =>
    ghost && s === editing ? [ghost.start, ghost.end] : [toMin(s.start), toMin(s.end)];

  /**
   * A block just dropped stays where it landed while its data catches up (saved,
   * or taken by its editor), instead of going back for that time. Data that moves
   * elsewhere, or a failed save, shows the block where it really is.
   */
  const [landed, setLanded] = useState<{ id: number; from: [number, number]; at: [number, number] } | null>(null);
  if (landed) {
    const s = timed.find((x) => x.id === landed.id);
    const now = s && given(s);
    if (!now || same(now, landed.at) || !same(now, landed.from)) setLanded(null);
  }
  /** Where a block stands; drags start from there. */
  const place = (s: Timed): [number, number] => (landed?.id === s.id ? landed.at : given(s));
  const land = (s: Timed, start: string, end: string) => {
    setLanded({ id: s.id, from: given(s), at: [toMin(start), toMin(end)] });
    onChange(s, start, end, day)?.catch((e) => {
      console.warn("[vity] session", e);
      setLanded(null);
    });
  };

  /** A block dropped on another day: hidden here until the data takes it there. */
  const [away, setAway] = useState<number | null>(null);
  if (away !== null && !timed.some((s) => s.id === away)) setAway(null);
  /** The column under `x` among the week's (this one alone on a day). */
  const columnAt = (x: number) => {
    const own = track.current!;
    for (const el of own.parentElement!.querySelectorAll<HTMLElement>("[data-agenda-track]")) {
      const box = el.getBoundingClientRect();
      if (x >= box.left && x < box.right) return el;
    }
    return own;
  };

  const minuteAt = (y: number) => {
    const box = track.current!.getBoundingClientRect();
    return Math.max(0, Math.min(DAY_END, ((y - box.top) * 60) / HOUR));
  };

  // Escape drops a press or a drag on its way: nothing is planned, moved or opened.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !press.current) return;
      e.preventDefault();
      press.current = null;
      scrollWhileDragging(null);
      lightFitDrop(false);
      setDrag(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  useImperativeHandle(ref, () => ({
    minuteAt: (x, y) => {
      const box = track.current?.getBoundingClientRect();
      if (!box || x < box.left || x > box.right || y < box.top || y > box.bottom) return null;
      return minuteAt(y);
    },
  }));

  const onTrackDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const block = (e.target as Element).closest<HTMLElement>("[data-session-block]");
    const y = e.clientY;
    let target: Drag;
    if (block) {
      const s = timed.find((x) => x.id === Number(block.dataset.sessionBlock));
      if (!s) return;
      const box = block.getBoundingClientRect();
      const [start, end] = place(s);
      if (box.bottom - y <= EDGE && (canMove(s) || s.state === "running" || s.state === "paused")) {
        target = { kind: "resize", id: s.id, start, end };
      } else {
        target = { kind: "move", id: s.id, grab: minuteAt(y) - start, start, len: end - start, moved: false, to: day, dx: 0, unplan: false };
      }
    } else {
      const at = Math.floor(minuteAt(y) / SNAP) * SNAP;
      target = { kind: "create", from: at, to: at };
    }
    press.current = { x: e.clientX, y, target };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  /** The drag follows the pointer at (x, y): what it plans, moves or resizes. */
  const follow = (x: number, y: number) => {
    const d = press.current?.target;
    if (!d) return;
    const at = minuteAt(y);
    if (d.kind === "create") {
      setDrag({ ...d, to: snap(at) });
    } else if (d.kind === "resize") {
      setDrag({ ...d, end: Math.max(d.start + SNAP, snap(at)) });
    } else {
      const s = timed.find((x) => x.id === d.id)!;
      if (!canMove(s)) return;
      // Over "to fit in": it stays drawn where it was, the list lit up to take it.
      const unplan = !!onUnplan && fitDropAt(x, y) !== null;
      lightFitDrop(unplan);
      if (unplan) return setDrag({ ...d, moved: true, unplan });
      // Its end stays within the day (23:59 at most): a block keeps its length.
      const last = Math.floor((DAY_END - 1 - d.len) / SNAP) * SNAP;
      const start = Math.max(0, Math.min(last, snap(at - d.grab)));
      const col = columnAt(x);
      const dx = col.getBoundingClientRect().left - track.current!.getBoundingClientRect().left;
      setDrag({ ...d, start, moved: true, to: col.dataset.agendaTrack!, dx, unplan });
    }
  };
  const scrollWhileDragging = useEdgeScroll(track, follow);

  const onTrackMove = (e: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p) return;
    if (!drag && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START) return;
    follow(e.clientX, e.clientY);
    // Over "to fit in", the hours stay put.
    scrollWhileDragging(onUnplan && fitDropAt(e.clientX, e.clientY) ? null : { x: e.clientX, y: e.clientY });
  };

  const onTrackUp = () => {
    const p = press.current;
    press.current = null;
    scrollWhileDragging(null);
    lightFitDrop(false);
    const d = drag ?? p?.target;
    setDrag(null);
    if (!p || !d) return;
    if (d.kind === "create") {
      const [a, b] = drag ? [Math.min(d.from, d.to), Math.max(d.from, d.to)] : [d.from, d.from + 60];
      const end = b - a < SNAP ? a + 60 : b;
      onCreate(day, fromMin(a), fromMin(Math.min(end, DAY_END - 1)));
      return;
    }
    const s = timed.find((x) => x.id === d.id);
    if (!s) return;
    if (d.kind === "resize") {
      if (d.end !== place(s)[1]) land(s, fromMin(d.start), fromMin(d.end));
    } else if (d.unplan) {
      onUnplan?.(s);
    } else if (d.moved && d.to !== day) {
      setAway(s.id);
      Promise.resolve(onChange(s, fromMin(d.start), fromMin(d.start + d.len), d.to)).catch((e) => {
        console.warn("[vity] session", e);
        setAway(null);
      });
    } else if (d.moved && d.start !== place(s)[0]) {
      land(s, fromMin(d.start), fromMin(d.start + d.len));
    } else if (!d.moved) {
      onOpen(s);
    }
  };

  /** Where a block is drawn, following a drag in progress. */
  const span = (s: Timed) => {
    if (drag?.kind === "move" && drag.id === s.id && drag.moved) return [drag.start, drag.start + drag.len];
    if (drag?.kind === "resize" && drag.id === s.id) return [drag.start, drag.end];
    return place(s);
  };
  const cols = columns(timed, place);
  const preview =
    drag?.kind === "create" && drag.to !== drag.from
      ? { start: Math.min(drag.from, drag.to), end: Math.max(drag.from, drag.to), title: "" }
      : editing
        ? null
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
            height: px(DAY_END),
            backgroundImage: `repeating-linear-gradient(to bottom, var(--color-line) 0 1px, transparent 1px ${HOUR}px)`,
          }}
        >
          {timed.map((s) => {
            if (s.id === away) return null;
            const [a, b] = span(s);
            const { col, cols: n } = cols.get(s.id)!;
            const tint = TINT[colorOf(s)];
            const short = px(b - a) < 38;
            const faded = s.state === "missed" || s.state === "skipped";
            // Over another day of the week, it takes that whole column.
            const elsewhere = drag?.kind === "move" && drag.id === s.id && drag.to !== day ? drag.dx : null;
            const style: CSSProperties = {
              top: px(a) + 1,
              height: Math.max(px(b - a) - 2, 16),
              left: elsewhere === null ? `calc(${(col / n) * 100}% + 4px)` : elsewhere + 4,
              width: elsewhere === null ? `calc(${100 / n}% - 6px)` : `calc(100% - 6px)`,
              background: faded ? "transparent" : tint.bg,
              borderColor: tint.ink,
              ["--ink" as string]: tint.ink,
            };
            const moving = drag && "id" in drag && drag.id === s.id;
            const open = s === editing || s.id === openId;
            return (
              <button
                key={s.id}
                type="button"
                data-session-block={s.id}
                data-state={s.state}
                aria-label={`${s.title}, ${fromMin(a)} – ${fromMin(b)}`}
                onClick={(e) => {
                  // Pointer clicks open from pointer up; this is for the keyboard.
                  if (e.detail === 0) onOpen(s);
                }}
                style={style}
                className={`group absolute flex overflow-hidden rounded-lg border-l-[3px] text-left transition-[top,height,left,width,box-shadow,opacity] duration-150 ${
                  short ? "items-center gap-2 px-2" : "flex-col gap-0.5 px-2.5 py-1.5"
                } ${faded ? "border border-dashed opacity-60" : ""} ${
                  s.state === "done" || s.state === "stopped" ? "opacity-60" : ""
                } ${moving ? "z-10 shadow-[0_8px_20px_-8px_rgba(0,0,0,0.3)]" : "hover:shadow-[0_2px_8px_-4px_rgba(0,0,0,0.25)]"} ${
                  open ? "z-10 outline-2 outline-offset-1 outline-(--ink)" : ""
                } ${
                  canMove(s) ? "cursor-grab" : "cursor-pointer"
                }`}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {s.state === "running" && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[#22c55e]" />}
                  {s.state === "paused" && <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-warn" />}
                  {s.state === "done" && <Check aria-hidden className="size-3 shrink-0" style={{ color: tint.ink }} strokeWidth={3} />}
                  <span className={`truncate text-[12.5px] leading-4 font-semibold text-ink ${s.state === "done" ? "line-through decoration-1" : ""}`}>
                    {(open && ghost?.title) || s.title}
                  </span>
                  {s.repeat && <RepeatMark repeat={s.repeat} className="text-muted" />}
                </span>
                {/* Lines this tall keep both inside an hour, its dashed border (missed, skipped) included. */}
                <span className="truncate text-[11px] leading-[14px] text-muted tabular-nums" style={{ color: faded ? undefined : tint.text }}>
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
              data-agenda-preview
              className="pointer-events-none absolute right-1.5 left-1 flex items-start rounded-lg border-[1.5px] border-dashed border-ink/50 bg-ink/[0.03] px-2.5 py-1 text-[11px] text-muted tabular-nums"
              style={{ top: px(preview.start) + 1, height: Math.max(px(preview.end - preview.start) - 2, 16) }}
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
                style={{ top: px(at) }}
              >
                <Bell aria-hidden className="size-3 shrink-0" />
                <span className="truncate">{r.message}</span>
              </span>
            );
          })}

          {isToday && (
            <div aria-hidden className="pointer-events-none absolute right-0 -left-1 z-[6]" style={{ top: px(now) }}>
              <div className="h-[2px] bg-ok" />
              <div className="absolute -top-[4px] -left-[3px] size-2.5 rounded-full bg-ok" />
            </div>
          )}
        </div>
  );
}

/**
 * While a drag is near the top or bottom of the hours (or past them), they scroll
 * that way, faster the closer it gets, and the drag follows the hours passing
 * under the pointer. Called with each pointer move, and with `null` once it ends.
 */
function useEdgeScroll(track: React.RefObject<HTMLDivElement | null>, follow: (x: number, y: number) => void) {
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const frame = useRef(0);
  const latest = useRef(follow);
  latest.current = follow;
  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  const speed = (y: number) => {
    const box = track.current?.closest<HTMLElement>("[data-agenda], [data-week]");
    if (!box) return { box, by: 0 };
    const view = box.getBoundingClientRect();
    // The hours start under the box's sticky header.
    const head = box.firstElementChild as HTMLElement | null;
    const top = view.top + (head && getComputedStyle(head).position === "sticky" ? head.offsetHeight : 0);
    const near = y < top + SCROLL_ZONE ? -(top + SCROLL_ZONE - y) : y > view.bottom - SCROLL_ZONE ? y - (view.bottom - SCROLL_ZONE) : 0;
    const t = Math.min(1, Math.abs(near) / SCROLL_ZONE);
    return { box, by: near && Math.sign(near) * Math.max(1, Math.round(SCROLL_MAX * t * t)) };
  };
  const tick = () => {
    frame.current = 0;
    const at = pointer.current;
    if (!at) return;
    const { box, by } = speed(at.y);
    if (!box || !by) return;
    const before = box.scrollTop;
    box.scrollTop += by;
    if (box.scrollTop === before) return; // At the very top or bottom of the day.
    latest.current(at.x, at.y);
    frame.current = requestAnimationFrame(tick);
  };
  return (at: { x: number; y: number } | null) => {
    pointer.current = at;
    if (at && !frame.current) frame.current = requestAnimationFrame(tick);
  };
}

/** The hours along the left of a day or a week. */
function HourGutter() {
  return (
    <div aria-hidden className="relative">
      {Array.from({ length: 24 }, (_, h) => (
        <span key={h} className="absolute right-3 -translate-y-1/2 text-[11px] text-muted tabular-nums" style={{ top: px(h * 60) }}>
          {fromMin(h * 60)}
        </span>
      ))}
    </div>
  );
}

/**
 * Opens a day (or a week) at 6:00 with a little of the night above it, or higher
 * for a session planned earlier. Today also keeps the current time in view.
 */
function useOpenAt(el: React.RefObject<HTMLDivElement | null>, key: string, list: Session[], isToday: boolean, ready: boolean) {
  const latest = useRef(list);
  latest.current = list;
  useLayoutEffect(() => {
    const box = el.current;
    if (!box || !ready) return;
    const place = () => {
      const starts = latest.current.filter(isTimed).map((s) => toMin(s.start));
      let at = PAD + px(Math.max(0, Math.min(OPEN_AT, ...starts) - PEEK));
      if (isToday) {
        // The hours box under its sticky header: the time line stays an hour off its bottom.
        const view = box.clientHeight - (box.querySelector<HTMLElement>("[data-agenda-head]")?.offsetHeight ?? 0);
        at = Math.max(at, PAD + px(nowMin() + 60) - view);
      }
      box.scrollTop = at;
    };
    place();
    // Until the user scrolls it, the box placed again as its size changes: a window
    // shown from the tray, the card of a session in progress coming in above it.
    const sized = new ResizeObserver(place);
    sized.observe(box);
    const mine = () => sized.disconnect();
    const events = ["wheel", "pointerdown", "keydown", "touchstart"] as const;
    for (const e of events) box.addEventListener(e, mine, { passive: true, once: true });
    return () => {
      sized.disconnect();
      for (const e of events) box.removeEventListener(e, mine);
    };
    // Once its sessions are in, then when the day or week changes: later updates keep the user's scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready]);
}

/** One day in its own scrolling box, its date on top: Today's agenda. */
export function DayAgenda({
  ready = true,
  action,
  ...props
}: ColumnProps & {
  /** Its sessions are loaded. */
  ready?: boolean;
  /** Shown at the right of the date. */
  action?: ReactNode;
}) {
  const { intl } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  useOpenAt(scroller, props.day, props.list, props.isToday, ready);
  const date = new Intl.DateTimeFormat(intl, { weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(props.day));
  return (
    <div
      ref={scroller}
      data-agenda={props.day}
      className="no-scrollbar relative h-full min-h-[360px] overflow-y-auto rounded-2xl border border-line bg-white"
    >
      <div data-agenda-head className="sticky top-0 z-20 flex h-10 items-center border-b border-line bg-white/95 px-4 backdrop-blur">
        <span className="font-head text-[14px] font-semibold first-letter:uppercase">{date}</span>
        {action && <div className="-mr-2 ml-auto">{action}</div>}
      </div>
      <div className="grid grid-cols-[60px_minmax(0,1fr)] pr-4" style={{ paddingTop: PAD, paddingBottom: PAD }}>
        <HourGutter />
        <AgendaColumn {...props} />
      </div>
    </div>
  );
}

/** A session at no set time on the week: opens on a click, drags to another day or onto an hour. */
function UntimedChip({ session: s, onOpen }: { session: Session; onOpen: (s: Session) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggableSession(s);
  return (
    <button
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      type="button"
      data-week-untimed={s.id}
      onClick={() => onOpen(s)}
      // The same chip as the month's.
      style={{ "--chip": TINT[colorOf(s)].ink, "--chip-bg": TINT[colorOf(s)].bg, "--chip-text": TINT[colorOf(s)].text } as CSSProperties}
      className={`vity-chip relative z-10 cursor-grab text-left ${s.state === "done" || s.state === "stopped" || s.state === "missed" ? "is-over" : ""} ${
        s.state === "done" ? "is-done" : ""
      } ${isDragging ? "opacity-40" : ""}`}
    >
      <span className="vity-chip-title">{s.title}</span>
    </button>
  );
}

/**
 * A week, day by day and hour by hour: the same columns as Today side by side,
 * under a row for each day's sessions at no set time. A click on a day's name
 * opens that day; one on the free space of its row plans a session at no set time.
 */
export function WeekAgenda({
  days,
  today,
  list,
  intl,
  onPickDay,
  onOpenUntimed,
  onAddUntimed,
  ghost,
  ready = true,
  ...rest
}: Omit<ColumnProps, "day" | "isToday" | "list" | "ref" | "ghost" | "reminders"> & {
  /** As a day's `ghost`, on its day: the session held in the editor is drawn there, not on its own day. */
  ghost?: (NonNullable<ColumnProps["ghost"]> & { day: string }) | null;
  ready?: boolean;
  days: string[];
  today: string;
  list: Session[];
  intl: string;
  onPickDay: (day: string) => void;
  onOpenUntimed: (s: Session) => void;
  onAddUntimed: (day: string) => void;
}) {
  const { t } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  useOpenAt(scroller, days[0], list, false, ready);
  const cols = { gridTemplateColumns: `52px repeat(${days.length}, minmax(0, 1fr))` };
  const name = (day: string) => new Intl.DateTimeFormat(intl, { weekday: "short" }).format(new Date(`${day}T12:00:00`));
  return (
    // Day names and sessions at no set time stay on top while the hours scroll, in
    // the same box so their columns line up with the hours' (the scrollbar included).
    <div
      ref={scroller}
      data-week={days[0]}
      className="no-scrollbar h-[clamp(420px,72vh,820px)] overflow-y-auto rounded-2xl border border-line"
    >
      <div className="sticky top-0 z-20 bg-white">
      <div className="grid border-b border-line" style={cols}>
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
      <div className="grid border-b border-line" style={cols}>
        <span />
        {days.map((d) => (
          <div key={d} data-drop-date={d} className="relative flex min-h-8 min-w-0 flex-col gap-1 border-l border-line p-1">
            {/* Its free space plans a session at no set time; its chips sit above. */}
            <button
              type="button"
              data-week-add={d}
              aria-label={t("calendar.addOn", { day: new Intl.DateTimeFormat(intl, { weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(d)) })}
              onClick={() => onAddUntimed(d)}
              className="absolute inset-0 transition-colors hover:bg-soft/70"
            />
            {list
              .filter((s) => s.day === d && s.start === null && s.state !== "skipped")
              .map((s) => (
                <UntimedChip key={s.id} session={s} onOpen={onOpenUntimed} />
              ))}
          </div>
        ))}
      </div>
      </div>
        <div className="grid" style={{ ...cols, paddingTop: PAD, paddingBottom: PAD }}>
          <HourGutter />
          {days.map((d) => (
            <AgendaColumn
              key={d}
              {...rest}
              compact
              day={d}
              isToday={d === today}
              list={list.filter((s) => s.day === d && !(ghost?.id === s.id && ghost.day !== d))}
              ghost={ghost?.day === d ? ghost : null}
            />
          ))}
        </div>
    </div>
  );
}
