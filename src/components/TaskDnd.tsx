import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  pointerWithin,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useBump } from "../lib/data";
import { tasks as api, type Task } from "../lib/tasks";

/** Ids used by drag and drop: a task in a list, a task chip in a calendar cell, a day cell. */
export const taskDragId = (id: number) => `task:${id}`;
export const chipDragId = (id: number) => `chip:${id}`;
export const dayDropId = (iso: string) => `day:${iso}`;

export type TaskDragData = { task: Task };
export type DayDropData = { day: string };

/** The target is what the pointer is over (not the ghost's center); nearest item otherwise. */
const underPointer: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  return hits.length ? hits : closestCenter(args);
};

/** Order a list should show while its reorder is being saved, so it doesn't jump back. */
const PendingOrder = createContext<Record<string, number[]>>({});
export const usePendingOrder = (date: string) => useContext(PendingOrder)[date];

/**
 * Drag and drop for tasks: reorder within a day, drop on another day's task list,
 * or drop on a calendar day cell to move it there.
 */
export function TaskDnd({ children, overlay }: { children: ReactNode; overlay: (task: Task) => ReactNode }) {
  const bump = useBump();
  const [dragged, setDragged] = useState<Task | null>(null);
  const [pending, setPending] = useState<Record<string, number[]>>({});
  const sensors = useSensors(
    // A small move is needed before a drag starts, so clicks keep working.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const save = async (work: Promise<unknown>, date?: string) => {
    try {
      await work;
    } finally {
      bump();
      if (date) window.setTimeout(() => setPending(({ [date]: _, ...rest }) => rest), 400);
    }
  };

  const onDragStart = (e: DragStartEvent) => setDragged((e.active.data.current as TaskDragData)?.task ?? null);

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragged(null);
    const task = (active.data.current as TaskDragData | undefined)?.task;
    if (!task || !over) return;
    const day = (over.data.current as DayDropData | undefined)?.day;
    if (day) {
      if (day !== task.date) void save(api.update(task.id, { date: day }));
      return;
    }
    const target = (over.data.current as TaskDragData | undefined)?.task;
    if (!target) return;
    if (target.date !== task.date) {
      void save(api.update(task.id, { date: target.date }));
      return;
    }
    const items = (over.data.current as { sortable?: { items: string[] } }).sortable?.items ?? [];
    const from = items.indexOf(String(active.id));
    const to = items.indexOf(String(over.id));
    if (from < 0 || to < 0 || from === to) return;
    const ids = arrayMove(items, from, to).map((id) => Number(id.split(":")[1]));
    setPending((p) => ({ ...p, [task.date]: ids }));
    void save(api.reorder(task.date, ids), task.date);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={underPointer}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDragged(null)}
    >
      <PendingOrder.Provider value={pending}>{children}</PendingOrder.Provider>
      <DragOverlay dropAnimation={null}>{dragged ? overlay(dragged) : null}</DragOverlay>
    </DndContext>
  );
}
