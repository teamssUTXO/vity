import { useEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { Check, CircleCheck, CircleDot, CirclePause, FileText, Lightbulb, type LucideIcon } from "lucide-react";
import { useI18n } from "../i18n";
import type { Status } from "../lib/notes";

/**
 * Closes an overlay on Escape. A capture listener marks the event handled so
 * nested overlays (a menu inside a dialog) close one at a time.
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

/** Each status by a shape and a colour, so it reads without its word. */
export const STATUS_LOOK: Record<Status, { icon: LucideIcon; className: string }> = {
  idea: { icon: Lightbulb, className: "text-[#7c3aed]" },
  active: { icon: CircleDot, className: "text-info" },
  paused: { icon: CirclePause, className: "text-warn" },
  done: { icon: CircleCheck, className: "text-ok" },
};

/** A note's status: its mark, and its word unless `bare`. */
export function StatusMark({
  status,
  bare = false,
  className = "text-[12px] text-muted",
}: {
  status: Status;
  bare?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const look = STATUS_LOOK[status];
  const Icon = look.icon;
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 ${className}`} title={bare ? t(`pageStatus.${status}`) : undefined}>
      <Icon aria-hidden className={`size-[13px] ${look.className}`} strokeWidth={2.2} />
      {bare ? <span className="sr-only">{t(`pageStatus.${status}`)}</span> : t(`pageStatus.${status}`)}
    </span>
  );
}

export function PageIcon({ className = "" }: { className?: string }) {
  return <FileText aria-hidden className={`size-[15px] shrink-0 ${className}`} strokeWidth={1.8} />;
}

type TriggerProps = { onClick: () => void; "aria-expanded": boolean };

/** Floating panel anchored under its trigger; closes on outside click and Escape. */
export function Popover({
  trigger,
  children,
  align = "right",
  side = "bottom",
  role = "dialog",
  label,
  className = "",
}: {
  trigger: (props: TriggerProps) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  side?: "top" | "bottom";
  role?: "dialog" | "menu";
  label?: string;
  className?: string;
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
          role={role}
          aria-label={label}
          className={`animate-pop absolute z-30 rounded-xl border border-line bg-white shadow-[0_8px_24px_rgba(0,0,0,0.08)] ${
            side === "top" ? "bottom-full mb-2 origin-bottom" : "top-full mt-1"
          } ${
            align === "right" ? "right-0" : "left-0"
          } ${className}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

type MenuItem = { label: string; onSelect: () => void; danger?: boolean; icon?: ReactNode; checked?: boolean };

/** Small popover menu anchored under its trigger. */
export function Menu({
  trigger,
  items,
  align = "right",
}: {
  trigger: (props: TriggerProps) => ReactNode;
  items: MenuItem[];
  align?: "left" | "right";
}) {
  return (
    <Popover trigger={trigger} align={align} role="menu" className="min-w-[180px] p-1">
      {(close) =>
        items.map((it) => (
          <button
            key={it.label}
            type="button"
            role={it.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={it.checked}
            onClick={() => {
              close();
              it.onSelect();
            }}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-soft [&>svg]:size-[14px] ${
              it.danger ? "text-danger" : "text-ink"
            }`}
          >
            {it.icon}
            <span className="flex-1">{it.label}</span>
            {it.checked && <Check aria-hidden className="text-ink" />}
          </button>
        ))
      }
    </Popover>
  );
}

/** On/off switch with the ARIA switch role. */
export function Switch({
  checked,
  onChange,
  disabled,
  ...aria
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      {...aria}
      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors disabled:opacity-40 ${
        checked ? "bg-ink" : "bg-line-strong"
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 size-4 rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform ${
          checked ? "translate-x-4" : ""
        }`}
      />
    </button>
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
