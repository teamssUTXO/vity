import { useEffect, useMemo, useRef } from "react";
import type { RefObject } from "react";
import { Trash2, X } from "lucide-react";
import { useI18n } from "../i18n";
import { todayIso } from "../lib/dates";
import { TINT, type Session, type SessionInput } from "../lib/sessions";
import { NoteLink } from "./NoteLink";
import { PlayMenu } from "./PlayMenu";
import { DeleteConfirm, DraftError, SaveButton, ScopeQuestion, WhenFields, useSessionDraft, type EditorOpen } from "./sessionDraft";
import { IconButton, useFloating } from "./ui";

/**
 * A card opened on a session, or on a day or hour to plan one: `anchor` is the
 * selector of what it opened on (a cell, a block, a row, a button), found again
 * as the page re-renders. `below`: under it (a button) rather than beside it.
 */
export type CardOpen = EditorOpen & { anchor: string; below?: boolean };

/**
 * The quick way to plan or change a session, right where it was pressed: its
 * title, day and times, its notes; "more options" hands what was typed over to
 * the full editor. Like it, it follows `useSessionDraft`: a save button only once
 * something changed (always to plan a new one), Enter saves, Escape or a press
 * elsewhere (with nothing changed) leaves it. A session of today still to do
 * starts from here (`day`: the sessions of that day, for when it can run until).
 */
export function SessionCard({
  open,
  onClose,
  onMore,
  onDraft,
  day,
}: {
  open: CardOpen;
  onClose: () => void;
  onMore: (open: EditorOpen) => void;
  onDraft?: (draft: SessionInput) => void;
  day?: Session[];
}) {
  const { t } = useI18n();
  const d = useSessionDraft(open, onClose, onDraft);
  const { session } = d;
  const anchor = useMemo(
    () => ({ get current() { return document.querySelector<HTMLElement>(open.anchor); } }) as RefObject<HTMLElement | null>,
    [open.anchor],
  );
  useFloating(anchor, d.box, true, open.below ? { align: "right", gap: 8 } : { side: "beside", gap: 10 });
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => title.current?.focus(), []);
  const startable = session?.state === "planned" && session.day === todayIso() && day && !d.dirty;

  return (
    <>
      <section
        ref={d.box}
        role="dialog"
        aria-label={session ? session.title : t("session.new")}
        data-session-card={session?.id ?? "new"}
        onKeyDown={d.onEnter}
        // Off screen until placed by its anchor.
        className="animate-pop fixed -top-[9999px] left-0 z-50 flex w-[320px] flex-col gap-3 rounded-2xl border border-line bg-white p-3.5 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.22),0_2px_6px_rgba(0,0,0,0.05)]"
      >
        <div className="flex items-center gap-2">
          <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: TINT[d.color].ink }} />
          <input
            ref={title}
            value={d.draft.title}
            data-session-title
            aria-label={t("session.title")}
            placeholder={d.pages[0]?.title || t("session.titlePlaceholder")}
            onChange={(e) => d.set({ title: e.target.value })}
            className="min-w-0 flex-1 bg-transparent font-head text-[18px] font-semibold tracking-[-0.01em] outline-none placeholder:text-faint focus-visible:outline-none"
          />
          <IconButton label={t("common.close")} data-session-close onClick={onClose}>
            <X />
          </IconButton>
        </div>

        <WhenFields d={d} />

        {d.pages.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted">
            {d.pages.map((p) => (
              <NoteLink key={p.id} note={p} onOpen={() => d.openNote(p)} />
            ))}
          </div>
        )}

        <DraftError d={d} />

        {d.ask ? (
          <ScopeQuestion d={d} className="pt-1" />
        ) : (
          <footer className="flex items-center gap-1.5 pt-1">
            <button
              type="button"
              data-session-more
              onClick={() => onMore({ session, input: open.input, pages: open.pages, from: d.state() })}
              className="rounded-md px-2 py-1 text-[13px] text-muted transition-colors hover:bg-soft hover:text-ink"
            >
              {t("session.more")}
            </button>
            {session && (
              <IconButton label={t("session.delete")} data-session-delete onClick={() => (session.series_id ? d.setAsk("delete") : d.deleting(false))}>
                <Trash2 />
              </IconButton>
            )}
            <span className="ml-auto flex items-center gap-1.5">
              {startable && <PlayMenu session={session} day={day} />}
              <SaveButton d={d} />
            </span>
          </footer>
        )}
      </section>
      <DeleteConfirm d={d} />
    </>
  );
}
