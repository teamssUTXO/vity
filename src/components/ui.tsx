import { useEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { FileText, Lightbulb } from "lucide-react";
import { useI18n } from "../i18n";
import type { Kind, Status } from "../lib/notes";

/**
 * Escape normally hides the whole window (App). Overlays claim it first:
 * a capture listener runs before the window-level one and marks the event handled.
 */
export function useEscape(onEscape: () => void, active = true) {
  const ref = useRef(onEscape);
  ref.current = onEscape;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      ref.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active]);
}

type Variant = "primary" | "secondary" | "ghost" | "danger";
const variants: Record<Variant, string> = {
  primary: "bg-ink text-white hover:bg-ink-hover",
  secondary: "border border-line bg-white text-ink hover:bg-soft",
  ghost: "text-muted hover:bg-soft hover:text-ink",
  danger: "bg-danger text-white hover:opacity-90",
};

export function Button({
  variant = "secondary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: Variant }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[13px] font-medium transition-colors disabled:opacity-50 ${variants[variant]} ${className}`}
    />
  );
}

export function IconButton({
  label,
  className = "",
  ...props
}: ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={`grid size-7 shrink-0 place-items-center rounded-md text-muted transition-colors hover:bg-soft-2 hover:text-ink [&>svg]:size-[15px] ${className}`}
    />
  );
}

const statusStyle: Record<Status, string> = {
  idea: "bg-info-bg text-info",
  active: "bg-ok-bg text-ok",
  paused: "bg-warn-bg text-warn",
  done: "bg-soft-2 text-muted",
};

export function StatusChip({ status }: { status: Status }) {
  const { t } = useI18n();
  return (
    <span className={`shrink-0 rounded-full px-2 py-px text-xs font-medium ${statusStyle[status]}`}>
      {t(`cardStatus.${status}`)}
    </span>
  );
}

export const statusChipClass = (s: Status) => statusStyle[s];

export function KindIcon({ kind, className = "" }: { kind: Kind; className?: string }) {
  const Icon = kind === "card" ? Lightbulb : FileText;
  return <Icon aria-hidden className={`size-[15px] shrink-0 ${className}`} strokeWidth={1.8} />;
}

/** Small popover menu anchored under its trigger. */
export function Menu({
  trigger,
  items,
  align = "right",
}: {
  trigger: (props: { onClick: () => void; "aria-expanded": boolean }) => ReactNode;
  items: { label: string; onSelect: () => void; danger?: boolean; icon?: ReactNode }[];
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEscape(() => setOpen(false), open);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("mousedown", onDown);
    return () => window.removeEventListener("mousedown", onDown);
  }, [open]);
  return (
    <div ref={box} className="relative">
      {trigger({ onClick: () => setOpen((o) => !o), "aria-expanded": open })}
      {open && (
        <div
          role="menu"
          className={`animate-pop absolute top-full z-30 mt-1 min-w-[180px] rounded-xl border border-line bg-white p-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)] ${
            align === "right" ? "right-0" : "left-0"
          }`}
        >
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                it.onSelect();
              }}
              className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-soft [&>svg]:size-[14px] ${
                it.danger ? "text-danger" : "text-ink"
              }`}
            >
              {it.icon}
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  onConfirm,
  onClose,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEscape(onClose);
  useEffect(() => cancelRef.current?.focus(), []);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/20 p-6" onMouseDown={onClose}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-title"
        aria-describedby="confirm-body"
        onMouseDown={(e) => e.stopPropagation()}
        className="animate-pop w-full max-w-[400px] rounded-2xl bg-white p-5 shadow-[0_20px_60px_rgba(0,0,0,0.15)]"
      >
        <h2 id="confirm-title" className="font-head text-[17px] font-semibold">
          {title}
        </h2>
        <p id="confirm-body" className="mt-1.5 text-muted">
          {body}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button ref={cancelRef} onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Splits a search snippet on \u0001…\u0002 markers into text and <mark>. */
export function Snippet({ text }: { text: string }) {
  const parts = text.split(/(\u0001[^\u0002]*\u0002)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("\u0001") ? <mark key={i}>{p.slice(1, -1)}</mark> : <span key={i}>{p}</span>,
      )}
    </>
  );
}
