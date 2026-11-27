import { useState } from "react";
import { CalendarClock, FilePlus2, Trash2 } from "lucide-react";
import { useDraggableNote } from "../components/NoteDnd";
import { Button, IconButton, PageIcon, StatusChip } from "../components/ui";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { formatDay } from "../lib/dates";
import { notes, placeToScope, STATUSES, withoutTitle, type PageSummary, type Place, type Status } from "../lib/notes";
import { useRoute } from "../lib/route";
import { PageHeader } from "./PageHeader";

type Filter = "all" | Status;

function PageRow({ page }: { page: PageSummary }) {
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
      className={`group relative ${isDragging ? "opacity-40" : ""}`}
    >
      <button
        type="button"
        onClick={() => go({ view: "page", id: page.id, place: page.space_id ?? "inbox" })}
        className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-soft"
      >
        <PageIcon className="mt-[3px] text-faint" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className={`truncate font-medium ${page.title ? "" : "text-faint"}`}>{title}</span>
            {page.status && <StatusChip status={page.status} />}
          </span>
          {page.next_step ? (
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
              <span className="truncate">→ {page.next_step}</span>
              {page.next_step_date && (
                <span className="flex shrink-0 items-center gap-1 text-faint">
                  <CalendarClock aria-hidden className="size-3" />
                  {formatDay(page.next_step_date, intl)}
                </span>
              )}
            </span>
          ) : (
            withoutTitle(page.excerpt, page.title) && (
              <span className="truncate text-[13px] text-muted">{withoutTitle(page.excerpt, page.title)}</span>
            )
          )}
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
      <IconButton
        label={t("list.trashPage", { title })}
        className="invisible absolute top-2 right-2 group-hover:visible focus-visible:visible"
        onClick={async () => {
          await notes.trashPage(page.id);
          bump();
        }}
      >
        <Trash2 />
      </IconButton>
    </li>
  );
}

export function PlaceView({ place }: { place: Place }) {
  const { t, rich, pageCount } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const [filter, setFilter] = useState<Filter>("all");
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
  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: t("list.filterAll") },
    ...used.map((s) => ({ id: s, label: t(`pageStatus.${s}`) })),
  ];
  // A filter whose status no longer exists in the list falls back to "all".
  const activeFilter = filter === "all" || used.includes(filter) ? filter : "all";
  const shown = (pages ?? []).filter((p) => activeFilter === "all" || p.status === activeFilter);

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-10 py-10">
      <div className="flex items-end justify-between gap-4">
        <PageHeader
          title={title}
          eyebrow={pages ? pageCount(pages.length) : undefined}
        >
          {place === "inbox" ? t("list.inboxHint") : undefined}
        </PageHeader>
        <Button variant="primary" className="shrink-0" onClick={create}>
          <FilePlus2 aria-hidden className="size-[14px]" />
          {t("list.newPage")}
        </Button>
      </div>

      {used.length > 0 && (
      <div role="tablist" className="flex w-fit gap-0.5 rounded-lg bg-soft p-0.5">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={activeFilter === f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-md px-3 py-1 text-[13px] transition-colors ${
              activeFilter === f.id ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      )}

      {pages && shown.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded-2xl border border-dashed border-line px-6 py-14 text-center">
          <span className="font-medium">{t("list.empty")}</span>
          <span className="text-[13px] text-muted">
            {rich("list.emptyHint", { key: <kbd>Ctrl N</kbd> })}
          </span>
        </div>
      ) : (
        <ul className="-mx-3 flex flex-col">
          {shown.map((p) => (
            <PageRow key={p.id} page={p} />
          ))}
        </ul>
      )}
    </div>
  );
}
