import { useState } from "react";
import { CalendarPlus, Clock } from "lucide-react";
import { useI18n } from "../i18n";
import { useData } from "../lib/data";
import { formatDay, todayIso } from "../lib/dates";
import { formatDuration, inputOf, sessions, workedSecs } from "../lib/sessions";
import { SessionEditor, newInput, type EditorOpen, type NoteRef } from "./SessionEditor";

const ghost =
  "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-faint transition-colors hover:bg-soft hover:text-muted [&>svg]:size-[14px]";

/**
 * A note's sessions, among its properties: its next session (opens it) or "plan a
 * session", and the time spent on it so far.
 */
export function NoteSessions({ note }: { note: NoteRef }) {
  const { t, intl } = useI18n();
  const [editor, setEditor] = useState<EditorOpen | null>(null);
  const { data: list = [] } = useData(() => sessions.forPage(note.id), [note.id]);
  const today = todayIso();
  const next = list
    .filter((s) => s.state === "planned" || s.state === "running" || s.state === "paused")
    .sort((a, b) => a.day.localeCompare(b.day) || (a.start ?? "").localeCompare(b.start ?? ""))[0];
  const spent = list.reduce((sum, s) => sum + workedSecs(s), 0);

  const plan = (anchor: DOMRect) =>
    setEditor({ input: { ...newInput(today), page_ids: [note.id] }, pages: [note], anchor });

  return (
    <>
      {next ? (
        <button
          type="button"
          data-note-next-session={next.id}
          onClick={(e) => setEditor({ session: next, input: inputOf(next), pages: next.pages, anchor: e.currentTarget.getBoundingClientRect() })}
          className="inline-flex h-7 items-center gap-1.5 rounded-md bg-soft px-2 text-[13px] text-ink transition-colors hover:bg-soft-2 [&>svg]:size-[14px]"
        >
          <CalendarPlus aria-hidden className="text-muted" />
          {next.day === today ? t("date.today") : formatDay(next.day, intl)}
          {next.start && <span className="text-muted tabular-nums">{next.start}</span>}
        </button>
      ) : (
        <button type="button" data-note-plan className={ghost} onClick={(e) => plan(e.currentTarget.getBoundingClientRect())}>
          <CalendarPlus aria-hidden />
          {t("page.plan")}
        </button>
      )}
      {spent > 0 && (
        <span title={t("page.timeSpentHint", { count: list.length })} className="inline-flex h-7 items-center gap-1.5 px-2 text-[13px] text-muted">
          <Clock aria-hidden className="size-[14px]" />
          {t("page.timeSpent", { time: formatDuration(t, spent) })}
        </span>
      )}
      {editor && <SessionEditor key={editor.session?.id ?? "new"} open={editor} onClose={() => setEditor(null)} />}
    </>
  );
}
