import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Bell, BellOff, Search, Trash2, X } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, type SearchHit } from "../lib/notes";
import { useRoute } from "../lib/route";
import {
  COLORS,
  TINT,
  formatDuration,
  fromMin,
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
import { DatePicker } from "./DatePicker";
import { RepeatPicker } from "./RepeatPicker";
import { TimePicker } from "./TimePicker";
import { Button, ConfirmDialog, IconButton, Popover, useFloating } from "./ui";

/** A note in the editor: enough to show its chip and find its project. */
export type NoteRef = { id: number; title: string; space_id: number | null };

/** What the editor opens with: a session to change, or a new one. */
export type EditorOpen = {
  session?: Session;
  input: SessionInput;
  pages: NoteRef[];
};

/** A slot picked on a day while the editor is open: it takes its day, and its times when it has some. */
export type Slot = { day: string; start?: string; end?: string; n: number };

export function newInput(day: string, start: string | null = null, end: string | null = null): SessionInput {
  return { title: "", day, start, end, color: null, page_ids: [], alert_start: start !== null, alert_end: false };
}

/** What a series copies to its sessions: all but the day. */
const template = (i: SessionInput) =>
  JSON.stringify([i.title.trim(), i.start, i.end, i.color, i.page_ids, i.alert_start, i.alert_end]);

/** For a session of a series: this one only, or this one and the next ones. */
type Scope = "this" | "following";

/** Find notes by title or text and add them; a chip opens its note, its cross removes it. */
function NotePicker({
  pages,
  onChange,
  onOpen,
}: {
  pages: NoteRef[];
  onChange: (pages: NoteRef[]) => void;
  onOpen: (note: NoteRef) => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);
  const field = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const shown = open && hits.length > 0;
  useFloating(field, list, shown, { match: true });

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      notes
        .search(query, 6)
        .then((h) => alive && (setHits(h.filter((x) => !pages.some((p) => p.id === x.id))), setActive(0)))
        .catch(() => alive && setHits([]));
    }, 80);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query, open, pages]);

  const add = (h: SearchHit) => {
    onChange([...pages, { id: h.id, title: h.title, space_id: h.space_id }]);
    setQuery("");
  };

  return (
    <div className="flex flex-col gap-1.5">
      {pages.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {pages.map((p) => (
            <li key={p.id} className="flex h-6 items-center gap-1 rounded-md bg-soft pr-0.5 pl-2 text-[12px]">
              <button
                type="button"
                data-note-link={p.id}
                title={t("session.openNote", { title: p.title || t("common.untitled") })}
                onClick={() => onOpen(p)}
                className="max-w-[200px] truncate underline-offset-2 hover:underline"
              >
                {p.title || t("common.untitled")}
              </button>
              <button
                type="button"
                aria-label={t("session.removeNote", { title: p.title || t("common.untitled") })}
                onClick={() => onChange(pages.filter((x) => x.id !== p.id))}
                className="grid size-5 place-items-center rounded text-faint hover:bg-soft-2 hover:text-ink"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div ref={field} className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-[14px] -translate-y-1/2 text-faint" />
        <input
          value={query}
          role="combobox"
          aria-expanded={shown}
          aria-label={t("session.addNote")}
          placeholder={t("session.addNote")}
          data-session-notes
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (hits.length ? (a + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length : 0));
            } else if (e.key === "Enter" && hits[active]) {
              e.preventDefault();
              e.stopPropagation();
              add(hits[active]);
            }
          }}
          className="h-8 w-full rounded-lg bg-soft pr-2 pl-7 text-[13px] outline-none placeholder:text-faint focus:bg-soft-2"
        />
        {shown && (
          <ul
            ref={list}
            role="listbox"
            onMouseDown={(e) => e.preventDefault()}
            className="animate-pop fixed z-50 flex flex-col rounded-xl border border-line bg-white p-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
          >
            {hits.map((h, i) => (
              <li key={h.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  onClick={() => add(h)}
                  onMouseEnter={() => setActive(i)}
                  className={`flex w-full flex-col rounded-lg px-2.5 py-1.5 text-left text-[13px] ${i === active ? "bg-soft" : ""}`}
                >
                  <span className="truncate font-medium">{h.title || t("common.untitled")}</span>
                  {h.space_name && <span className="truncate text-[11px] text-muted">{h.space_name}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Swatch({
  color,
  label,
  checked,
  onClick,
}: {
  color: Color | "gray";
  label: string;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{ background: TINT[color].bg, color: TINT[color].ink }}
      className={`grid size-[22px] place-items-center rounded-full transition-shadow ${
        checked ? "shadow-[0_0_0_2px_#fff,0_0_0_3.5px_currentColor]" : "hover:shadow-[0_0_0_2px_#fff,0_0_0_3.5px_var(--color-line-strong)]"
      }`}
    >
      <span className="size-2.5 rounded-full" style={{ background: TINT[color].ink }} />
    </button>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="text-[12px] font-medium text-muted">{label}</h3>
      {children}
    </section>
  );
}

/** A bell that rings at the start or the end, on or off. */
function Ring({
  on,
  disabled,
  label,
  hint,
  onChange,
  ...rest
}: { on: boolean; disabled: boolean; label: string; hint: string; onChange: (on: boolean) => void } & Record<`data-${string}`, boolean>) {
  const Icon = on && !disabled ? Bell : BellOff;
  return (
    <button
      type="button"
      {...rest}
      aria-pressed={on && !disabled}
      aria-label={hint}
      title={hint}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={`inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[12px] whitespace-nowrap transition-colors disabled:opacity-40 [&>svg]:size-[13px] ${
        on && !disabled ? "border-line-strong bg-white text-ink" : "border-dashed border-line text-faint hover:text-muted"
      }`}
    >
      <Icon aria-hidden />
      {label}
    </button>
  );
}

/**
 * Creates or changes a session, in a panel beside the day: title, day and times,
 * how it repeats (and until when), notes, then colour and bells. A session opens
 * to read, with no save button: one shows once something changed. Enter saves;
 * Escape or the cross leaves it as it was, and so does a press outside while
 * nothing changed (with changes, the save button nudges instead). Presses on
 * `[data-keeps-editor]` (the day it plans on) are not outside. A note opens from
 * its chip, what changed saved first. A slot picked on the day meanwhile
 * (`slot`) becomes its day and times (a day alone: its day); `onDraft` follows each change, so the day
 * can show where it would go. For a session of a series, a change the series
 * would copy asks whether it is for this one or for the next ones too.
 *
 * `docked`: it fills the place its parent gives it; otherwise it slides in at the
 * right edge of the window.
 */
export function SessionEditor({
  open,
  onClose,
  docked = false,
  slot,
  onDraft,
}: {
  open: EditorOpen;
  onClose: () => void;
  docked?: boolean;
  slot?: Slot | null;
  onDraft?: (draft: SessionInput) => void;
}) {
  const { t } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const box = useRef<HTMLElement>(null);
  const { data: spaces = [] } = useData(notes.spaces, []);
  const [draft, setDraft] = useState(open.input);
  const [pages, setPages] = useState(open.pages);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const session = open.session;
  const [repeat, setRepeat] = useState<Repeat | null>(session?.repeat ?? null);
  /** Asking "this one or the next ones too?" before saving or deleting. */
  const [ask, setAsk] = useState<"save" | "delete" | null>(null);
  /** Asking before deleting time worked: with the next ones of its series, or not. */
  const [confirm, setConfirm] = useState<boolean | null>(null);
  const title = useRef<HTMLInputElement>(null);
  const started = !!session && isActive(session);
  const timed = draft.start !== null;
  const dirty =
    JSON.stringify([draft, pages.map((p) => p.id)]) !== JSON.stringify([open.input, open.pages.map((p) => p.id)]) ||
    !sameRepeat(repeat, session?.repeat ?? null);
  /** Bumped to nudge the save button: a press outside with changes to keep. */
  const [nudge, setNudge] = useState(0);
  /** Where to go once saved: a note opened from its chip. */
  const then = useRef<(() => void) | null>(null);

  // Escape on the way back up, so the lists inside (time, date, notes) close first.
  useEffect(() => {
    if (confirm !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, onClose]);
  // A press outside leaves it, unless there is something to save.
  const outside = useRef<() => void>(null);
  outside.current = () => (dirty ? setNudge((n) => n + 1) : onClose());
  useEffect(() => {
    if (confirm !== null) return;
    const onDown = (e: PointerEvent) => {
      const at = e.target as Element;
      if (box.current?.contains(at) || at.closest("[data-keeps-editor], [data-tauri-drag-region], [role=alertdialog]")) return;
      outside.current?.();
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [confirm]);
  useEffect(() => title.current?.focus(), []);
  const drafted = useRef(onDraft);
  drafted.current = onDraft;
  useEffect(() => drafted.current?.(draft), [draft]);
  // A slot picked on the day: its day and times; a session given a time rings.
  useEffect(() => {
    if (!slot || started) return;
    const { start, end } = slot;
    if (start === undefined || end === undefined) return setDay(slot.day);
    setDraft((d) => ({ ...d, day: slot.day, start, end, alert_start: d.start === null ? true : d.alert_start }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slot?.n]);

  const auto = (spaces.find((s) => s.id === pages[0]?.space_id)?.color ?? "gray") as Color | "gray";
  const color = draft.color ?? auto;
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
  const length = draft.start && draft.end ? toMin(draft.end) - toMin(draft.start) : 0;

  const save = async (scope?: Scope) => {
    if (busy) return;
    if (!dirty && session) {
      onClose();
      then.current?.();
      return;
    }
    const input = { ...draft, page_ids: pages.map((p) => p.id) };
    let run: () => Promise<Session>;
    if (!session) run = () => sessions.create(input, repeat);
    else if (!session.series_id)
      run = () => (repeat ? sessions.updateFollowing(session.id, input, repeat) : sessions.update(session.id, input));
    // A new way to repeat is for the series, from this one on.
    else if (!sameRepeat(repeat, session.repeat)) run = () => sessions.updateFollowing(session.id, input, repeat);
    // Only moved: the series has nothing to copy.
    else if (template(input) === template(open.input)) run = () => sessions.update(session.id, input);
    else if (!scope) return setAsk("save");
    else
      run = () =>
        scope === "following" ? sessions.updateFollowing(session.id, input, repeat) : sessions.update(session.id, input);
    setBusy(true);
    setError("");
    try {
      await run();
      bump();
      onClose();
      then.current?.();
    } catch (e) {
      setError(String(e));
      setAsk(null);
      then.current = null;
    } finally {
      setBusy(false);
    }
  };
  const remove = async (following: boolean) => {
    if (!session) return;
    await sessions.remove(session.id, following);
    bump();
    onClose();
  };
  // Opening a note leaves the editor: what changed is saved first.
  const openNote = (p: NoteRef) => {
    then.current = () => go({ view: "page", id: p.id, place: p.space_id ?? "inbox" });
    void save();
  };
  const deleting = (following: boolean) => (session?.worked_secs ? setConfirm(following) : void remove(following));

  return (
    <>
      <aside
        ref={box}
        role="dialog"
        aria-label={session ? session.title : t("session.new")}
        data-session-editor={session?.id ?? "new"}
        className={`flex min-h-0 flex-col bg-white ${
          docked
            ? "h-full rounded-2xl border border-line"
            : "animate-slide-in fixed top-9 right-0 bottom-0 z-40 w-[360px] border-l border-line shadow-[-16px_0_40px_-20px_rgba(0,0,0,0.25)]"
        }`}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && (e.target as HTMLElement).tagName === "INPUT" && !e.defaultPrevented) {
            const t = e.target as HTMLInputElement;
            // Enter in a list (time, notes) picks from it.
            if (t.getAttribute("aria-expanded") === "true") return;
            e.preventDefault();
            void save();
          }
        }}
      >
        <header className="flex h-11 shrink-0 items-center justify-between border-b border-line pr-2 pl-4">
          <span className="text-[12px] font-medium text-muted">{session ? t("session.edit") : t("session.new")}</span>
          <IconButton label={t("common.close")} data-session-close onClick={onClose}>
            <X />
          </IconButton>
        </header>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-4 py-4">
          <input
            ref={title}
            value={draft.title}
            data-session-title
            aria-label={t("session.title")}
            placeholder={pages[0]?.title || t("session.titlePlaceholder")}
            onChange={(e) => set({ title: e.target.value })}
            className="w-full bg-transparent font-head text-[20px] font-semibold tracking-[-0.015em] outline-none placeholder:text-faint focus-visible:outline-none"
          />

          <Section label={t("session.when")}>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={started ? "pointer-events-none opacity-50" : ""}>
                <DatePicker
                  value={draft.day}
                  clearable={false}
                  align="left"
                  label={t("session.when")}
                  onChange={(day) => day && setDay(day)}
                />
              </span>
              <div role="radiogroup" aria-label={t("session.when")} className="ml-auto flex gap-0.5 rounded-lg bg-soft p-0.5">
                {[false, true].map((on) => (
                  <button
                    key={String(on)}
                    type="button"
                    role="radio"
                    aria-checked={timed === on}
                    disabled={started}
                    onClick={() => setTimed(on)}
                    className={`rounded-md px-2 py-0.5 text-[12px] transition-colors ${
                      timed === on ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
                    }`}
                  >
                    {on ? t("session.atTimes") : t("session.anyTime")}
                  </button>
                ))}
              </div>
            </div>
            {timed && (
              <div className="flex items-center gap-1.5">
                <span className={started ? "pointer-events-none opacity-50" : ""}>
                  <TimePicker value={draft.start!} aria-label={t("session.from")} data-session-start onChange={setStart} />
                </span>
                <span className="text-faint">→</span>
                <TimePicker value={draft.end!} aria-label={t("session.to")} data-session-end onChange={(end) => set({ end })} />
                {length > 0 && <span className="ml-1 text-[12px] text-muted tabular-nums">{formatDuration(t, length * 60)}</span>}
              </div>
            )}
          </Section>

          <Section label={t("session.repeat")}>
            <RepeatPicker day={draft.day} value={repeat} onChange={setRepeat} />
          </Section>

          <Section label={t("session.notes")}>
            <NotePicker pages={pages} onChange={setPages} onOpen={openNote} />
          </Section>

          {error && (
            <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-[12px] text-danger">
              {error}
            </p>
          )}
        </div>

        {ask ? (
          <div
            key={nudge}
            data-session-scope={ask}
            className={`flex shrink-0 flex-col gap-2 border-t border-line px-4 py-3 ${nudge ? "animate-nudge" : "animate-pop"}`}
          >
            <span className="text-[12px] text-muted">{t(ask === "save" ? "session.scopeSave" : "session.scopeDelete")}</span>
            <div className="flex gap-2">
              {(["this", "following"] as const).map((scope) => (
                <Button
                  key={scope}
                  data-scope={scope}
                  disabled={busy}
                  variant={ask === "save" && scope === "following" ? "primary" : "secondary"}
                  className={`justify-center whitespace-nowrap ${scope === "following" ? "flex-1" : ""} ${ask === "delete" ? "text-danger" : ""}`}
                  onClick={() => (ask === "save" ? void save(scope) : deleting(scope === "following"))}
                >
                  {t(scope === "this" ? "session.scopeThis" : "session.scopeFollowing")}
                </Button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => {
                setAsk(null);
                then.current = null;
              }}
              className="self-center text-[12px] text-faint hover:text-muted"
            >
              {t("common.cancel")}
            </button>
          </div>
        ) : (
          <footer className="flex shrink-0 items-center gap-1.5 border-t border-line px-3 py-3">
            <Popover
              align="left"
              side="top"
              label={t("session.color")}
              className="p-2.5"
              trigger={(p) => (
                <button
                  type="button"
                  {...p}
                  data-session-color
                  aria-label={`${t("session.color")}: ${draft.color ? t(`color.${draft.color}`) : t("session.colorAuto")}`}
                  title={t("session.color")}
                  className="grid size-7 place-items-center rounded-md hover:bg-soft"
                >
                  <span className="size-3.5 rounded-full" style={{ background: TINT[color].ink }} />
                </button>
              )}
            >
              {(close) => (
                <div role="radiogroup" aria-label={t("session.color")} className="flex items-center gap-1">
                  <Swatch color={auto} label={t("session.colorAuto")} checked={draft.color === null} onClick={() => (set({ color: null }), close())} />
                  <span aria-hidden className="mx-1 h-5 w-px bg-line" />
                  {COLORS.map((c) => (
                    <Swatch key={c} color={c} label={t(`color.${c}`)} checked={draft.color === c} onClick={() => (set({ color: c }), close())} />
                  ))}
                </div>
              )}
            </Popover>
            <span title={timed ? undefined : t("session.ringNeedsTime")} className="flex gap-1">
              <Ring
                data-session-ring-start
                on={draft.alert_start}
                disabled={!timed || started}
                label={t("session.ringStartShort")}
                hint={t("session.ringStart")}
                onChange={(alert_start) => set({ alert_start })}
              />
              <Ring data-session-ring-end on={draft.alert_end} disabled={!timed} label={t("session.ringEndShort")} hint={t("session.ringEnd")} onChange={(alert_end) => set({ alert_end })} />
            </span>
            <span className="ml-auto flex items-center gap-1.5">
              {session && (
                <IconButton
                  label={t("session.delete")}
                  data-session-delete
                  onClick={() => (session.series_id ? setAsk("delete") : deleting(false))}
                >
                  <Trash2 />
                </IconButton>
              )}
              {(dirty || !session) && (
                <Button
                  key={nudge}
                  variant="primary"
                  className={nudge ? "animate-nudge" : "animate-pop"}
                  data-session-save
                  disabled={busy}
                  onClick={() => void save()}
                >
                  {session ? t("session.save") : t("session.create")}
                </Button>
              )}
            </span>
          </footer>
        )}
      </aside>
      {confirm !== null && (
        <ConfirmDialog
          title={t("session.delete")}
          body={t("session.deleteConfirm")}
          confirmLabel={t("common.delete")}
          onConfirm={() => void remove(confirm)}
          onClose={() => setConfirm(null)}
        />
      )}
    </>
  );
}
