import { useEffect, useRef, useState } from "react";
import { Search, Trash2, X } from "lucide-react";
import { useI18n } from "../i18n";
import { notes, type SearchHit } from "../lib/notes";
import type { NoteRef } from "./sessionDraft";
import { useFloating } from "./ui";

/** Find notes by title or text and add them; a chip opens its note (given `onOpen`), its cross removes it. */
export function NotePicker({
  pages,
  onChange,
  onOpen,
}: {
  pages: NoteRef[];
  onChange: (pages: NoteRef[]) => void;
  onOpen?: (note: NoteRef) => void;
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

  // Added: the list closes, so what lies under it (the save button) can be reached; typing opens it again.
  const add = (h: SearchHit) => {
    onChange([...pages, { id: h.id, title: h.title, space_id: h.space_id }]);
    setQuery("");
    setOpen(false);
  };

  return (
    <div className="flex flex-col gap-1.5">
      {pages.length > 0 && (
        <ul className="flex flex-wrap gap-1">
          {pages.map((p) => (
            <li
              key={p.id}
              data-note-trashed={p.trashed || undefined}
              className={`flex h-6 items-center gap-1 rounded-md bg-soft pr-0.5 pl-2 text-[12px] ${p.trashed ? "text-danger/60" : ""}`}
            >
              {p.trashed && <Trash2 aria-hidden className="size-3 shrink-0" />}
              {onOpen ? (
                <button
                  type="button"
                  data-note-link={p.id}
                  title={t(p.trashed ? "session.noteTrashed" : "session.openNote", { title: p.title || t("common.untitled") })}
                  onClick={() => onOpen(p)}
                  className="max-w-[200px] truncate underline-offset-2 hover:underline"
                >
                  {p.title || t("common.untitled")}
                </button>
              ) : (
                <span data-note-link={p.id} className="max-w-[200px] truncate">
                  {p.title || t("common.untitled")}
                </span>
              )}
              <button
                type="button"
                aria-label={t("session.removeNote", { title: p.title || t("common.untitled") })}
                onClick={() => onChange(pages.filter((x) => x.id !== p.id))}
                className="grid size-5 place-items-center rounded text-muted hover:bg-soft-2 hover:text-ink"
              >
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div ref={field} className="relative">
        <Search aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-[14px] -translate-y-1/2 text-muted" />
        <input
          value={query}
          role="combobox"
          aria-expanded={shown}
          aria-label={t("session.addNote")}
          placeholder={t("session.addNote")}
          data-session-notes
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setOpen(true);
              setActive((a) => (hits.length ? (a + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length : 0));
            } else if (e.key === "Enter" && shown && hits[active]) {
              e.preventDefault();
              e.stopPropagation();
              add(hits[active]);
            }
          }}
          className="h-8 w-full rounded-lg bg-soft pr-2 pl-7 text-[13px] outline-none placeholder:text-muted focus:bg-soft-2"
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
