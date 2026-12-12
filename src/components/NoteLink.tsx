import { FileText, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { useRoute } from "../lib/route";
import type { NoteRef } from "./sessionDraft";

/**
 * A note of a session, opening the note (or doing `onOpen`, which opens it its
 * own way). It sits inside rows that open or drag the session on a press: its
 * own presses stop here.
 */
export function NoteLink({ note, onOpen, className = "max-w-[240px]" }: { note: NoteRef; onOpen?: () => void; className?: string }) {
  const { t } = useI18n();
  const { go } = useRoute();
  const title = note.title || t("common.untitled");
  return (
    <button
      type="button"
      data-note-link={note.id}
      title={note.trashed ? t("session.noteTrashed", { title }) : t("session.openNote", { title })}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (onOpen) onOpen();
        else go({ view: "page", id: note.id, place: note.space_id ?? "inbox" });
      }}
      className={`flex min-w-0 items-center gap-1 underline-offset-2 transition-colors hover:underline ${note.trashed ? "rounded border border-danger/30 bg-danger-bg px-1 text-danger" : "rounded-sm hover:text-ink"} ${className}`}
    >
      {note.trashed ? <Trash2 aria-hidden className="size-3 shrink-0" /> : <FileText aria-hidden className="size-3 shrink-0" />}
      <span className="truncate">{title}</span>
    </button>
  );
}
