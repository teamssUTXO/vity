import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Bell, BellOff, Search, Trash2, X } from "lucide-react";
import { useI18n } from "../i18n";
import { notes, type SearchHit } from "../lib/notes";
import { COLORS, TINT, type Color, type SessionInput } from "../lib/sessions";
import { RepeatPicker } from "./RepeatPicker";
import {
  DeleteConfirm,
  DraftError,
  SaveButton,
  ScopeQuestion,
  WhenFields,
  useSessionDraft,
  type EditorOpen,
  type NoteRef,
} from "./sessionDraft";
import { IconButton, Popover, useFloating } from "./ui";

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
 * Every detail of a session, in a panel at the right edge of the window: title,
 * day and times, how it repeats (and until when), notes, then colour and bells.
 * Opened from a session card's "more options", or from a note. It follows
 * `useSessionDraft`: no save button until something changed, Enter saves,
 * Escape or a press outside (with nothing changed) leaves it.
 */
export function SessionEditor({
  open,
  onClose,
  onDraft,
}: {
  open: EditorOpen;
  onClose: () => void;
  onDraft?: (draft: SessionInput) => void;
}) {
  const { t } = useI18n();
  const d = useSessionDraft(open, onClose, onDraft);
  const { session, draft } = d;
  const title = useRef<HTMLInputElement>(null);
  useEffect(() => title.current?.focus(), []);

  return (
    <>
      <aside
        ref={d.box}
        role="dialog"
        aria-label={session ? session.title : t("session.new")}
        data-session-editor={session?.id ?? "new"}
        onKeyDown={d.onEnter}
        className="animate-slide-in fixed top-9 right-0 bottom-0 z-40 flex min-h-0 w-[360px] flex-col border-l border-line bg-white shadow-[-16px_0_40px_-20px_rgba(0,0,0,0.25)]"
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
            placeholder={d.pages[0]?.title || t("session.titlePlaceholder")}
            onChange={(e) => d.set({ title: e.target.value })}
            className="w-full bg-transparent font-head text-[20px] font-semibold tracking-[-0.015em] outline-none placeholder:text-faint focus-visible:outline-none"
          />

          <Section label={t("session.when")}>
            <WhenFields d={d} />
          </Section>

          <Section label={t("session.repeat")}>
            <RepeatPicker day={draft.day} value={d.repeat} onChange={d.setRepeat} />
          </Section>

          <Section label={t("session.notes")}>
            <NotePicker pages={d.pages} onChange={d.setPages} onOpen={d.openNote} />
          </Section>

          <DraftError d={d} />
        </div>

        {d.ask ? (
          <ScopeQuestion d={d} className="border-t border-line px-4 py-3" />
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
                  <span className="size-3.5 rounded-full" style={{ background: TINT[d.color].ink }} />
                </button>
              )}
            >
              {(close) => (
                <div role="radiogroup" aria-label={t("session.color")} className="flex items-center gap-1">
                  <Swatch color={d.auto} label={t("session.colorAuto")} checked={draft.color === null} onClick={() => (d.set({ color: null }), close())} />
                  <span aria-hidden className="mx-1 h-5 w-px bg-line" />
                  {COLORS.map((c) => (
                    <Swatch key={c} color={c} label={t(`color.${c}`)} checked={draft.color === c} onClick={() => (d.set({ color: c }), close())} />
                  ))}
                </div>
              )}
            </Popover>
            <span title={d.timed ? undefined : t("session.ringNeedsTime")} className="flex gap-1">
              <Ring
                data-session-ring-start
                on={draft.alert_start}
                disabled={!d.timed || d.started}
                label={t("session.ringStartShort")}
                hint={t("session.ringStart")}
                onChange={(alert_start) => d.set({ alert_start })}
              />
              <Ring data-session-ring-end on={draft.alert_end} disabled={!d.timed} label={t("session.ringEndShort")} hint={t("session.ringEnd")} onChange={(alert_end) => d.set({ alert_end })} />
            </span>
            <span className="ml-auto flex items-center gap-1.5">
              {session && (
                <IconButton label={t("session.delete")} data-session-delete onClick={() => (session.series_id ? d.setAsk("delete") : d.deleting(false))}>
                  <Trash2 />
                </IconButton>
              )}
              <SaveButton d={d} />
            </span>
          </footer>
        )}
      </aside>
      <DeleteConfirm d={d} />
    </>
  );
}
