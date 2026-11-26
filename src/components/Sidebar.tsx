import type { ReactNode } from "react";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";

export type View = "today" | "calendar" | "alerts" | "mcp" | "settings";

type Item = { id: View; label: MessageKey; icon: ReactNode };

const svg = (path: ReactNode) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
    {path}
  </svg>
);

const mainItems: Item[] = [
  {
    id: "today",
    label: "nav.today",
    icon: svg(
      <>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2" />
      </>,
    ),
  },
  {
    id: "calendar",
    label: "nav.calendar",
    icon: svg(
      <>
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </>,
    ),
  },
  {
    id: "alerts",
    label: "nav.alerts",
    icon: svg(<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" />),
  },
];

const footerItems: Item[] = [
  {
    id: "mcp",
    label: "nav.mcp",
    icon: svg(<path d="M9 7V3M15 7V3M6 7h12v4a6 6 0 0 1-12 0zM12 17v4" />),
  },
  {
    id: "settings",
    label: "nav.settings",
    icon: svg(
      <>
        <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
        <circle cx="16" cy="7" r="2" />
        <circle cx="10" cy="17" r="2" />
      </>,
    ),
  },
];

function NavButton({ it, active, onClick }: { it: Item; active: boolean; onClick: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-[13.5px] transition-colors ${
        active ? "bg-soft-2 text-ink" : "text-muted hover:bg-soft hover:text-ink"
      }`}
    >
      <span className="size-[15px] shrink-0 [&>svg]:size-full">{it.icon}</span>
      {t(it.label)}
    </button>
  );
}

export function Sidebar({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  const { t } = useI18n();
  return (
    <aside className="chrome flex w-[220px] shrink-0 flex-col gap-0.5 border-r border-line bg-side px-2.5 py-3">
      <nav className="flex flex-col gap-0.5">
        {mainItems.map((it) => (
          <NavButton key={it.id} it={it} active={view === it.id} onClick={() => onChange(it.id)} />
        ))}
      </nav>

      <div className="px-2.5 pt-5 pb-1 text-xs font-medium text-faint">{t("nav.spaces")}</div>
      <p className="px-2.5 text-[13px] leading-snug text-faint">{t("nav.spacesEmpty")}</p>

      <nav className="mt-auto flex flex-col gap-0.5 border-t border-line pt-2">
        {footerItems.map((it) => (
          <NavButton key={it.id} it={it} active={view === it.id} onClick={() => onChange(it.id)} />
        ))}
      </nav>
    </aside>
  );
}
