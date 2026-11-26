export type View = "today" | "calendar" | "alerts" | "mcp";

type Item = { id: View; label: string; icon: React.ReactNode };

const items: Item[] = [
  {
    id: "today",
    label: "Aujourd'hui",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2" />
      </svg>
    ),
  },
  {
    id: "calendar",
    label: "Calendrier",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="5" width="18" height="16" rx="3" />
        <path d="M3 10h18M8 3v4M16 3v4" />
      </svg>
    ),
  },
  {
    id: "alerts",
    label: "Alertes",
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0" />
      </svg>
    ),
  },
];

const mcpItem: Item = {
  id: "mcp",
  label: "MCP",
  icon: (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M9 7V3M15 7V3M6 7h12v4a6 6 0 0 1-12 0zM12 17v4" />
    </svg>
  ),
};

function NavButton({ it, active, onClick }: { it: Item; active: boolean; onClick: () => void }) {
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
      {it.label}
    </button>
  );
}

export function Sidebar({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  return (
    <aside className="chrome flex w-[220px] shrink-0 flex-col gap-0.5 border-r border-line bg-side px-2.5 py-3">
      <nav className="flex flex-col gap-0.5">
        {items.map((it) => (
          <NavButton key={it.id} it={it} active={view === it.id} onClick={() => onChange(it.id)} />
        ))}
      </nav>

      <div className="px-2.5 pt-5 pb-1 text-xs font-medium text-faint">Espaces</div>
      <p className="px-2.5 text-[13px] leading-snug text-faint">
        Tes espaces projets apparaîtront ici.
      </p>

      <div className="mt-auto border-t border-line pt-2">
        <NavButton it={mcpItem} active={view === "mcp"} onClick={() => onChange("mcp")} />
      </div>
    </aside>
  );
}
