import { useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from "react";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CornerDownRight, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { formatDay } from "../lib/dates";
import { notes, type PageSummary } from "../lib/notes";
import { useRoute } from "../lib/route";
import { tasks as api, type Task } from "../lib/tasks";
import { DatePicker } from "./DatePicker";
import { taskDragId, usePendingOrder, type TaskDragData } from "./TaskDnd";
import { IconButton, PageIcon } from "./ui";

/** What follows the pointer while a task is dragged. */
export function TaskGhost({ task }: { task: Task }) {
  return (
    <div className="flex h-10 w-[280px] cursor-grabbing items-center gap-3 rounded-lg border border-line bg-white px-2 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      <PageIcon className="text-faint" />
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

const stop = {
  onPointerDown: (e: PointerEvent) => e.stopPropagation(),
  onKeyDown: (e: KeyboardEvent) => e.stopPropagation(),
  onClick: (e: MouseEvent) => e.stopPropagation(),
};

/**
 * One line of a day, the same for a task and for a dated note: both are notes.
 * Done (the note's "Done" status) is struck through; there is no checkbox.
 */
function DayRow({
  title,
  done,
  sub,
  onOpen,
  date,
  onMove,
  onDelete,
  deleteLabel,
}: {
  title: string;
  done: boolean;
  sub?: ReactNode;
  onOpen: () => void;
  date: string;
  onMove: (date: string) => void;
  onDelete: () => void;
  deleteLabel: string;
}) {
  const { t } = useI18n();
  return (
    <>
      <PageIcon className="text-faint" />
      <span className="flex min-w-0 flex-1 flex-col py-1.5">
        <button
          type="button"
          // The title still starts a drag; only its click and keys stay its own.
          onKeyDown={stop.onKeyDown}
          onClick={(e) => {
            e.stopPropagation();
            onOpen();
          }}
          title={t("tasks.openNote")}
          className={`w-fit max-w-full cursor-pointer truncate text-left text-[14px] hover:underline hover:decoration-line-strong hover:underline-offset-4 ${
            done ? "text-faint line-through" : ""
          }`}
        >
          {title}
        </button>
        {sub}
      </span>
      <span
        {...stop}
        className="flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <DatePicker
          iconOnly
          clearable={false}
          label={t("tasks.move")}
          value={date}
          onChange={(d) => d && onMove(d)}
        />
        <IconButton label={deleteLabel} onClick={onDelete}>
          <Trash2 />
        </IconButton>
      </span>
    </>
  );
}

const ROW = "group flex min-h-10 cursor-pointer items-center gap-3 rounded-lg px-2 outline-offset-0 hover:bg-side";

function TaskRow({ task }: { task: Task }) {
  const { t, intl } = useI18n();
  const bump = useBump();
  const open = useOpenTask();
  const data: TaskDragData = { task };
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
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
      data-day-item="task"
      onClick={() => open(task)}
      className={`${ROW} active:cursor-grabbing ${isDragging ? "opacity-40" : ""}`}
    >
      <DayRow
        title={task.title}
        done={task.done}
        onOpen={() => open(task)}
        date={task.date}
        onMove={(date) => run(api.update(task.id, { date }))}
        onDelete={() => run(api.remove(task.id))}
        deleteLabel={t("page.trash")}
        sub={
          task.carried_from &&
          !task.done && (
            <span
              className="flex items-center gap-1 text-xs text-warn"
              title={t("tasks.carriedHint", { day: formatDay(task.carried_from, intl) })}
            >
              <CornerDownRight aria-hidden className="size-3" />
              {t("tasks.carried", { day: formatDay(task.carried_from, intl) })}
            </span>
          )
        }
      />
    </li>
  );
}

function NoteRow({ page }: { page: PageSummary }) {
  const { t } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const open = () => go({ view: "page", id: page.id, place: page.space_id ?? "inbox" });
  const run = async (p: Promise<unknown>) => {
    await p;
    bump();
  };
  return (
    <li data-day-item="note" onClick={open} className={ROW}>
      <DayRow
        title={page.title || t("common.untitled")}
        done={page.status === "done"}
        onOpen={open}
        date={page.next_step_date!}
        onMove={(date) => run(notes.updatePage(page.id, { next_step_date: date }))}
        onDelete={() => run(notes.trashPage(page.id))}
        deleteLabel={t("page.trash")}
        sub={page.next_step && <span className="truncate text-xs text-muted">→ {page.next_step}</span>}
      />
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
      <Plus aria-hidden className="size-[15px] shrink-0" strokeWidth={1.8} />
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

/**
 * Everything planned on one day, as one list of notes: tasks (drag to reorder) then
 * notes whose next step falls that day, with a quiet line to add more. Needs a TaskDnd parent.
 */
export function TaskList({
  date,
  items,
  pages = [],
}: {
  date: string;
  items: Task[] | undefined;
  pages?: PageSummary[];
}) {
  const pending = usePendingOrder(date);
  const list = [...(items ?? [])];
  if (pending) list.sort((a, b) => pending.indexOf(a.id) - pending.indexOf(b.id));
  // A task's own note already has its line.
  const own = new Set(list.map((x) => x.page_id));
  const dated = pages.filter((p) => !own.has(p.id));
  return (
    <div className="flex flex-col">
      <SortableContext id={`list:${date}`} items={list.map((x) => taskDragId(x.id))} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col">
          {list.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
          {dated.map((page) => (
            <NoteRow key={`p${page.id}`} page={page} />
          ))}
        </ul>
      </SortableContext>
      <AddTask date={date} />
    </div>
  );
}
