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
import { PageIcon } from "./ui";

/**
 * Drag a note anywhere in the app and drop it on:
 * - a day (`data-drop-date="YYYY-MM-DD"`, the calendar's cells): plans it that day;
 * - a place (`data-drop-place="inbox"` or a space id, the sidebar): moves it there.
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

/** Makes an element (a note row) draggable. Needs NoteDnd above it. */
export function useDraggableNote(page: PageSummary) {
  return useDraggable({ id: `note:${page.id}`, data: { page } });
}

function NoteGhost({ page }: { page: PageSummary }) {
  const { t } = useI18n();
  return (
    <div className="flex h-11 w-[300px] cursor-grabbing items-center gap-3 rounded-xl border border-line bg-white px-3 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      <PageIcon className="text-faint" />
      <span className="truncate font-medium">{page.title || t("common.untitled")}</span>
    </div>
  );
}

export function NoteDnd({ children }: { children: ReactNode }) {
  const bump = useBump();
  const [dragged, setDragged] = useState<PageSummary | null>(null);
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

  const onDragStart = (e: DragStartEvent) => setDragged((e.active.data.current as { page: PageSummary }).page);
  const onDragMove = (e: DragMoveEvent) => {
    const p = pointer(e);
    hover(targetAt(p.x, p.y)?.el ?? null);
  };
  const onDragEnd = async (e: DragEndEvent) => {
    const page = (e.active.data.current as { page: PageSummary }).page;
    const p = pointer(e);
    const target = targetAt(p.x, p.y);
    reset();
    if (!target) return;
    let work: Promise<unknown> | null = null;
    if (target.date && target.date !== page.next_step_date) {
      work = notes.updatePage(page.id, { next_step_date: target.date });
    } else if (target.place) {
      const place = target.place === "inbox" ? "inbox" : Number(target.place);
      if (place !== (page.space_id ?? "inbox")) work = notes.movePage(page.id, place);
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
      <DragOverlay dropAnimation={null}>{dragged ? <NoteGhost page={dragged} /> : null}</DragOverlay>
    </DndContext>
  );
}
