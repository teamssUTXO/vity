import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  ChartNoAxesColumn,
  FilePlus2,
  FolderPlus,
  Inbox,
  Keyboard,
  Plug,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
} from "lucide-react";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, type SearchHit } from "../lib/notes";
import { useRoute, type Route } from "../lib/route";
import { Keys } from "./Shortcuts";
import { SpaceIcon } from "./SpaceLook";
import { PageIcon, Snippet, useEscape } from "./ui";

type Item = {
  id: string;
  icon: ReactNode;
  label: string;
  detail?: ReactNode;
  /** Its shortcut, at the row's end. */
  keys?: ReactNode;
  run: () => void;
};

const SEARCH_DELAY = 80;

function useSearch(query: string) {
  const [hits, setHits] = useState<SearchHit[]>([]);
  useEffect(() => {
    let alive = true;
    const timer = window.setTimeout(() => {
      notes
        .search(query, query.trim() ? 12 : 6)
        .then((h) => alive && setHits(h))
        .catch(() => alive && setHits([]));
    }, SEARCH_DELAY);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [query]);
  return hits;
}

const matches = (label: string, q: string) =>
  label
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .includes(q.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim());

export function Palette({
  onClose,
  onNewSpace,
  onShortcuts,
}: {
  onClose: () => void;
  onNewSpace: () => void;
  onShortcuts: () => void;
}) {
  const { t, rich } = useI18n();
  const { go, place } = useRoute();
  const bump = useBump();
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const hits = useSearch(query);
  const { data: spaces = [] } = useData(notes.spaces, []);

  useEscape(onClose);

  const open = (r: Route) => () => {
    go(r);
    onClose();
  };
  const create = async () => {
    onClose();
    const page = await notes.createPage(place);
    bump();
    go({ view: "page", id: page.id, place });
  };

  const pageItems: Item[] = hits.map((h) => ({
    id: `page-${h.id}`,
    icon: <PageIcon />,
    label: h.title || t("common.untitled"),
    detail: h.snippet ? <Snippet text={h.snippet} /> : (h.space_name ?? t("nav.inbox")),
    run: open({ view: "page", id: h.id, place: h.space_id ?? "inbox" }),
  }));

  const actionItems: Item[] = useMemo(() => {
    const actions: Item[] = [
      { id: "new-page", icon: <FilePlus2 />, label: t("list.newPage"), keys: <Keys id="newNote" />, run: create },
      {
        id: "new-space",
        icon: <FolderPlus />,
        label: t("nav.newSpace"),
        run: () => {
          onClose();
          onNewSpace();
        },
      },
      { id: "go-today", icon: <Sun />, label: t("nav.today"), keys: <Keys id="goToday" />, run: open({ view: "today" }) },
      { id: "go-calendar", icon: <CalendarDays />, label: t("nav.calendar"), keys: <Keys id="goCalendar" />, run: open({ view: "calendar" }) },
      { id: "go-alerts", icon: <Bell />, label: t("nav.alerts"), keys: <Keys id="goAlerts" />, run: open({ view: "alerts" }) },
      { id: "go-review", icon: <ChartNoAxesColumn />, label: t("nav.review"), keys: <Keys id="goReview" />, run: open({ view: "review" }) },
      { id: "go-inbox", icon: <Inbox />, label: t("nav.inbox"), keys: <Keys id="goInbox" />, run: open({ view: "place", place: "inbox" }) },
      ...spaces.map((s) => ({
        id: `space-${s.id}`,
        icon: <SpaceIcon space={s} />,
        label: s.name,
        detail: s.description || undefined,
        run: open({ view: "place", place: s.id }),
      })),
      { id: "go-trash", icon: <Trash2 />, label: t("nav.trash"), run: open({ view: "trash" }) },
      { id: "go-mcp", icon: <Plug />, label: t("nav.mcp"), run: open({ view: "mcp" }) },
      { id: "go-settings", icon: <SlidersHorizontal />, label: t("nav.settings"), keys: <Keys id="goSettings" />, run: open({ view: "settings" }) },
      {
        id: "shortcuts",
        icon: <Keyboard />,
        label: t("shortcuts.title"),
        keys: <Keys id="help" />,
        run: () => {
          onClose();
          onShortcuts();
        },
      },
    ];
    return query.trim() ? actions.filter((a) => matches(a.label, query)) : actions.slice(0, 2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, spaces, t, place]);

  const sections = [
    { title: query.trim() ? t("palette.pages") : t("palette.recent"), items: pageItems },
    { title: t("palette.actions"), items: actionItems },
  ].filter((s) => s.items.length);
  const flat = sections.flatMap((s) => s.items);

  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${index}"]`)?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setIndex((i) => Math.min(i + 1, flat.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      flat[index]?.run();
    }
  };

  let n = -1;
  return (
    <div className="animate-fade fixed inset-0 z-40 flex items-start justify-center bg-black/10 px-6 pt-[12vh]" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("palette.label")}
        onMouseDown={(e) => e.stopPropagation()}
        className="animate-pop flex max-h-[min(560px,70vh)] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-line bg-white shadow-[0_24px_64px_rgba(0,0,0,0.14)]"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search aria-hidden className="size-4 shrink-0 text-muted" />
          <input
            autoFocus
            role="combobox"
            aria-expanded
            aria-autocomplete="list"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder={t("palette.placeholder")}
            aria-label={t("palette.placeholder")}
            aria-controls="palette-list"
            aria-activedescendant={flat[index] ? `palette-${flat[index].id}` : undefined}
            className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-muted focus-visible:outline-none"
          />
        </div>

        <div ref={listRef} id="palette-list" role="listbox" className="min-h-0 overflow-y-auto p-1.5">
          {flat.length === 0 && (
            <p className="px-3 py-6 text-center text-muted">{t("palette.noResults", { query: query.trim() })}</p>
          )}
          {sections.map((s) => (
            <div key={s.title} role="group" aria-label={s.title} className="pb-1">
              <div aria-hidden className="px-2.5 pt-2 pb-1 text-xs font-medium text-muted">{s.title}</div>
              {s.items.map((it) => {
                n += 1;
                const i = n;
                const active = i === index;
                return (
                  <div
                    key={it.id}
                    id={`palette-${it.id}`}
                    role="option"
                    aria-selected={active}
                    data-index={i}
                    onMouseMove={() => setIndex(i)}
                    onClick={it.run}
                    className={`flex cursor-default items-center gap-3 rounded-lg px-2.5 py-2 ${active ? "bg-soft" : ""}`}
                  >
                    <span className="grid size-[15px] shrink-0 place-items-center text-muted [&>svg]:size-full">
                      {it.icon}
                    </span>
                    <span className="flex min-w-0 flex-1 items-baseline gap-3">
                      <span className="shrink-0 truncate">{it.label}</span>
                      {it.detail && <span className="min-w-0 truncate text-[13px] text-muted">{it.detail}</span>}
                    </span>
                    {it.keys}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div className="border-t border-line px-4 py-2 text-xs text-muted">
          {rich("palette.hint", {
            enter: <kbd>{t("key.enter")}</kbd>,
            arrows: <kbd>↑↓</kbd>,
            esc: <kbd>{t("key.esc")}</kbd>,
          })}
        </div>
      </div>
    </div>
  );
}
