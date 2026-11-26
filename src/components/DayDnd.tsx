import { useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragMoveEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { useBump } from "../lib/data";
import { plannedDay } from "../lib/day";
import { notes, type PageSummary } from "../lib/notes";
import { DayNoteGhost } from "./DayList";

/**
 * Drop zones are plain DOM elements marked `data-drop-date="YYYY-MM-DD"` (the calendar
 * marks its day cells). Finding them under the pointer keeps any day view usable as
 * a target without wiring each cell into the drag library.
 */
const DROP_ATTR = "data-drop-date";
const HOVER_CLASS = "vity-drop-target";

function dropZoneAt(x: number, y: number) {
  for (const el of document.elementsFromPoint(x, y)) {
    const zone = el.closest<HTMLElement>(`[${DROP_ATTR}]`);
    if (zone) return zone;
  }
  return null;
}

function pointer(e: DragMoveEvent | DragEndEvent) {
  const start = e.activatorEvent as PointerEvent;
  return { x: start.clientX + e.delta.x, y: start.clientY + e.delta.y };
}

/** Drag notes (DayList rows with `draggable`) onto days to plan them there. */
export function DayDnd({ children }: { children: ReactNode }) {
  const bump = useBump();
  const [dragged, setDragged] = useState<PageSummary | null>(null);
  const hovered = useRef<HTMLElement | null>(null);
  // A small move is needed before a drag starts, so clicks keep opening the note.
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  const hover = (zone: HTMLElement | null) => {
    if (zone === hovered.current) return;
    hovered.current?.classList.remove(HOVER_CLASS);
    zone?.classList.add(HOVER_CLASS);
    hovered.current = zone;
  };

  const onDragStart = (e: DragStartEvent) => setDragged((e.active.data.current as { page: PageSummary }).page);

  const onDragMove = (e: DragMoveEvent) => {
    const p = pointer(e);
    hover(dropZoneAt(p.x, p.y));
  };

  const onDragEnd = async (e: DragEndEvent) => {
    const page = (e.active.data.current as { page: PageSummary }).page;
    const p = pointer(e);
    const date = dropZoneAt(p.x, p.y)?.getAttribute(DROP_ATTR);
    hover(null);
    setDragged(null);
    if (!date || date === plannedDay(page)) return;
    try {
      await notes.updatePage(page.id, { next_step_date: date });
    } finally {
      bump();
    }
  };

  return (
    <DndContext
      sensors={sensors}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        hover(null);
        setDragged(null);
      }}
    >
      {children}
      <DragOverlay dropAnimation={null}>{dragged ? <DayNoteGhost page={dragged} /> : null}</DragOverlay>
    </DndContext>
  );
}
