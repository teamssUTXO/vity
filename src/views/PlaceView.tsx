import { useEffect, useRef, useState } from "react";
import { CalendarClock, FilePlus2, Inbox, Pin, Search, Trash2, X } from "lucide-react";
import { useDraggableNote } from "../components/NoteDnd";
import { SpaceIcon, SpaceLookPanel } from "../components/SpaceLook";
import { Button, IconButton, PageIcon, Popover, Segmented, StatusMark } from "../components/ui";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { formatDay } from "../lib/dates";
import { notes, placeToScope, STATUSES, type PageSummary, type Place, type Space, type Status } from "../lib/notes";
import { useRoute } from "../lib/route";
import { TINT } from "../lib/sessions";

type Filter = "all" | Status;

/** A note of the list; `mark` is its space's colour, on its icon. */
function PageRow({ page, mark }: { page: PageSummary; mark?: string }) {
  const { t, intl } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const title = page.title || t("common.untitled");
  // Drag onto a space (or the inbox) in the sidebar to move the note there.
  const { attributes, listeners, setNodeRef, isDragging } = useDraggableNote(page);
  return (
    <li
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      // The row's own button is the keyboard target; the row only handles the drag.
      role="listitem"
      tabIndex={-1}
      data-page-row={page.id}
      className={`group flex items-start gap-1 rounded-xl transition-colors hover:bg-soft ${isDragging ? "opacity-40" : ""}`}
    >
      <button
        type="button"
        onClick={() => go({ view: "page", id: page.id, place: page.space_id ?? "inbox" })}
        className="flex min-w-0 flex-1 items-start gap-3 py-2.5 pl-3 text-left"
      >
        <span className="mt-[3px] flex shrink-0 text-muted" style={mark ? { color: mark } : undefined}>
          <PageIcon />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2.5">
            <span className={`truncate font-medium ${page.title ? "" : "text-muted"}`}>{title}</span>
            {page.status && <StatusMark status={page.status} />}
          </span>
          {page.excerpt && <span className="truncate text-[13px] text-muted">{page.excerpt}</span>}
          {page.tags.length > 0 && (
            <span className="flex flex-wrap gap-1 pt-0.5">
              {page.tags.map((tag) => (
                <span key={tag} className="rounded-md bg-soft-2 px-1.5 text-xs text-muted">
                  #{tag}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
      {/* Its next session and its pin (once pinned) stay in view; the rest shows on hover. */}
      <span className="flex shrink-0 items-center gap-1 py-1.5 pr-1.5">
        {page.next_session && (
          <span
            data-next-session={page.next_session}
            title={t("list.nextSession", { day: formatDay(page.next_session, intl) })}
            className="flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-muted tabular-nums"
          >
            <CalendarClock aria-hidden className="size-3.5 text-muted" />
            {formatDay(page.next_session, intl)}
          </span>
        )}
        <IconButton
          label={page.pinned ? t("list.unpinPage", { title }) : t("list.pinPage", { title })}
          aria-pressed={page.pinned}
          data-pin
          className={page.pinned ? "text-ink" : "invisible group-hover:visible focus-visible:visible"}
          onClick={async () => {
            await notes.pinPage(page.id, !page.pinned);
            bump();
          }}
        >
          <Pin className={page.pinned ? "fill-current" : ""} />
        </IconButton>
        <IconButton
          label={t("list.trashPage", { title })}
          className="invisible group-hover:visible focus-visible:visible"
          onClick={async () => {
            await notes.trashPage(page.id);
            bump();
          }}
        >
          <Trash2 />
        </IconButton>
      </span>
    </li>
  );
}

/** What a space is for, written under its name; saved when left. */
function SpaceDescription({ space }: { space: Space }) {
  const { t } = useI18n();
  const bump = useBump();
  const [text, setText] = useState(space.description);
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => setText(space.description), [space.description]);
  // Grows with its text.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  const save = async () => {
    if (text.trim() === space.description) return;
    await notes.setSpaceDescription(space.id, text);
    bump();
  };
  return (
    <textarea
      ref={box}
      rows={1}
      value={text}
      maxLength={500}
      data-space-description
      aria-label={t("space.description")}
      placeholder={t("space.descriptionPlaceholder")}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !e.shiftKey) {
          e.preventDefault();
          e.currentTarget.blur();
        }
        if (e.key === "Escape") {
          setText(space.description);
          e.currentTarget.blur();
        }
      }}
      className="-mx-1.5 resize-none overflow-hidden rounded-md bg-transparent px-1.5 py-0.5 text-[14px] leading-relaxed text-muted outline-none placeholder:text-muted hover:bg-soft focus:bg-soft focus:text-ink focus-visible:outline-none"
    />
  );
}

/**
 * The search of a list: a magnifier on the count's line, that opens into a field.
 * Escape clears it, then closes it; left empty, it closes too.
 */
function ListSearch({ query, onQuery }: { query: string; onQuery: (q: string) => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <IconButton label={t("list.search")} title={t("list.search")} data-place-search-open onClick={() => setOpen(true)}>
        <Search aria-hidden className="size-[15px]" />
      </IconButton>
    );
  const close = () => {
    onQuery("");
    setOpen(false);
  };
  return (
    <label
      data-place-search
      className="flex h-8 w-60 items-center gap-2 rounded-lg border border-line bg-white px-2.5 text-[13px] focus-within:border-ink/30"
    >
      <Search aria-hidden className="size-[14px] shrink-0 text-muted" />
      <input
        autoFocus
        value={query}
        aria-label={t("list.search")}
        placeholder={t("list.search")}
        onChange={(e) => onQuery(e.target.value)}
        onBlur={() => query === "" && setOpen(false)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          if (query) onQuery("");
          else setOpen(false);
        }}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted"
      />
      <button type="button" aria-label={t("list.clearSearch")} title={t("list.clearSearch")} onClick={close} className="text-muted hover:text-ink">
        <X aria-hidden className="size-[13px]" />
      </button>
    </label>
  );
}

export function PlaceView({ place }: { place: Place }) {
  const { t, rich, pageCount } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  // Another place starts with no search (its field closes, see ListSearch's key).
  useEffect(() => setQuery(""), [place]);
  const { data: spaces } = useData(notes.spaces, []);
  const { data: pages } = useData(() => notes.pages(placeToScope(place)), [place]);

  const space = place === "inbox" ? null : spaces?.find((s) => s.id === place);
  const title = place === "inbox" ? t("nav.inbox") : (space?.name ?? "");

  const create = async () => {
    const page = await notes.createPage(place);
    bump();
    go({ view: "page", id: page.id, place });
  };

  // Status filters only appear once some page in this list has a status.
  const used = STATUSES.filter((s) => pages?.some((p) => p.status === s));
  const filters: { value: Filter; label: string }[] = [
    { value: "all", label: t("list.filterAll") },
    ...used.map((s) => ({ value: s, label: t(`pageStatus.${s}`) })),
  ];
  // A filter whose status no longer exists in the list falls back to "all".
  const activeFilter = filter === "all" || used.includes(filter) ? filter : "all";
  const needle = query.trim().toLocaleLowerCase();
  const shown = (pages ?? [])
    .filter((p) => activeFilter === "all" || p.status === activeFilter)
    .filter((p) => !needle || `${p.title}\n${p.excerpt}\n${p.tags.join(" ")}`.toLocaleLowerCase().includes(needle));

  const tile = "grid size-10 shrink-0 place-items-center rounded-lg [&>svg]:size-[26px]";

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-5 px-10 py-10">
      <header className="flex flex-col gap-2 pb-1">
        <div className="flex items-center gap-2.5">
          {space ? (
            <Popover
              align="left"
              label={t("space.look")}
              trigger={(p) => (
                <button
                  type="button"
                  {...p}
                  data-space-look-open
                  aria-label={t("space.look")}
                  title={t("space.look")}
                  className={`${tile} -ml-2 transition-colors hover:bg-soft`}
                >
                  <SpaceIcon space={space} />
                </button>
              )}
            >
              {() => <SpaceLookPanel space={space} />}
            </Popover>
          ) : place === "inbox" ? (
            <span className={`${tile} -ml-2 text-muted`}>
              <Inbox aria-hidden />
            </span>
          ) : (
            <span className={`${tile} -ml-2`} />
          )}
          <h1 className="min-w-0 flex-1 truncate font-head text-[28px] leading-tight font-semibold tracking-[-0.02em]">{title}</h1>
          <Button variant="primary" className="shrink-0" data-new-page onClick={create}>
            <FilePlus2 aria-hidden className="size-[14px]" />
            {t("list.newPage")}
          </Button>
        </div>
        {space && <SpaceDescription space={space} />}
        {place === "inbox" && <p className="text-[14px] text-muted">{t("list.inboxHint")}</p>}
      </header>

      {/* The list's own header: how many notes on the line that opens it, and the status
          filters once some note has one. */}
      <div className="flex min-h-8 items-center gap-3">
        {pages && (
          <span data-place-count className="shrink-0 text-[13px] font-medium text-muted">
            {needle ? t("list.found", { shown: shown.length, total: pageCount(pages.length) }) : pageCount(pages.length)}
          </span>
        )}
        {/* In the space's colour, softened: a line, not a mark to read. */}
        <span
          aria-hidden
          data-place-line
          className="h-px flex-1 bg-line"
          style={space?.color ? { background: TINT[space.color].ink, opacity: 0.35 } : undefined}
        />
        <ListSearch key={String(place)} query={query} onQuery={setQuery} />
        {used.length > 0 && <Segmented label={t("list.filter")} value={activeFilter} options={filters} onChange={setFilter} />}
      </div>

      {!pages ? (
        <ul aria-hidden className="flex flex-col gap-1">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex animate-pulse items-start gap-3 py-2.5">
              <span className="size-[15px] rounded bg-soft-2" />
              <span className="flex flex-1 flex-col gap-2">
                <span className="h-3.5 w-1/3 rounded bg-soft-2" />
                <span className="h-3 w-2/3 rounded bg-soft" />
              </span>
            </li>
          ))}
        </ul>
      ) : shown.length === 0 && needle ? (
        <p data-place-nomatch className="py-10 text-center text-[13px] text-muted">
          {t("list.noMatch")}
        </p>
      ) : shown.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-2xl border border-dashed border-line px-6 py-14 text-center">
          <span className="font-medium">{t("list.empty")}</span>
          <span className="text-[13px] text-muted">{rich("list.emptyHint", { key: <kbd>Ctrl N</kbd> })}</span>
        </div>
      ) : (
        <ul className="-mx-3 flex flex-col">
          {shown.map((p) => (
            <PageRow key={p.id} page={p} mark={space?.color ? TINT[space.color].ink : undefined} />
          ))}
        </ul>
      )}
    </div>
  );
}
