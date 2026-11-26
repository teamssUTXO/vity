import { useRef, useState } from "react";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Check, CornerDownRight, FileText, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { formatDay } from "../lib/dates";
import { useRoute } from "../lib/route";
import { tasks as api, type Task } from "../lib/tasks";
import { DatePicker } from "./DatePicker";
import { taskDragId, usePendingOrder, type TaskDragData } from "./TaskDnd";
import { IconButton } from "./ui";

export function TaskCheckbox({
  task,
  onToggle,
}: {
  task: Task;
  onToggle?: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={task.done}
      aria-label={task.title}
      onClick={onToggle}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className={`grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors ${
        task.done
          ? "border-ink bg-ink text-white"
          : "border-line-strong hover:border-muted"
      }`}
    >
      {task.done && <Check aria-hidden className="size-3" strokeWidth={3} />}
    </button>
  );
}

/** What follows the pointer while a task is dragged. */
export function TaskGhost({ task }: { task: Task }) {
  return (
    <div className="flex h-10 w-[280px] cursor-grabbing items-center gap-3 rounded-lg border border-line bg-white px-2 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      <TaskCheckbox task={task} />
      <span className="truncate text-[14px]">{task.title}</span>
    </div>
  );
}

/** Opens the note that belongs to a task (created on the spot for older tasks). */
export function useOpenTask() {
  const { go } = useRoute();
  return async (task: Task) => {
    const id = await api.open(task.id);
    go({ view: "page", id, place: "inbox" });
  };
}

function TaskRow({ task }: { task: Task }) {
  const { t, intl } = useI18n();
  const bump = useBump();
  const open = useOpenTask();
  const data: TaskDragData = { task };
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: taskDragId(task.id),
    data,
  });

  const run = async (p: Promise<unknown>) => {
    await p;
    bump();
  };

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      className={`group flex min-h-10 cursor-grab items-center gap-3 rounded-lg px-2 outline-offset-0 hover:bg-side active:cursor-grabbing ${
        isDragging ? "opacity-40" : ""
      }`}
    >
      <TaskCheckbox
        task={task}
        onToggle={() => run(api.update(task.id, { done: !task.done }))}
      />
      <span className="flex min-w-0 flex-1 flex-col py-1.5">
        <button
          type="button"
          onClick={() => open(task)}
          onKeyDown={(e) => e.stopPropagation()}
          title={t("tasks.openNote")}
          className={`w-fit max-w-full cursor-pointer truncate text-left text-[14px] hover:underline hover:decoration-line-strong hover:underline-offset-4 ${
            task.done ? "text-faint line-through" : ""
          }`}
        >
          {task.title}
        </button>
        {task.carried_from && !task.done && (
          <span
            className="flex items-center gap-1 text-xs text-warn"
            title={t("tasks.carriedHint", {
              day: formatDay(task.carried_from, intl),
            })}
          >
            <CornerDownRight aria-hidden className="size-3" />
            {t("tasks.carried", { day: formatDay(task.carried_from, intl) })}
          </span>
        )}
      </span>
      <span
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
        className="flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <IconButton label={t("tasks.openNote")} onClick={() => open(task)}>
          <FileText />
        </IconButton>
        <DatePicker
          iconOnly
          clearable={false}
          label={t("tasks.move")}
          value={task.date}
          onChange={(date) => date && run(api.update(task.id, { date }))}
        />
        <IconButton
          label={t("tasks.delete")}
          onClick={() => run(api.remove(task.id))}
        >
          <Trash2 />
        </IconButton>
      </span>
    </li>
  );
}

/** Quiet "+ Add a task" line: a plain input that looks like text until you type. */
function AddTask({ date }: { date: string }) {
  const { t } = useI18n();
  const bump = useBump();
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLInputElement>(null);

  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    await api.create(title, date);
    bump();
    ref.current?.focus();
  };

  return (
    <label className="flex h-10 cursor-text items-center gap-3 rounded-lg px-2 text-faint transition-colors hover:text-muted">
      <Plus aria-hidden className="size-[18px] shrink-0" strokeWidth={1.6} />
      <input
        ref={ref}
        value={draft}
        data-task-input={date}
        placeholder={t("tasks.add")}
        aria-label={t("tasks.add")}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") void add();
          if (e.key === "Escape" && draft) {
            e.preventDefault();
            setDraft("");
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-[13px] placeholder:text-faint focus-visible:outline-none"
      />
    </label>
  );
}

/** The tasks of one day: drag to reorder, with a quiet line to add more. Needs a TaskDnd parent. */
export function TaskList({
  date,
  items,
}: {
  date: string;
  items: Task[] | undefined;
}) {
  const pending = usePendingOrder(date);
  const list = [...(items ?? [])];
  if (pending)
    list.sort((a, b) => pending.indexOf(a.id) - pending.indexOf(b.id));
  return (
    <div className="flex flex-col">
      <SortableContext
        id={`list:${date}`}
        items={list.map((x) => taskDragId(x.id))}
        strategy={verticalListSortingStrategy}
      >
        <ul className="flex flex-col">
          {list.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
        </ul>
      </SortableContext>
      <AddTask date={date} />
    </div>
  );
}

/** "2 of 5 done" for a day's tasks, or nothing when there are none. */
export function TaskProgress({ items }: { items: Task[] | undefined }) {
  const { t } = useI18n();
  if (!items?.length) return null;
  const done = items.filter((x) => x.done).length;
  return (
    <span className="text-xs text-faint tabular-nums">
      {t("tasks.progress", { done, total: items.length })}
    </span>
  );
}
