import { useRef, useState } from "react";
import { Check, CornerDownRight, FileText, Plus } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { formatDay } from "../lib/dates";
import { TINT, colorOf, endMin, formatDuration, fromMin, sessions, workedSecs, type Session } from "../lib/sessions";
import { useDraggableSession } from "./NoteDnd";
import { RepeatMark } from "./RepeatPicker";
import { newInput } from "./SessionEditor";

/** One session of the day: its time, colour, title, notes, and how it went. */
function Row({ session, onOpen }: { session: Session; onOpen: (s: Session, anchor: DOMRect) => void }) {
  const { t, intl } = useI18n();
  const { attributes, listeners, setNodeRef, isDragging } = useDraggableSession(session);
  const s = session;
  const over = s.state === "done" || s.state === "stopped";
  const faded = s.state === "skipped" || s.state === "missed";
  const worked = workedSecs(s);
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      data-day-session={s.id}
      onClick={(e) => onOpen(s, e.currentTarget.getBoundingClientRect())}
      onKeyDown={(e) => e.key === "Enter" && onOpen(s, e.currentTarget.getBoundingClientRect())}
      className={`group flex cursor-pointer items-start gap-3 rounded-xl px-3 py-2.5 transition-colors hover:bg-soft active:cursor-grabbing ${
        isDragging ? "opacity-40" : ""
      }`}
    >
      <span className="w-[92px] shrink-0 pt-px text-[13px] whitespace-nowrap text-muted tabular-nums">
        {s.start ? `${s.start}–${fromMin(endMin(s)!)}` : t("session.anyTime")}
      </span>
      <span aria-hidden className="mt-[7px] size-2 shrink-0 rounded-full" style={{ background: TINT[colorOf(s)].ink }} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2">
          <span className={`truncate font-medium ${over || faded ? "text-faint" : ""} ${s.state === "done" ? "line-through" : ""}`}>
            {s.title}
          </span>
          {s.repeat && <RepeatMark repeat={s.repeat} className="text-faint" />}
          {s.carried_from && s.state === "planned" && (
            <span title={t("session.carriedHint", { day: formatDay(s.carried_from, intl) })} className="flex shrink-0 items-center gap-1 text-xs text-warn">
              <CornerDownRight aria-hidden className="size-3" />
              {t("session.carried", { day: formatDay(s.carried_from, intl) })}
            </span>
          )}
        </span>
        {s.pages.length > 0 && (
          <span className="flex min-w-0 items-center gap-1 text-[13px] text-muted">
            <FileText aria-hidden className="size-3 shrink-0" />
            <span className="truncate">{s.pages.map((p) => p.title || t("common.untitled")).join(", ")}</span>
          </span>
        )}
      </span>
      {s.state !== "planned" && (
        <span className={`flex shrink-0 items-center gap-1 pt-px text-[12px] ${s.state === "done" ? "text-ok" : s.state === "running" ? "text-ok" : "text-faint"}`}>
          {s.state === "done" && <Check aria-hidden className="size-3" strokeWidth={3} />}
          {worked >= 60 ? formatDuration(t, worked) : t(`session.state.${s.state}`)}
        </span>
      )}
    </li>
  );
}

/** Quiet "+ Add a session for this day": looks like text until you type. */
function AddRow({ day }: { day: string }) {
  const { t } = useI18n();
  const bump = useBump();
  const [draft, setDraft] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    await sessions.create({ ...newInput(day), title });
    bump();
    ref.current?.focus();
  };
  return (
    <label className="flex h-10 cursor-text items-center gap-3 rounded-xl px-3 text-faint transition-colors hover:text-muted">
      <Plus aria-hidden className="size-[15px] shrink-0" strokeWidth={1.8} />
      <input
        ref={ref}
        value={draft}
        data-day-input={day}
        placeholder={t("calendar.addSession")}
        aria-label={t("calendar.addSession")}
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

/** The sessions of one day (any time first, then by time), and a line to add one. Rows drag onto other days. */
export function SessionList({ day, list, onOpen }: { day: string; list: Session[]; onOpen: (s: Session, anchor: DOMRect) => void }) {
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col">
        {list.map((s) => (
          <Row key={s.id} session={s} onOpen={onOpen} />
        ))}
      </ul>
      <AddRow day={day} />
    </div>
  );
}
