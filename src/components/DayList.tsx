import { useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, PointerEvent } from "react";
import { useDraggable } from "@dnd-kit/core";
import { CornerDownRight, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { formatDay, todayIso } from "../lib/dates";
import { isDone, lateSince, plannedDay } from "../lib/day";
import { notePreview, notes, type PageSummary } from "../lib/notes";
import { useRoute } from "../lib/route";
import { DatePicker } from "./DatePicker";
import { IconButton, PageIcon } from "./ui";

const stop = {
  onPointerDown: (e: PointerEvent) => e.stopPropagation(),
  onKeyDown: (e: KeyboardEvent) => e.stopPropagation(),
  onClick: (e: MouseEvent) => e.stopPropagation(),
};

/** Opens a note. */
function useOpenNote() {
  const { go } = useRoute();
  return (page: PageSummary) => go({ view: "page", id: page.id, place: page.space_id ?? "inbox" });
}

/** Title, then one preview line: next step, or else the start of the note. */
function RowBody({ page }: { page: PageSummary }) {
  const { t, intl } = useI18n();
  const bump = useBump();
  const title = page.title || t("common.untitled");
  const done = isDone(page);
  const preview = notePreview(title, page.next_step, page.excerpt);
  const run = async (p: Promise<unknown>) => {
    await p;
    bump();
  };
  const late = lateSince(page, todayIso());
  const since = late && formatDay(late, intl);
  return (
    <>
      <PageIcon className="mt-[3px] text-faint" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-16">
        <span className="flex min-w-0 items-center gap-2">
          <span className={`min-w-0 truncate font-medium ${done ? "text-faint line-through" : ""}`}>
            {title}
          </span>
          {since && (
            <span title={t("day.carriedHint", { day: since })} className="flex shrink-0 items-center gap-1 text-xs text-warn">
              <CornerDownRight aria-hidden className="size-3" />
              {t("day.carried", { day: since })}
            </span>
          )}
        </span>
        {preview && (
          <span className={`truncate text-[13px] ${done ? "text-faint" : "text-muted"}`}>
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
          label={t("day.move")}
          value={plannedDay(page)}
          onChange={(d) => d && run(notes.updatePage(page.id, { next_step_date: d }))}
        />
        <IconButton label={t("page.trash")} onClick={() => run(notes.trashPage(page.id))}>
          <Trash2 />
        </IconButton>
      </span>
    </>
  );
}

const ROW =
  "group relative flex w-full cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 text-left outline-offset-0 transition-colors hover:bg-soft";

function Row({ page }: { page: PageSummary }) {
  const open = useOpenNote();
  return (
    <li
      role="button"
      tabIndex={0}
      data-day-item={page.id}
      onClick={() => open(page)}
      onKeyDown={(e) => e.key === "Enter" && open(page)}
      className={ROW}
    >
      <RowBody page={page} />
    </li>
  );
}

/** Same row, which can also be dropped on a calendar day (see DayDnd). */
function DraggableRow({ page }: { page: PageSummary }) {
  const open = useOpenNote();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: page.id, data: { page } });
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-day-item={page.id}
      onClick={() => open(page)}
      onKeyDown={(e) => e.key === "Enter" && open(page)}
      className={`${ROW} active:cursor-grabbing ${isDragging ? "opacity-40" : ""}`}
    >
      <RowBody page={page} />
    </li>
  );
}

/** What follows the pointer while a note is dragged. */
export function DayNoteGhost({ page }: { page: PageSummary }) {
  const { t } = useI18n();
  return (
    <div className="flex h-11 w-[300px] cursor-grabbing items-center gap-3 rounded-xl border border-line bg-white px-3 shadow-[0_8px_24px_rgba(0,0,0,0.12)]">
      <PageIcon className="text-faint" />
      <span className="truncate font-medium">{page.title || t("common.untitled")}</span>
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
    await notes.createPage("inbox", title, date);
    bump();
    ref.current?.focus();
  };

  return (
    <label className="flex h-10 cursor-text items-center gap-3 rounded-xl px-3 text-faint transition-colors hover:text-muted">
      <Plus aria-hidden className="size-[15px] shrink-0" strokeWidth={1.8} />
      <input
        ref={ref}
        value={draft}
        data-day-input={date}
        placeholder={t("day.add")}
        aria-label={t("day.add")}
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
 * The notes planned on one day, with a quiet line to add more (a new note on that day).
 * `draggable` lets rows be dropped on calendar days; it needs a DayDnd parent.
 */
export function DayList({ date, pages, draggable = false }: { date: string; pages: PageSummary[]; draggable?: boolean }) {
  const RowKind = draggable ? DraggableRow : Row;
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col">
        {pages.map((page) => (
          <RowKind key={page.id} page={page} />
        ))}
      </ul>
      <AddRow date={date} />
    </div>
  );
}
