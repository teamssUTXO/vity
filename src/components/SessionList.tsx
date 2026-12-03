import { Check, CornerDownRight, Plus } from "lucide-react";
import { useI18n } from "../i18n";
import { formatDay } from "../lib/dates";
import { TINT, colorOf, endMin, formatDuration, fromMin, workedSecs, type Session } from "../lib/sessions";
import { useDraggableSession } from "./NoteDnd";
import { NoteLink } from "./NoteLink";
import { RepeatMark } from "./RepeatPicker";

/** One session of the day: its time, colour, title, notes, and how it went. */
function Row({ session, onOpen }: { session: Session; onOpen: (s: Session) => void }) {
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
      onClick={() => onOpen(s)}
      onKeyDown={(e) => e.key === "Enter" && onOpen(s)}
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
          <span className="flex min-w-0 items-center gap-3 text-[13px] text-muted">
            {s.pages.map((p) => (
              <NoteLink key={p.id} note={p} />
            ))}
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

/** The sessions of one day (any time first, then by time), and a line to plan one more. Rows drag onto other days. */
export function SessionList({
  list,
  onOpen,
  onAdd,
}: {
  list: Session[];
  onOpen: (s: Session) => void;
  onAdd: () => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col">
      <ul className="flex flex-col">
        {list.map((s) => (
          <Row key={s.id} session={s} onOpen={onOpen} />
        ))}
      </ul>
      <button
        type="button"
        data-day-add
        onClick={onAdd}
        className="flex h-10 items-center gap-3 rounded-xl px-3 text-left text-[13px] text-muted transition-colors hover:bg-soft hover:text-ink"
      >
        <Plus aria-hidden className="size-[15px] shrink-0" strokeWidth={1.8} />
        {t("calendar.addSession")}
      </button>
    </div>
  );
}
