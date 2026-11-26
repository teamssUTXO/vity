import { getCurrentWindow } from "@tauri-apps/api/window";
import { useI18n } from "../i18n";
import { api } from "../lib/api";

// Resolved on click so the UI also renders outside Tauri (plain browser preview).
const win = () => getCurrentWindow();

function ControlButton({
  label,
  onClick,
  danger,
  children,
}: {
  label: string;
  onClick: () => void;
  danger?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={`grid h-full w-11 place-items-center text-muted transition-colors ${
        danger ? "hover:bg-[#e81123] hover:text-white" : "hover:bg-soft"
      }`}
    >
      {children}
    </button>
  );
}

export function TitleBar() {
  const { t } = useI18n();
  return (
    <header
      data-tauri-drag-region
      className="chrome flex h-9 shrink-0 items-center justify-between border-b border-line pl-3.5"
    >
      <div data-tauri-drag-region className="flex items-center gap-2 text-xs text-muted">
        <Logo />
        <span data-tauri-drag-region className="font-head text-[13px] font-semibold text-ink">
          vity
        </span>
      </div>
      <div className="flex h-full">
        <ControlButton label={t("titlebar.minimize")} onClick={() => win().minimize()}>
          <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 5h10" stroke="currentColor" /></svg>
        </ControlButton>
        <ControlButton label={t("titlebar.maximize")} onClick={() => win().toggleMaximize()}>
          <svg width="10" height="10" viewBox="0 0 10 10"><rect x="0.5" y="0.5" width="9" height="9" fill="none" stroke="currentColor" /></svg>
        </ControlButton>
        <ControlButton label={t("titlebar.hide")} onClick={() => api.hideMainWindow()} danger>
          <svg width="10" height="10" viewBox="0 0 10 10"><path d="M0 0l10 10M10 0L0 10" stroke="currentColor" /></svg>
        </ControlButton>
      </div>
    </header>
  );
}

export function Logo({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="8" fill="#0a0a0a" />
      <rect x="8" y="10" width="16" height="2.5" rx="1.25" fill="#fff" />
      <rect x="8" y="16.5" width="9" height="2.5" rx="1.25" fill="#fff" />
    </svg>
  );
}
