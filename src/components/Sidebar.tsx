import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  ChartNoAxesColumn,
  Ellipsis,
  Hash,
  Inbox,
  Pencil,
  PinOff,
  Plug,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
} from "lucide-react";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, type PageSummary, type Place, type Space } from "../lib/notes";
import { useRoute, type Route } from "../lib/route";
import { ariaKeys, withKeys, type ShortcutId } from "../lib/shortcuts";
import { TINT } from "../lib/sessions";
import { SpaceIcon } from "./SpaceLook";
import { ConfirmDialog, IconButton, Menu, PageIcon } from "./ui";
import { UpdateLine } from "./Update";

function NavButton({
  icon,
  label,
  active,
  onClick,
  trailing,
  nav,
  dropPlace,
  hint,
  keys,
  tint,
}: {
  icon: ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
  trailing?: ReactNode;
  /** Stable hook for end-to-end tests. */
  nav?: string;
  /** Notes dropped here move to this place ("inbox" or a space id), see NoteDnd. */
  dropPlace?: string;
  /** Shown on hover. */
  hint?: string;
  /** Its shortcut, told on hover and to assistive tech. */
  keys?: ShortcutId;
  /** A space's tint, behind it while it is open. */
  tint?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-nav={nav}
      data-drop-place={dropPlace}
      title={keys ? withKeys(label, keys) : hint}
      aria-keyshortcuts={keys && ariaKeys(keys)}
      aria-current={active ? "page" : undefined}
      style={active && tint ? { background: tint } : undefined}
      className={`group flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] transition-colors ${
        active ? "bg-soft-2 text-ink" : "text-muted hover:bg-soft hover:text-ink"
      }`}
    >
      <span className="grid size-[15px] shrink-0 place-items-center [&>svg]:size-full">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </button>
  );
}

const Count = ({ n }: { n: number }) =>
  n > 0 ? <span className="text-xs text-muted tabular-nums">{n}</span> : null;

/** Inline text field used to create or rename a space. */
function NameInput({
  initial = "",
  onSubmit,
  onCancel,
}: {
  initial?: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const done = () => (value.trim() && value.trim() !== initial ? onSubmit(value.trim()) : onCancel());
  return (
    <div className="flex items-center gap-2.5 rounded-lg bg-white px-2.5 py-1 ring-1 ring-line">
      <Hash aria-hidden className="size-[15px] shrink-0 text-muted" />
      <input
        ref={ref}
        value={value}
        maxLength={80}
        aria-label={t("nav.spaceNamePlaceholder")}
        placeholder={t("nav.spaceNamePlaceholder")}
        onChange={(e) => setValue(e.target.value)}
        onBlur={done}
        onKeyDown={(e) => {
          if (e.key === "Enter") done();
          if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        className="min-w-0 flex-1 bg-transparent py-0.5 text-[13.5px] outline-none placeholder:text-muted"
      />
    </div>
  );
}

/** A note pinned to the sidebar: opens it; unpinned from its hover button. */
function PinnedItem({ page, active }: { page: PageSummary; active: boolean }) {
  const { t } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const title = page.title || t("common.untitled");
  return (
    <div data-pinned={page.id} className="group/pin relative">
      <NavButton
        icon={<PageIcon className="text-muted" />}
        label={title}
        active={active}
        onClick={() => go({ view: "page", id: page.id, place: page.space_id ?? "inbox" })}
        // Room for the unpin button, so the title ends before it.
        trailing={<span aria-hidden className="hidden w-5 shrink-0 group-hover/pin:block group-focus-within/pin:block" />}
      />
      <IconButton
        label={t("list.unpinPage", { title })}
        onClick={async () => {
          await notes.pinPage(page.id, false);
          bump();
        }}
        className="invisible absolute top-1/2 right-1 size-6 -translate-y-1/2 group-hover/pin:visible focus-visible:visible [&>svg]:size-[14px]"
      >
        <PinOff />
      </IconButton>
    </div>
  );
}

function SpaceItem({ space, active }: { space: Space; active: boolean }) {
  const { t } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const [renaming, setRenaming] = useState(false);
  const [confirm, setConfirm] = useState(false);

  if (renaming) {
    return (
      <NameInput
        initial={space.name}
        onCancel={() => setRenaming(false)}
        onSubmit={async (name) => {
          setRenaming(false);
          await notes.renameSpace(space.id, name);
          bump();
        }}
      />
    );
  }

  return (
    <div className="group/space relative">
      <NavButton
        icon={<SpaceIcon space={space} />}
        label={space.name}
        hint={space.description || undefined}
        dropPlace={String(space.id)}
        active={active}
        tint={space.color ? TINT[space.color].bg : undefined}
        onClick={() => go({ view: "place", place: space.id })}
        trailing={
          <span className="group-hover/space:invisible group-focus-within/space:invisible">
            <Count n={space.page_count} />
          </span>
        }
      />
      <div className="invisible absolute top-1/2 right-1 -translate-y-1/2 group-hover/space:visible group-focus-within/space:visible has-[[aria-expanded=true]]:visible">
        <Menu
          trigger={(p) => (
            <button
              type="button"
              {...p}
              aria-label={t("space.options", { name: space.name })}
              className="grid size-6 place-items-center rounded-md text-muted hover:bg-soft-2 hover:text-ink"
            >
              <Ellipsis className="size-[14px]" />
            </button>
          )}
          items={[
            { label: t("space.rename"), icon: <Pencil />, onSelect: () => setRenaming(true) },
            { label: t("space.delete"), icon: <Trash2 />, danger: true, onSelect: () => setConfirm(true) },
          ]}
        />
      </div>
      {confirm && (
        <ConfirmDialog
          title={t("space.deleteTitle", { name: space.name })}
          body={t("space.deleteBody")}
          confirmLabel={t("common.delete")}
          onClose={() => setConfirm(false)}
          onConfirm={async () => {
            await notes.deleteSpace(space.id);
            if (active) go({ view: "place", place: "inbox" });
            bump();
          }}
        />
      )}
    </div>
  );
}

export function Sidebar({
  onSearch,
  creating,
  setCreating,
}: {
  onSearch: () => void;
  creating: boolean;
  setCreating: (v: boolean) => void;
}) {
  const { t } = useI18n();
  const { route, go } = useRoute();
  const bump = useBump();
  const { data: spaces = [] } = useData(notes.spaces, []);
  const { data: inbox = [] } = useData(() => notes.pages("inbox"), []);
  const { data: pinned = [] } = useData(() => notes.pages("pinned"), []);

  const is = (view: Route["view"]) => route.view === view;
  const openPage = route.view === "page" ? route.id : null;
  // A pinned note open is shown by its own row, not by its place's.
  const pinnedOpen = pinned.some((p) => p.id === openPage);
  const inPlace = (place: Place) =>
    (route.view === "place" || (route.view === "page" && !pinnedOpen)) && route.place === place;

  return (
    <aside className="chrome flex w-[232px] shrink-0 flex-col border-r border-line bg-side px-2.5 py-3">
      <button
        type="button"
        onClick={onSearch}
        data-search
        aria-keyshortcuts={ariaKeys("search")}
        className="mb-2 flex items-center gap-2.5 rounded-lg border border-line bg-white px-2.5 py-1.5 text-left text-[13px] text-muted transition-colors hover:border-faint hover:text-ink"
      >
        <Search aria-hidden className="size-[14px]" />
        <span className="flex-1">{t("nav.search")}</span>
        <kbd>Ctrl K</kbd>
      </button>

      <nav aria-label={t("nav.main")} data-nav-main className="flex flex-col gap-0.5">
        <NavButton nav="today" keys="goToday" icon={<Sun />} label={t("nav.today")} active={is("today")} onClick={() => go({ view: "today" })} />
        <NavButton
          nav="calendar"
          keys="goCalendar"
          icon={<CalendarDays />}
          label={t("nav.calendar")}
          active={is("calendar")}
          onClick={() => go({ view: "calendar" })}
        />
        <NavButton nav="alerts" keys="goAlerts" icon={<Bell />} label={t("nav.alerts")} active={is("alerts")} onClick={() => go({ view: "alerts" })} />
        <NavButton nav="review" keys="goReview" icon={<ChartNoAxesColumn />} label={t("nav.review")} active={is("review")} onClick={() => go({ view: "review" })} />
      </nav>

      <div className="-mx-1 mt-5 flex min-h-0 flex-1 flex-col overflow-y-auto px-1">
        {pinned.length > 0 && (
          <>
            <span className="mb-1 flex h-6 items-center pl-2.5 text-xs font-medium text-muted">{t("nav.pinned")}</span>
            <nav aria-label={t("nav.pinned")} className="mb-4 flex flex-col gap-0.5">
              {pinned.map((p) => (
                <PinnedItem key={p.id} page={p} active={p.id === openPage} />
              ))}
            </nav>
          </>
        )}
        <div className="mb-1 flex items-center justify-between pr-1 pl-2.5">
          <span className="text-xs font-medium text-muted">{t("nav.spaces")}</span>
          <button
            type="button"
            onClick={() => setCreating(true)}
            data-space-add
            aria-label={t("nav.newSpace")}
            title={t("nav.newSpace")}
            className="grid size-6 place-items-center rounded-md text-muted hover:bg-soft-2 hover:text-ink"
          >
            <Plus className="size-[14px]" />
          </button>
        </div>

        <nav aria-label={t("nav.spaces")} className="flex flex-col gap-0.5">
          <NavButton
            icon={<Inbox />}
            label={t("nav.inbox")}
            keys="goInbox"
            dropPlace="inbox"
            active={inPlace("inbox")}
            onClick={() => go({ view: "place", place: "inbox" })}
            trailing={<Count n={inbox.length} />}
          />
          {/* A short, light line: the inbox apart from the spaces. */}
          {spaces.length > 0 && <div aria-hidden className="mx-6 my-1.5 h-px bg-line/60" />}
          {spaces.map((s) => (
            <SpaceItem key={s.id} space={s} active={inPlace(s.id)} />
          ))}
          {creating && (
            <div data-space-new>
              <NameInput
                onCancel={() => setCreating(false)}
                onSubmit={async (name) => {
                  setCreating(false);
                  const s = await notes.createSpace(name);
                  bump();
                  go({ view: "place", place: s.id });
                }}
              />
            </div>
          )}
          {!creating && spaces.length === 0 && (
            <p className="px-2.5 pt-1 text-[13px] leading-snug text-muted">{t("nav.spacesEmpty")}</p>
          )}
        </nav>
      </div>

      <nav aria-label={t("nav.more")} className="mt-2 flex flex-col gap-0.5 border-t border-line pt-2">
        <NavButton nav="trash" icon={<Trash2 />} label={t("nav.trash")} active={is("trash")} onClick={() => go({ view: "trash" })} />
        <NavButton nav="mcp" icon={<Plug />} label={t("nav.mcp")} active={is("mcp")} onClick={() => go({ view: "mcp" })} />
        <NavButton
          nav="settings"
          keys="goSettings"
          icon={<SlidersHorizontal />}
          label={t("nav.settings")}
          active={is("settings")}
          onClick={() => go({ view: "settings" })}
        />
      </nav>
      <UpdateLine />
    </aside>
  );
}
