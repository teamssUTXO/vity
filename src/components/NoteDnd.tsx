import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { notes, type PageSummary } from "../lib/notes";
import { TINT, colorOf, fromMin, sessions, toMin, type Session } from "../lib/sessions";
import { useMoveSession } from "../lib/useMoveSession";
import { PageIcon } from "./ui";

/**
 * Drag a note or a session anywhere in the app and drop it on:
 * - a day (`data-drop-date="YYYY-MM-DD"`, the calendar's cells): a note gets a
 *   session that day; a session moves there, at the same times;
 * - an hour of a day (`data-agenda-track`, the day and week columns): the same,
 *   at that time, on the quarter; a session keeps its length (an hour if it had none);
 * - a place (`data-drop-place="inbox"` or a space id, the sidebar): a note moves there.
 * Drop zones are plain DOM attributes found under the pointer, so any view can offer
 * targets without being wired into the drag library.
 */
const HOVER_CLASS = "vity-drop-target";
const SNAP = 15;
type Target = { el: HTMLElement; date?: string; place?: string; start?: number };

function targetAt(x: number, y: number): Target | null {
  for (const node of document.elementsFromPoint(x, y)) {
    const el = node.closest<HTMLElement>("[data-drop-date],[data-drop-place],[data-agenda-track]");
    if (!el) continue;
    const track = el.dataset.agendaTrack;
    if (!track) return { el, date: el.dataset.dropDate, place: el.dataset.dropPlace };
    // The column is the whole day, midnight to midnight.
    const box = el.getBoundingClientRect();
    const at = Math.floor((((y - box.top) / box.height) * 24 * 60) / SNAP) * SNAP;
    return { el, date: track, start: Math.max(0, Math.min(24 * 60 - 60, at)) };
  }
  return null;
}

/** The times a session takes at `start`: its length, or an hour. */
function timesAt(s: Session | null, start: number) {
  const len = s?.start && s.end ? toMin(s.end) - toMin(s.start) : 60;
  return [fromMin(start), fromMin(Math.min(start + len, 24 * 60 - 1))] as const;
}

type Dragged = { page: PageSummary } | { session: Session };

/** Makes an element (a note row) draggable. Needs NoteDnd above it. */
export function useDraggableNote(page: PageSummary) {
  return useDraggable({ id: `note:${page.id}`, data: { page } satisfies Dragged });
}

/** Makes a session row draggable onto other days. */
export function useDraggableSession(session: Session) {
  return useDraggable({ id: `session:${session.id}`, data: { session } satisfies Dragged });
}

/** What is dragged, and the time it would take where it is over. */
function Ghost({ item, at }: { item: Dragged; at: number | null }) {
  const { t } = useI18n();
  return (
    <div className="flex h-11 w-[300px] cursor-grabbing items-center gap-3 rounded-xl border border-line bg-white px-3 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      {"page" in item ? (
        <PageIcon className="text-muted" />
      ) : (
        <span className="size-2 shrink-0 rounded-full" style={{ background: TINT[colorOf(item.session)].ink }} />
      )}
      <span className="min-w-0 flex-1 truncate font-medium">{("page" in item ? item.page.title : item.session.title) || t("common.untitled")}</span>
      {at !== null && (
        <span data-drag-time className="shrink-0 text-[12px] text-muted tabular-nums">
          {timesAt("session" in item ? item.session : null, at).join("–")}
        </span>
      )}
    </div>
  );
}

export function NoteDnd({ children }: { children: ReactNode }) {
  const bump = useBump();
  const moveTo = useMoveSession();
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [at, setAt] = useState<number | null>(null);
  const hovered = useRef<HTMLElement | null>(null);
  // Where the pointer really is. The drag's delta counts the page's own scroll too,
  // so once the page scrolled under the pointer (near an edge, or by the wheel), the
  // start plus the delta points at another day than the one under it.
  const point = useRef({ x: 0, y: 0 });
  useEffect(() => {
    const follow = (e: PointerEvent) => (point.current = { x: e.clientX, y: e.clientY });
    window.addEventListener("pointermove", follow, true);
    return () => window.removeEventListener("pointermove", follow, true);
  }, []);
  // A small move is needed before a drag starts, so clicks keep opening the note.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const hover = (el: HTMLElement | null) => {
    if (el === hovered.current) return;
    hovered.current?.classList.remove(HOVER_CLASS);
    el?.classList.add(HOVER_CLASS);
    hovered.current = el;
  };
  const reset = () => {
    hover(null);
    setDragged(null);
    setAt(null);
  };

  const onDragStart = (e: DragStartEvent) => setDragged(e.active.data.current as Dragged);
  // Also called when the page scrolls under a still pointer.
  const onDragMove = () => {
    const target = targetAt(point.current.x, point.current.y);
    hover(target?.el ?? null);
    setAt(target?.start ?? null);
  };
  const onDragEnd = async (e: DragEndEvent) => {
    const item = e.active.data.current as Dragged;
    const target = targetAt(point.current.x, point.current.y);
    reset();
    if (!target) return;
    let work: Promise<unknown> | null = null;
    const times = target.start === undefined ? null : timesAt("session" in item ? item.session : null, target.start);
    if ("session" in item) {
      const s = item.session;
      if (times) work = moveTo(s, target.date!, ...times);
      else if (target.date && target.date !== s.day) work = moveTo(s, target.date, s.start, s.end);
    } else if (target.date) {
      // Planned that day: at that time, or at none (it waits in "to fit in").
      work = sessions.create({
        title: "",
        day: target.date,
        start: times?.[0] ?? null,
        end: times?.[1] ?? null,
        color: null,
        page_ids: [item.page.id],
        alert_start: times !== null,
        alert_end: false,
      });
    } else if (target.place) {
      const place = target.place === "inbox" ? "inbox" : Number(target.place);
      if (place !== (item.page.space_id ?? "inbox")) work = notes.movePage(item.page.id, place);
    }
    if (!work) return;
    try {
      await work;
    } finally {
      bump();
    }
  };

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragMove={onDragMove} onDragEnd={onDragEnd} onDragCancel={reset}>
      {children}
      <DragOverlay dropAnimation={null}>{dragged ? <Ghost item={dragged} at={at} /> : null}</DragOverlay>
    </DndContext>
  );
}
