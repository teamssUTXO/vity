import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes } from "../lib/notes";
import { useRoute } from "../lib/route";
import { SHORTCUTS, matches } from "../lib/shortcuts";
import {
  formatDuration,
  fromMin,
  inputOf,
  isActive,
  sameRepeat,
  sessions,
  toMin,
  weekdayBit,
  type Color,
  type Repeat,
  type Session,
  type SessionInput,
} from "../lib/sessions";
import { toast } from "../lib/toast";
import { whenLabel } from "../lib/useMoveSession";
import { DatePicker } from "./DatePicker";
import { TimePicker } from "./TimePicker";
import { Button, ConfirmDialog, Segmented } from "./ui";

/** A note of a session: enough to show its chip and find its project. */
export type NoteRef = { id: number; title: string; space_id: number | null; trashed?: boolean };

/** What a session holds while being changed. */
export type DraftState = { input: SessionInput; pages: NoteRef[]; repeat: Repeat | null };

/**
 * What a session card or editor opens with: a session to change (or none: a new
 * one), as it is saved; `from`, what was already changed elsewhere (a card
 * handing over to the full editor).
 */
export type EditorOpen = { session?: Session; input: SessionInput; pages: NoteRef[]; from?: DraftState };

export function newInput(day: string, start: string | null = null, end: string | null = null): SessionInput {
  return { title: "", day, start, end, color: null, page_ids: [], alert_start: start !== null, alert_end: false };
}

/** What a series copies to its sessions: all but the day. */
const template = (i: SessionInput) =>
  JSON.stringify([i.title.trim(), i.start, i.end, i.color, i.page_ids, i.alert_start, i.alert_end]);

/** For a session of a series: this one only, or this one and the next ones. */
type Scope = "this" | "following";

/** The click that ends a press already handled (a press that only nudged) goes nowhere. */
function swallowClick() {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  window.addEventListener("pointerup", () => setTimeout(() => window.removeEventListener("click", stop, true)), { capture: true, once: true });
}

/**
 * A session being planned or changed, for its card and its full editor: the
 * draft and its helpers, saving (asking, for a session of a series, whether a
 * change is for the next ones too), deleting, and how it is left.
 *
 * Escape leaves it as it was. A press outside leaves it while nothing changed
 * (and goes on to what it pressed); with changes, the press stops there and the
 * save button nudges (`nudge`). Saving or planning says so, with a way back
 * when one is sure. `onDraft` follows each change, so a day can show where it
 * would go.
 */
export function useSessionDraft(open: EditorOpen, onClose: () => void, onDraft?: (draft: SessionInput) => void) {
  const { t, intl } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const box = useRef<HTMLElement>(null);
  const { data: spaces = [] } = useData(notes.spaces, []);
  const session = open.session;
  const [draft, setDraft] = useState(open.from?.input ?? open.input);
  const [pages, setPages] = useState(open.from?.pages ?? open.pages);
  const [repeat, setRepeat] = useState<Repeat | null>(open.from ? open.from.repeat : (session?.repeat ?? null));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** Asking "this one or the next ones too?" before saving or deleting. */
  const [ask, setAsk] = useState<"save" | "delete" | null>(null);
  /** Asking before deleting time worked: with the next ones of its series, or not. */
  const [confirm, setConfirm] = useState<boolean | null>(null);
  /** Bumped to nudge the save button: a press outside with changes to keep. */
  const [nudge, setNudge] = useState(0);
  /** Where to go once saved: a note opened from its chip. */
  const then = useRef<(() => void) | null>(null);
  const started = !!session && isActive(session);
  const timed = draft.start !== null;
  const dirty =
    JSON.stringify([draft, pages.map((p) => p.id)]) !== JSON.stringify([open.input, open.pages.map((p) => p.id)]) ||
    !sameRepeat(repeat, session?.repeat ?? null);

  // Escape on the way back up, so the lists inside (time, date, notes) close first.
  useEffect(() => {
    if (confirm !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, onClose]);
  const outside = useRef<(e: PointerEvent) => void>(null);
  outside.current = (e) => {
    if (!dirty) return onClose();
    e.preventDefault();
    e.stopPropagation();
    swallowClick();
    setNudge((n) => n + 1);
  };
  useEffect(() => {
    if (confirm !== null) return;
    // Captured first, so a press that only nudges reaches nothing under it.
    const onDown = (e: PointerEvent) => {
      const at = e.target as Element;
      if (box.current?.contains(at) || at.closest("[data-tauri-drag-region], [role=alertdialog], [data-toaster]")) return;
      outside.current?.(e);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => window.removeEventListener("pointerdown", onDown, true);
  }, [confirm]);
  const drafted = useRef(onDraft);
  drafted.current = onDraft;
  useEffect(() => drafted.current?.(draft), [draft]);

  const auto = (spaces.find((s) => s.id === pages[0]?.space_id)?.color ?? "gray") as Color | "gray";
  const set = (patch: Partial<SessionInput>) => setDraft((d) => ({ ...d, ...patch }));
  // "Every week" follows the day it is on.
  const setDay = (day: string) => {
    if (repeat?.weekdays === weekdayBit(draft.day)) setRepeat({ ...repeat, weekdays: weekdayBit(day) });
    set({ day });
  };
  const setTimed = (on: boolean) => {
    if (!on) return set({ start: null, end: null, alert_start: false, alert_end: false });
    const start = 9 * 60;
    set({ start: fromMin(start), end: fromMin(start + 60), alert_start: true });
  };
  // Moving the start keeps the length; the end never comes before the start.
  const setStart = (start: string) => {
    const len = draft.start && draft.end ? toMin(draft.end) - toMin(draft.start) : 60;
    set({ start, end: fromMin(Math.min(toMin(start) + len, 24 * 60 - 1)) });
  };

  const save = async (scope?: Scope) => {
    if (busy) return;
    if (!dirty && session) {
      onClose();
      then.current?.();
      return;
    }
    const input = { ...draft, page_ids: pages.map((p) => p.id) };
    /** Only a plain change of one session goes back for sure. */
    let single = false;
    let run: () => Promise<Session>;
    if (!session) run = () => sessions.create(input, repeat);
    else if (!session.series_id) {
      single = !repeat;
      run = () => (repeat ? sessions.updateFollowing(session.id, input, repeat) : sessions.update(session.id, input));
    }
    // A new way to repeat is for the series, from this one on.
    else if (!sameRepeat(repeat, session.repeat)) run = () => sessions.updateFollowing(session.id, input, repeat);
    // Only moved: the series has nothing to copy.
    else if (template(input) === template(open.input)) {
      single = true;
      run = () => sessions.update(session.id, input);
    } else if (!scope) return setAsk("save");
    else {
      single = scope === "this";
      run = () =>
        scope === "following" ? sessions.updateFollowing(session.id, input, repeat) : sessions.update(session.id, input);
    }
    setBusy(true);
    setError("");
    try {
      const saved = await run();
      bump();
      onClose();
      if (!session) {
        const title = saved.title || pages[0]?.title || t("common.untitled");
        toast(t("toast.planned", { title, when: whenLabel(intl, saved.day, saved.start) }), () => sessions.remove(saved.id, true));
      } else toast(t("toast.saved"), single ? () => sessions.update(session.id, inputOf(session)) : undefined);
      then.current?.();
    } catch (e) {
      setError(String(e));
      setAsk(null);
      then.current = null;
    } finally {
      setBusy(false);
    }
  };
  // Deleted, with a way back when it comes back as it was: no series, no time worked.
  const remove = async (following: boolean) => {
    if (!session) return;
    await sessions.remove(session.id, following);
    bump();
    onClose();
    const back = !session.series_id && !session.worked_secs;
    toast(t("toast.deleted", { title: session.title }), back ? () => sessions.create(inputOf(session)) : undefined);
  };
  // Opening a note leaves it: what changed is saved first.
  const openNote = (p: NoteRef) => {
    then.current = () => go({ view: "page", id: p.id, place: p.space_id ?? "inbox" });
    void save();
  };
  const deleting = (following: boolean) => (session?.worked_secs ? setConfirm(following) : void remove(following));
  /** Its bin, or Delete: for a session of a series, asks which ones first. */
  const trash = () => (session?.series_id ? setAsk("delete") : deleting(false));
  const trashed = useRef(trash);
  trashed.current = trash;
  // Delete (Suppr) deletes the session open here, unless it is typed in a field, a list or the note.
  useEffect(() => {
    if (!session || confirm !== null || ask) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || !matches(e, SHORTCUTS.deleteSession.keys)) return;
      const at = e.target as HTMLElement | null;
      if (at?.closest("input, textarea, select, [contenteditable=true], [role=menu], [role=listbox]")) return;
      if (document.querySelector("[aria-modal=true]")) return;
      e.preventDefault();
      trashed.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [session, confirm, ask]);
  const cancelAsk = () => {
    setAsk(null);
    then.current = null;
  };
  /** Enter in a field, or on a choice just made (any time, at set times), saves; in an open list (time, notes) it picks from it. */
  const onEnter = (e: ReactKeyboardEvent) => {
    const at = e.target as HTMLElement;
    if (e.key !== "Enter" || e.shiftKey || e.defaultPrevented) return;
    if (at.tagName !== "INPUT" && at.getAttribute("role") !== "radio") return;
    if (at.getAttribute("aria-expanded") === "true") return;
    e.preventDefault();
    void save();
  };

  return {
    box, session, draft, pages, setPages, repeat, setRepeat, error, busy, ask, setAsk, cancelAsk, confirm, setConfirm,
    nudge, started, timed, dirty, auto,
    set, setDay, setTimed, setStart, save, remove, deleting, trash, openNote, onEnter,
    /** For "more options": the editor goes on from here. */
    state: (): DraftState => ({ input: draft, pages, repeat }),
  };
}

export type Draft = ReturnType<typeof useSessionDraft>;

/** Its day, at no set time or at set times, and those times with their length. */
export function WhenFields({ d }: { d: Draft }) {
  const { t } = useI18n();
  const length = d.draft.start && d.draft.end ? toMin(d.draft.end) - toMin(d.draft.start) : 0;
  return (
    <>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={d.started ? "pointer-events-none opacity-50" : ""}>
          <DatePicker value={d.draft.day} clearable={false} align="left" label={t("session.when")} onChange={(day) => day && d.setDay(day)} />
        </span>
        <Segmented
          label={t("session.when")}
          size="sm"
          className="ml-auto"
          value={d.timed ? "timed" : "any"}
          onChange={(v) => d.setTimed(v === "timed")}
          options={(["any", "timed"] as const).map((v) => ({
            value: v,
            label: v === "timed" ? t("session.atTimes") : t("session.anyTime"),
            "data-session-timed": v === "timed",
            disabled: d.started,
          }))}
        />
      </div>
      {d.timed && (
        <div className="flex items-center gap-1.5">
          <span className={d.started ? "pointer-events-none opacity-50" : ""}>
            <TimePicker value={d.draft.start!} aria-label={t("session.from")} data-session-start onChange={d.setStart} />
          </span>
          <span className="text-muted">→</span>
          <TimePicker value={d.draft.end!} aria-label={t("session.to")} data-session-end onChange={(end) => d.set({ end })} />
          {length > 0 && <span className="ml-1 text-[12px] text-muted tabular-nums">{formatDuration(t, length * 60)}</span>}
        </div>
      )}
    </>
  );
}

/** In place of the actions: "this one, or the next ones too?" for a session of a series. */
export function ScopeQuestion({ d, className = "" }: { d: Draft; className?: string }) {
  const { t } = useI18n();
  if (!d.ask) return null;
  const ask = d.ask;
  return (
    <div key={d.nudge} data-session-scope={ask} className={`flex shrink-0 flex-col gap-2 ${d.nudge ? "animate-nudge" : "animate-pop"} ${className}`}>
      <span className="text-[12px] text-muted">{t(ask === "save" ? "session.scopeSave" : "session.scopeDelete")}</span>
      <div className="flex gap-2">
        {(["this", "following"] as const).map((scope) => (
          <Button
            key={scope}
            data-scope={scope}
            disabled={d.busy}
            variant={ask === "save" && scope === "following" ? "primary" : "secondary"}
            className={`justify-center whitespace-nowrap ${scope === "following" ? "flex-1" : ""} ${ask === "delete" ? "text-danger" : ""}`}
            onClick={() => (ask === "save" ? void d.save(scope) : d.deleting(scope === "following"))}
          >
            {t(scope === "this" ? "session.scopeThis" : "session.scopeFollowing")}
          </Button>
        ))}
      </div>
      <button type="button" onClick={d.cancelAsk} className="self-center text-[12px] text-muted hover:text-ink">
        {t("common.cancel")}
      </button>
    </div>
  );
}

/** Save (or plan): shown once something changed, nudged by a press outside. */
export function SaveButton({ d }: { d: Draft }) {
  const { t } = useI18n();
  if (!d.dirty && d.session) return null;
  return (
    <Button
      key={d.nudge}
      variant="primary"
      className={d.nudge ? "animate-nudge" : "animate-pop"}
      data-session-save
      disabled={d.busy}
      onClick={() => void d.save()}
    >
      {d.session ? t("session.save") : t("session.create")}
    </Button>
  );
}

/** Deleting time worked asks first. */
export function DeleteConfirm({ d }: { d: Draft }) {
  const { t } = useI18n();
  if (d.confirm === null) return null;
  const following = d.confirm;
  return (
    <ConfirmDialog
      title={t("session.delete")}
      body={t("session.deleteConfirm")}
      confirmLabel={t("common.delete")}
      onConfirm={() => void d.remove(following)}
      onClose={() => d.setConfirm(null)}
    />
  );
}

/** Its error, if saving failed. */
export function DraftError({ d }: { d: Draft }) {
  if (!d.error) return null;
  return (
    <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-[12px] text-danger">
      {d.error}
    </p>
  );
}
