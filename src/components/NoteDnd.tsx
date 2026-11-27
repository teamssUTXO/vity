import { useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { notes, type PageSummary } from "../lib/notes";
import { TINT, colorOf, inputOf, sessions, type Session } from "../lib/sessions";
import { PageIcon } from "./ui";

/**
 * Drag a note or a session anywhere in the app and drop it on:
 * - a day (`data-drop-date="YYYY-MM-DD"`, the calendar's cells): a note gets a
 *   session that day; a session moves there, at the same times;
 * - a place (`data-drop-place="inbox"` or a space id, the sidebar): a note moves there.
 * Drop zones are plain DOM attributes found under the pointer, so any view can offer
 * targets without being wired into the drag library.
 */
const HOVER_CLASS = "vity-drop-target";
type Target = { el: HTMLElement; date?: string; place?: string };

function targetAt(x: number, y: number): Target | null {
  for (const node of document.elementsFromPoint(x, y)) {
    const el = node.closest<HTMLElement>("[data-drop-date],[data-drop-place]");
    if (el) return { el, date: el.dataset.dropDate, place: el.dataset.dropPlace };
  }
  return null;
}

function pointer(e: DragMoveEvent | DragEndEvent) {
  const start = e.activatorEvent as PointerEvent;
  return { x: start.clientX + e.delta.x, y: start.clientY + e.delta.y };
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

function Ghost({ item }: { item: Dragged }) {
  const { t } = useI18n();
  return (
    <div className="flex h-11 w-[300px] cursor-grabbing items-center gap-3 rounded-xl border border-line bg-white px-3 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      {"page" in item ? (
        <PageIcon className="text-faint" />
      ) : (
        <span className="size-2 shrink-0 rounded-full" style={{ background: TINT[colorOf(item.session)].ink }} />
      )}
      <span className="truncate font-medium">{("page" in item ? item.page.title : item.session.title) || t("common.untitled")}</span>
    </div>
  );
}

export function NoteDnd({ children }: { children: ReactNode }) {
  const bump = useBump();
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const hovered = useRef<HTMLElement | null>(null);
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
  };

  const onDragStart = (e: DragStartEvent) => setDragged(e.active.data.current as Dragged);
  const onDragMove = (e: DragMoveEvent) => {
    const p = pointer(e);
    hover(targetAt(p.x, p.y)?.el ?? null);
  };
  const onDragEnd = async (e: DragEndEvent) => {
    const item = e.active.data.current as Dragged;
    const p = pointer(e);
    const target = targetAt(p.x, p.y);
    reset();
    if (!target) return;
    let work: Promise<unknown> | null = null;
    if ("session" in item) {
      const s = item.session;
      if (target.date && target.date !== s.day) {
        work =
          s.state === "planned" || s.state === "missed" || s.state === "skipped"
            ? sessions.update(s.id, { ...inputOf(s), day: target.date })
            : sessions.reschedule(s.id, target.date, s.start, s.end);
      }
    } else if (target.date) {
      // Planned that day, at no set time: it waits in "to fit in".
      work = sessions.create({
        title: "",
        day: target.date,
        start: null,
        end: null,
        color: null,
        page_ids: [item.page.id],
        alert_start: false,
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
      <DragOverlay dropAnimation={null}>{dragged ? <Ghost item={dragged} /> : null}</DragOverlay>
    </DndContext>
  );
}
