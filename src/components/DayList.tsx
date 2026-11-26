import { useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { useDraggable } from "@dnd-kit/core";
import { CornerDownRight, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { formatDay } from "../lib/dates";
import { itemPageId, moveItem, removeItem, type DayItem } from "../lib/day";
import { notePreview } from "../lib/notes";
import { useRoute } from "../lib/route";
import { tasks } from "../lib/tasks";
import { DatePicker } from "./DatePicker";
import { IconButton, PageIcon } from "./ui";

/** Opens the item's note. */
export function useOpenItem() {
  const { go } = useRoute();
  return async (item: DayItem) => {
    const id = await itemPageId(item);
    const place = item.source.kind === "note" ? (item.source.page.space_id ?? "inbox") : "inbox";
    go({ view: "page", id, place });
  };
}

const stop = {
  onPointerDown: (e: PointerEvent) => e.stopPropagation(),
  onKeyDown: (e: KeyboardEvent) => e.stopPropagation(),
  onClick: (e: MouseEvent) => e.stopPropagation(),
};

/** Title, then one preview line: next step, or else the start of the note. */
function RowBody({ item }: { item: DayItem }) {
  const { t, intl } = useI18n();
  const bump = useBump();
  const preview = notePreview(item.title, item.nextStep, item.excerpt);
  const run = async (p: Promise<unknown>) => {
    await p;
    bump();
  };
  const since = item.lateSince && formatDay(item.lateSince, intl);
  return (
    <>
      <PageIcon className="mt-[3px] text-faint" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-16">
        <span className="flex min-w-0 items-center gap-2">
          <span className={`min-w-0 truncate font-medium ${item.done ? "text-faint line-through" : ""}`}>
            {item.title}
          </span>
          {since && (
            <span title={t("tasks.carriedHint", { day: since })} className="flex shrink-0 items-center gap-1 text-xs text-warn">
              <CornerDownRight aria-hidden className="size-3" />
              {t("tasks.carried", { day: since })}
            </span>
          )}
        </span>
        {preview && (
          <span className={`truncate text-[13px] ${item.done ? "text-faint" : "text-muted"}`}>
            {preview.kind === "step" ? `→ ${preview.text}` : preview.text}
          </span>
        )}
      </span>
      <span
        {...stop}
        className="absolute top-1.5 right-1.5 flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100"
      >
        <DatePicker
          iconOnly
          clearable={false}
          label={t("tasks.move")}
          value={item.date}
          onChange={(d) => d && run(moveItem(item, d))}
        />
        <IconButton label={t("page.trash")} onClick={() => run(removeItem(item))}>
          <Trash2 />
        </IconButton>
      </span>
    </>
  );
}

const ROW =
  "group relative flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-left outline-offset-0 transition-colors hover:bg-soft";

function Row({ item }: { item: DayItem }) {
  const open = useOpenItem();
  return (
    <li
      role="button"
      tabIndex={0}
      data-day-item={item.source.kind}
      onClick={() => open(item)}
      onKeyDown={(e) => e.key === "Enter" && open(item)}
      className={ROW}
    >
      <RowBody item={item} />
    </li>
  );
}

/** Same row, which can also be dropped on a calendar day (see DayDnd). */
function DraggableRow({ item }: { item: DayItem }) {
  const open = useOpenItem();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: item.key, data: { item } });
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-day-item={item.source.kind}
      onClick={() => open(item)}
      onKeyDown={(e) => e.key === "Enter" && open(item)}
      className={`${ROW} active:cursor-grabbing ${isDragging ? "opacity-40" : ""}`}
    >
      <RowBody item={item} />
    </li>
  );
}

/** What follows the pointer while an item is dragged. */
export function DayItemGhost({ item }: { item: DayItem }) {
  return (
    <div className="flex h-11 w-[300px] cursor-grabbing items-center gap-3 rounded-xl border border-line bg-white px-3 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      <PageIcon className="text-faint" />
      <span className="truncate font-medium">{item.title}</span>
    </div>
  );
}

/** Quiet "+ Add a note for this day" line: a plain input that looks like text until you type. */
function AddRow({ date }: { date: string }) {
  const { t } = useI18n();
  const bump = useBump();
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLInputElement>(null);

  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    await tasks.create(title, date);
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
 * Everything planned on one day, as one list of notes, with a quiet line to add more.
 * `draggable` lets rows be dropped on calendar days; it needs a DayDnd parent.
 */
export function DayList({ date, items, draggable = false }: { date: string; items: DayItem[]; draggable?: boolean }) {
  const RowKind = draggable ? DraggableRow : Row;
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col">
        {items.map((item) => (
          <RowKind key={item.key} item={item} />
        ))}
      </ul>
      <AddRow date={date} />
    </div>
  );
}
