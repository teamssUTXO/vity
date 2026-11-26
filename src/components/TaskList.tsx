import { useRef, useState } from "react";
import { Check, CornerDownRight, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { formatDay } from "../lib/dates";
import { tasks as api, type Task } from "../lib/tasks";
import { DatePicker } from "./DatePicker";
import { IconButton } from "./ui";

function TaskCheckbox({ task, onToggle }: { task: Task; onToggle: () => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={task.done}
      aria-label={task.title}
      onClick={onToggle}
      className={`grid size-[18px] shrink-0 place-items-center rounded-full border-[1.5px] transition-colors ${
        task.done ? "border-ink bg-ink text-white" : "border-line-strong hover:border-muted"
      }`}
    >
      {task.done && <Check aria-hidden className="size-3" strokeWidth={3} />}
    </button>
  );
}

function TaskRow({ task }: { task: Task }) {
  const { t, intl } = useI18n();
  const bump = useBump();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(task.title);

  const run = async (p: Promise<unknown>) => {
    await p;
    bump();
  };
  const save = () => {
    setEditing(false);
    const title = draft.trim();
    if (title && title !== task.title) void run(api.update(task.id, { title }));
    else setDraft(task.title);
  };

  return (
    <li className="group flex min-h-10 items-center gap-3 rounded-lg px-2 hover:bg-side">
      <TaskCheckbox task={task} onToggle={() => run(api.update(task.id, { done: !task.done }))} />
      <span className="flex min-w-0 flex-1 flex-col py-1.5">
        {editing ? (
          <input
            autoFocus
            value={draft}
            aria-label={t("tasks.edit")}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === "Enter") save();
              if (e.key === "Escape") {
                e.preventDefault();
                setDraft(task.title);
                setEditing(false);
              }
            }}
            className="w-full bg-transparent text-[14px] outline-none focus-visible:outline-none"
          />
        ) : (
          <button
            type="button"
            onClick={() => setEditing(true)}
            className={`truncate text-left text-[14px] ${task.done ? "text-faint line-through" : ""}`}
          >
            {task.title}
          </button>
        )}
        {task.carried_from && !task.done && (
          <span
            className="flex items-center gap-1 text-xs text-warn"
            title={t("tasks.carriedHint", { day: formatDay(task.carried_from, intl) })}
          >
            <CornerDownRight aria-hidden className="size-3" />
            {t("tasks.carried", { day: formatDay(task.carried_from, intl) })}
          </span>
        )}
      </span>
      <span className="flex shrink-0 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
        <DatePicker
          iconOnly
          clearable={false}
          label={t("tasks.move")}
          value={task.date}
          onChange={(date) => date && run(api.update(task.id, { date }))}
        />
        <IconButton label={t("tasks.delete")} onClick={() => run(api.remove(task.id))}>
          <Trash2 />
        </IconButton>
      </span>
    </li>
  );
}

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
    <label className="flex min-h-10 items-center gap-3 rounded-lg px-2 text-faint focus-within:text-ink hover:bg-side">
      <Plus aria-hidden className="size-[18px] shrink-0" strokeWidth={1.8} />
      <input
        ref={ref}
        value={draft}
        placeholder={t("tasks.add")}
        aria-label={t("tasks.add")}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && add()}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint focus-visible:outline-none"
      />
    </label>
  );
}

/** The tasks of one day, with an input to add more. */
export function TaskList({ date, items }: { date: string; items: Task[] | undefined }) {
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col">
        {(items ?? []).map((task) => (
          <TaskRow key={`${task.id}-${task.title}`} task={task} />
        ))}
      </ul>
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
    <span className="text-xs text-faint tabular-nums">{t("tasks.progress", { done, total: items.length })}</span>
  );
}
