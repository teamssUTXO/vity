import { useState } from "react";
import { CalendarClock, FilePlus2, Lightbulb, Trash2 } from "lucide-react";
import { Button, IconButton, KindIcon, StatusChip } from "../components/ui";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, placeToScope, type Kind, type PageSummary, type Place } from "../lib/notes";
import { useRoute } from "../lib/route";
import { PageHeader } from "./PageHeader";

type Filter = "all" | Kind;

export function formatDay(iso: string, intl: string) {
  // Day-only dates are local calendar days: parse as local noon to avoid timezone shifts.
  const d = new Date(`${iso}T12:00:00`);
  return new Intl.DateTimeFormat(intl, { day: "numeric", month: "short" }).format(d);
}

function PageRow({ page }: { page: PageSummary }) {
  const { t, ago, intl } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const title = page.title || t("common.untitled");
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => go({ view: "page", id: page.id, place: page.space_id ?? "inbox" })}
        className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-soft"
      >
        <KindIcon kind={page.kind} className="mt-[3px] text-faint" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className={`truncate font-medium ${page.title ? "" : "text-faint"}`}>{title}</span>
            {page.kind === "card" && page.status && <StatusChip status={page.status} />}
          </span>
          {page.kind === "card" && page.next_step ? (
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
            page.excerpt && <span className="truncate text-[13px] text-muted">{page.excerpt}</span>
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
        <span className="shrink-0 pt-px text-xs text-faint group-hover:invisible">{ago(page.updated_at)}</span>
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
  const shown = (pages ?? []).filter((p) => filter === "all" || p.kind === filter);

  const create = async (kind: Kind) => {
    const page = await notes.createPage(place, kind);
    bump();
    go({ view: "page", id: page.id, place });
  };

  const filters: { id: Filter; label: string }[] = [
    { id: "all", label: t("list.filterAll") },
    { id: "note", label: t("list.filterNotes") },
    { id: "card", label: t("list.filterCards") },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-10 py-10">
      <div className="flex items-end justify-between gap-4">
        <PageHeader
          title={title}
          eyebrow={pages ? pageCount(pages.length) : undefined}
        >
          {place === "inbox" ? t("list.inboxHint") : undefined}
        </PageHeader>
        <div className="flex shrink-0 gap-2">
          <Button onClick={() => create("card")}>
            <Lightbulb aria-hidden className="size-[14px]" />
            {t("list.newCard")}
          </Button>
          <Button variant="primary" onClick={() => create("note")}>
            <FilePlus2 aria-hidden className="size-[14px]" />
            {t("list.newNote")}
          </Button>
        </div>
      </div>

      <div role="tablist" className="flex w-fit gap-0.5 rounded-lg bg-soft p-0.5">
        {filters.map((f) => (
          <button
            key={f.id}
            type="button"
            role="tab"
            aria-selected={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`rounded-md px-3 py-1 text-[13px] transition-colors ${
              filter === f.id ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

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
