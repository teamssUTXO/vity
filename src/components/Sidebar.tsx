import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Bell,
  CalendarDays,
  ChartNoAxesColumn,
  Ellipsis,
  Hash,
  Inbox,
  Palette,
  Pencil,
  Plug,
  Plus,
  Search,
  SlidersHorizontal,
  Sun,
  Trash2,
} from "lucide-react";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, type Space } from "../lib/notes";
import { COLORS, TINT } from "../lib/sessions";
import { useRoute, type Route } from "../lib/route";
import { ConfirmDialog, Menu } from "./ui";

function NavButton({
  icon,
  label,
  active,
  onClick,
  trailing,
  nav,
  dropPlace,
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
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-nav={nav}
      data-drop-place={dropPlace}
      aria-current={active ? "page" : undefined}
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
  n > 0 ? <span className="text-xs text-faint tabular-nums">{n}</span> : null;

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
      <Hash aria-hidden className="size-[15px] shrink-0 text-faint" />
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
        className="min-w-0 flex-1 bg-transparent py-0.5 text-[13.5px] outline-none placeholder:text-faint"
      />
    </div>
  );
}

function SpaceItem({ space }: { space: Space }) {
  const { t } = useI18n();
  const { route, go } = useRoute();
  const bump = useBump();
  const [renaming, setRenaming] = useState(false);
  const [picking, setPicking] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const tint = TINT[space.color ?? "gray"];
  const swatches = useRef<HTMLDivElement>(null);
  // Picking a colour ends with a pick, a click elsewhere or Escape.
  useEffect(() => {
    if (!picking) return;
    const onDown = (e: MouseEvent) => !swatches.current?.contains(e.target as Node) && setPicking(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setPicking(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [picking]);
  const active =
    (route.view === "place" || route.view === "page") && route.place === space.id;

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
        icon={<Hash style={{ color: tint.ink }} />}
        label={space.name}
        dropPlace={String(space.id)}
        active={active}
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
            { label: t("space.color"), icon: <Palette />, onSelect: () => setPicking(true) },
            { label: t("space.delete"), icon: <Trash2 />, danger: true, onSelect: () => setConfirm(true) },
          ]}
        />
      </div>
      {picking && (
        // Its colour: the one its sessions take, everywhere they show.
        <div ref={swatches} role="radiogroup" aria-label={t("space.color")} className="animate-pop flex flex-wrap gap-1 px-2.5 pt-1 pb-2">
          {COLORS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={space.color === c}
              aria-label={t(`color.${c}`)}
              title={t(`color.${c}`)}
              data-space-color={c}
              onClick={async () => {
                setPicking(false);
                await notes.setSpaceColor(space.id, c);
                bump();
              }}
              className={`grid size-5 place-items-center rounded-full transition-shadow ${
                space.color === c ? "shadow-[0_0_0_2px_#fafafa,0_0_0_3.5px_currentColor]" : "hover:shadow-[0_0_0_2px_#fafafa,0_0_0_3.5px_var(--color-line-strong)]"
              }`}
              style={{ background: TINT[c].bg, color: TINT[c].ink }}
            >
              <span className="size-2 rounded-full" style={{ background: TINT[c].ink }} />
            </button>
          ))}
        </div>
      )}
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

  const is = (view: Route["view"]) => route.view === view;
  const inInbox = (route.view === "place" || route.view === "page") && route.place === "inbox";

  return (
    <aside className="chrome flex w-[232px] shrink-0 flex-col border-r border-line bg-side px-2.5 py-3">
      <button
        type="button"
        onClick={onSearch}
        className="mb-2 flex items-center gap-2.5 rounded-lg border border-line bg-white px-2.5 py-1.5 text-left text-[13px] text-faint transition-colors hover:border-faint hover:text-muted"
      >
        <Search aria-hidden className="size-[14px]" />
        <span className="flex-1">{t("nav.search")}</span>
        <kbd>Ctrl K</kbd>
      </button>

      <nav className="flex flex-col gap-0.5">
        <NavButton nav="today" icon={<Sun />} label={t("nav.today")} active={is("today")} onClick={() => go({ view: "today" })} />
        <NavButton
          nav="calendar"
          icon={<CalendarDays />}
          label={t("nav.calendar")}
          active={is("calendar")}
          onClick={() => go({ view: "calendar" })}
        />
        <NavButton nav="alerts" icon={<Bell />} label={t("nav.alerts")} active={is("alerts")} onClick={() => go({ view: "alerts" })} />
        <NavButton nav="review" icon={<ChartNoAxesColumn />} label={t("nav.review")} active={is("review")} onClick={() => go({ view: "review" })} />
      </nav>

      <div className="mt-5 mb-1 flex items-center justify-between pr-1 pl-2.5">
        <span className="text-xs font-medium text-faint">{t("nav.spaces")}</span>
        <button
          type="button"
          onClick={() => setCreating(true)}
          aria-label={t("nav.newSpace")}
          title={t("nav.newSpace")}
          className="grid size-6 place-items-center rounded-md text-faint hover:bg-soft-2 hover:text-ink"
        >
          <Plus className="size-[14px]" />
        </button>
      </div>

      <div className="-mx-1 flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-1">
        <NavButton
          icon={<Inbox />}
          label={t("nav.inbox")}
          dropPlace="inbox"
          active={inInbox}
          onClick={() => go({ view: "place", place: "inbox" })}
          trailing={<Count n={inbox.length} />}
        />
        {spaces.map((s) => (
          <SpaceItem key={s.id} space={s} />
        ))}
        {creating && (
          <NameInput
            onCancel={() => setCreating(false)}
            onSubmit={async (name) => {
              setCreating(false);
              const s = await notes.createSpace(name);
              bump();
              go({ view: "place", place: s.id });
            }}
          />
        )}
        {!creating && spaces.length === 0 && (
          <p className="px-2.5 pt-1 text-[13px] leading-snug text-faint">{t("nav.spacesEmpty")}</p>
        )}
      </div>

      <nav className="mt-2 flex flex-col gap-0.5 border-t border-line pt-2">
        <NavButton icon={<Trash2 />} label={t("nav.trash")} active={is("trash")} onClick={() => go({ view: "trash" })} />
        <NavButton icon={<Plug />} label={t("nav.mcp")} active={is("mcp")} onClick={() => go({ view: "mcp" })} />
        <NavButton
          nav="settings"
          icon={<SlidersHorizontal />}
          label={t("nav.settings")}
          active={is("settings")}
          onClick={() => go({ view: "settings" })}
        />
      </nav>
    </aside>
  );
}
