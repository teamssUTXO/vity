import { useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent, ReactNode } from "react";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { CornerDownRight, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { formatDay, todayIso } from "../lib/dates";
import { notes, type PageSummary } from "../lib/notes";
import { useRoute } from "../lib/route";
import { tasks as api, type Task } from "../lib/tasks";
import { DatePicker } from "./DatePicker";
import { taskDragId, usePendingOrder, type TaskDragData } from "./TaskDnd";
import { IconButton, PageIcon } from "./ui";

/** What follows the pointer while a task is dragged. */
export function TaskGhost({ task }: { task: Task }) {
  return (
    <div className="flex h-11 w-[320px] cursor-grabbing items-center gap-3 rounded-xl border border-line bg-white px-3 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      <PageIcon className="text-faint" />
      <span className="truncate font-medium">{task.title}</span>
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

/** The note's preview without its title, which notes often repeat as their first line. */
function withoutTitle(excerpt: string | undefined, title: string) {
  const text = excerpt?.trim() ?? "";
  const t = title.trim();
  if (!t || !text.toLowerCase().startsWith(t.toLowerCase())) return text;
  return text.slice(t.length).replace(/^[\s·:–—-]+/, "");
}

const stop = {
  onPointerDown: (e: PointerEvent) => e.stopPropagation(),
  onKeyDown: (e: KeyboardEvent) => e.stopPropagation(),
  onClick: (e: MouseEvent) => e.stopPropagation(),
};

/**
 * One line of a day, the same for a task and for a dated note: both are notes.
 * Shows the start of the note like the inbox does. Done (the note's "Done" status)
 * is struck through; there is no checkbox.
 */
function DayRow({
  title,
  done,
  excerpt,
  nextStep,
  badge,
  onOpen,
  date,
  onMove,
  onDelete,
}: {
  title: string;
  done: boolean;
  excerpt?: string;
  nextStep?: string | null;
  badge?: ReactNode;
  onOpen: () => void;
  date: string;
  onMove: (date: string) => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const preview = withoutTitle(excerpt, title);
  return (
    <>
      <PageIcon className="mt-[3px] text-faint" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-16">
        <span className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            // The title still starts a drag; only its click and keys stay its own.
            onKeyDown={stop.onKeyDown}
            onClick={(e) => {
              e.stopPropagation();
              onOpen();
            }}
            title={t("tasks.openNote")}
            className={`min-w-0 cursor-pointer truncate text-left font-medium ${done ? "text-faint line-through" : ""}`}
          >
            {title}
          </button>
          {badge}
        </span>
        {preview && <span className={`truncate text-[13px] ${done ? "text-faint" : "text-muted"}`}>{preview}</span>}
        {nextStep && <span className="truncate text-[13px] text-faint">→ {nextStep}</span>}
      </span>
      <span
        {...stop}
        className="absolute top-1.5 right-1.5 flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <DatePicker iconOnly clearable={false} label={t("tasks.move")} value={date} onChange={(d) => d && onMove(d)} />
        <IconButton label={t("page.trash")} onClick={onDelete}>
          <Trash2 />
        </IconButton>
      </span>
    </>
  );
}

function Badge({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span title={title} className="flex shrink-0 items-center gap-1 text-xs text-warn">
      <CornerDownRight aria-hidden className="size-3" />
      {children}
    </span>
  );
}

const ROW =
  "group relative flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 outline-offset-0 transition-colors hover:bg-soft";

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
  const from = task.carried_from && formatDay(task.carried_from, intl);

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
        excerpt={task.excerpt}
        nextStep={task.next_step}
        onOpen={() => open(task)}
        date={task.date}
        onMove={(date) => run(api.update(task.id, { date }))}
        onDelete={() => run(api.remove(task.id))}
        badge={
          from &&
          !task.done && <Badge title={t("tasks.carriedHint", { day: from })}>{t("tasks.carried", { day: from })}</Badge>
        }
      />
    </li>
  );
}

function NoteRow({ page }: { page: PageSummary }) {
  const { t, intl } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const open = () => go({ view: "page", id: page.id, place: page.space_id ?? "inbox" });
  const run = async (p: Promise<unknown>) => {
    await p;
    bump();
  };
  const done = page.status === "done";
  const late = !done && page.next_step_date! < todayIso();
  return (
    <li data-day-item="note" onClick={open} className={ROW}>
      <DayRow
        title={page.title || t("common.untitled")}
        done={done}
        excerpt={page.excerpt}
        nextStep={page.next_step}
        onOpen={open}
        date={page.next_step_date!}
        onMove={(date) => run(notes.updatePage(page.id, { next_step_date: date }))}
        onDelete={() => run(notes.trashPage(page.id))}
        badge={late && <Badge>{t("tasks.carried", { day: formatDay(page.next_step_date!, intl) })}</Badge>}
      />
    </li>
  );
}

/** Quiet "+ Add a note" line: a plain input that looks like text until you type. */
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
    <label className="flex h-10 cursor-text items-center gap-3 rounded-xl px-3 text-faint transition-colors hover:text-muted">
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
