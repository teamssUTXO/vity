import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Bell, Check, Search, Trash2, X } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, type SearchHit } from "../lib/notes";
import {
  COLORS,
  TINT,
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
import { Button, ConfirmDialog, IconButton } from "./ui";

/** A note in the editor: enough to show its chip and find its project. */
export type NoteRef = { id: number; title: string; space_id: number | null };

/** What the editor opens with: a session to change, or a new one. */
export type EditorOpen = {
  session?: Session;
  input: SessionInput;
  pages: NoteRef[];
  /** Screen box to open next to (a block of the day, a button). */
  anchor?: DOMRect;
};

export function newInput(day: string, start: string | null = null, end: string | null = null): SessionInput {
  return { title: "", day, start, end, color: null, page_ids: [], alert_start: start !== null, alert_end: false };
}

const WIDTH = 360;
const GAP = 10;

/** What a series copies to its sessions: all but the day. */
const template = (i: SessionInput) =>
  JSON.stringify([i.title.trim(), i.start, i.end, i.color, i.page_ids, i.alert_start, i.alert_end]);

/** For a session of a series: this one only, or this one and the next ones. */
type Scope = "this" | "following";

/** Next to its anchor (right, else left), kept inside the window. */
function usePlacement(anchor: DOMRect | undefined) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (!anchor) {
      setPos({ left: (vw - WIDTH) / 2, top: Math.max(GAP, (vh - h) / 3) });
      return;
    }
    const right = anchor.right + GAP;
    const left = right + WIDTH <= vw - GAP ? right : Math.max(GAP, anchor.left - GAP - WIDTH);
    const top = Math.min(Math.max(GAP, anchor.top), vh - h - GAP);
    setPos({ left, top: Math.max(GAP, top) });
  }, [anchor]);
  return { box, pos };
}

/** Find notes by title or text and add them; the chips remove them. */
function NotePicker({ pages, onChange }: { pages: NoteRef[]; onChange: (pages: NoteRef[]) => void }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [active, setActive] = useState(0);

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
              <span className="max-w-[200px] truncate">{p.title || t("common.untitled")}</span>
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
      <div className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-[14px] -translate-y-1/2 text-faint" />
        <input
          value={query}
          role="combobox"
          aria-expanded={open && hits.length > 0}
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
        {open && hits.length > 0 && (
          <ul
            role="listbox"
            onMouseDown={(e) => e.preventDefault()}
            className="animate-pop absolute top-full right-0 left-0 z-10 mt-1 flex flex-col rounded-xl border border-line bg-white p-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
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

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[72px_minmax(0,1fr)] items-start gap-2">
      <span className="pt-1.5 text-[12px] text-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function Check2({ checked, disabled, onChange, children }: { checked: boolean; disabled?: boolean; onChange: (v: boolean) => void; children: ReactNode }) {
  return (
    <label className={`flex items-center gap-2 text-[13px] ${disabled ? "text-faint" : "cursor-pointer"}`}>
      <input
        type="checkbox"
        checked={checked && !disabled}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
        className="peer sr-only"
      />
      <span
        aria-hidden
        className={`grid size-4 place-items-center rounded-[5px] border transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink ${
          checked && !disabled ? "border-ink bg-ink text-white" : "border-line-strong bg-white"
        }`}
      >
        {checked && !disabled && <Check className="size-3" strokeWidth={3} />}
      </span>
      {children}
    </label>
  );
}

/**
 * Creates or changes a session, in a card next to what opened it: title, notes,
 * day and times, how it repeats, colour, and when to ring. Enter saves, Escape or
 * a click outside leaves it as it was. For a session of a series, a change the
 * series would copy asks whether it is for this one or for the next ones too.
 */
export function SessionEditor({ open, onClose }: { open: EditorOpen; onClose: () => void }) {
  const { t } = useI18n();
  const bump = useBump();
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
  const { box, pos } = usePlacement(open.anchor);
  const started = !!session && isActive(session);
  const timed = draft.start !== null;

  // Escape on the way back up, so the lists inside (time, date, notes) close first.
  useEffect(() => {
    if (confirm !== null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirm, onClose]);
  useEffect(() => title.current?.focus(), []);
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      const target = e.target as Element;
      // Pickers render their lists inside the card; dialogs sit above it.
      if (!box.current?.contains(target) && !target.closest("[role=alertdialog]")) onClose();
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [box, onClose]);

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
    } catch (e) {
      setError(String(e));
      setAsk(null);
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
  const deleting = (following: boolean) => (session?.worked_secs ? setConfirm(following) : void remove(following));

  return (
    <>
      <div
        ref={box}
        role="dialog"
        aria-label={session ? session.title : t("session.new")}
        data-session-editor={session?.id ?? "new"}
        style={{ width: WIDTH, left: pos?.left ?? -9999, top: pos?.top ?? 0 }}
        className="animate-pop fixed z-40 flex flex-col gap-3.5 rounded-2xl border border-line bg-white p-4 shadow-[0_16px_40px_-12px_rgba(0,0,0,0.22)]"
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
        <input
          ref={title}
          value={draft.title}
          data-session-title
          aria-label={t("session.title")}
          placeholder={pages[0]?.title || t("session.titlePlaceholder")}
          onChange={(e) => set({ title: e.target.value })}
          className="w-full bg-transparent font-head text-[19px] font-semibold tracking-[-0.015em] outline-none placeholder:text-faint focus-visible:outline-none"
        />

        <Field label={t("session.notes")}>
          <NotePicker pages={pages} onChange={setPages} />
        </Field>

        <Field label={t("session.when")}>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <span className={started ? "pointer-events-none opacity-50" : ""}>
                <DatePicker value={draft.day} clearable={false} label={t("session.when")} onChange={(day) => day && setDay(day)} />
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
              </div>
            )}
          </div>
        </Field>

        <Field label={t("session.repeat")}>
          <RepeatPicker day={draft.day} value={repeat} onChange={setRepeat} />
        </Field>

        <Field label={t("session.color")}>
          <div role="radiogroup" aria-label={t("session.color")} className="flex flex-wrap gap-1 pt-0.5">
            <Swatch color={auto} label={t("session.colorAuto")} checked={draft.color === null} onClick={() => set({ color: null })} />
            <span aria-hidden className="mx-1 w-px self-stretch bg-line" />
            {COLORS.map((c) => (
              <Swatch key={c} color={c} label={t(`color.${c}`)} checked={draft.color === c} onClick={() => set({ color: c })} />
            ))}
          </div>
        </Field>

        <Field label={t("session.ring")}>
          <div className="flex flex-col gap-1.5 pt-1">
            <Check2 checked={draft.alert_start} disabled={!timed || started} onChange={(alert_start) => set({ alert_start })}>
              {t("session.ringStart")}
            </Check2>
            <Check2 checked={draft.alert_end} disabled={!timed} onChange={(alert_end) => set({ alert_end })}>
              {t("session.ringEnd")}
            </Check2>
            {!timed && (
              <span className="flex items-center gap-1.5 text-[12px] text-faint">
                <Bell aria-hidden className="size-3" />
                {t("session.ringNeedsTime")}
              </span>
            )}
          </div>
        </Field>

        {error && (
          <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-[12px] text-danger">
            {error}
          </p>
        )}

        {ask ? (
          <div data-session-scope={ask} className="animate-pop flex flex-col gap-2 border-t border-line pt-3">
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
            <button type="button" onClick={() => setAsk(null)} className="self-center text-[12px] text-faint hover:text-muted">
              {t("common.cancel")}
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2 pt-1">
            {session && (
              <IconButton
                label={t("session.delete")}
                data-session-delete
                onClick={() => (session.series_id ? setAsk("delete") : deleting(false))}
              >
                <Trash2 />
              </IconButton>
            )}
            <Button className="ml-auto" onClick={onClose}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" data-session-save disabled={busy} onClick={() => void save()}>
              {session ? t("session.save") : t("session.create")}
            </Button>
          </div>
        )}
      </div>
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
