import { Fragment, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { ComponentProps, ReactNode, RefObject } from "react";
import { createPortal } from "react-dom";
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

type SegmentedOption<T extends string> = { value: T; label: ReactNode } & Omit<
  ComponentProps<"button">,
  "value" | "type" | "role" | "onClick" | "children"
>;

/**
 * One choice among a few, as tabs in a soft track: a list's filter, a calendar's
 * view. A radio group: one tab stop, the arrows move the choice (and keep their
 * keys from page shortcuts). Extra button props (data-*, title…) go per option.
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  size = "md",
  className = "",
  title,
}: {
  label: string;
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  size?: "sm" | "md";
  className?: string;
  title?: string;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const current = Math.max(0, options.findIndex((o) => o.value === value));
  const move = (from: number, step: number) => {
    for (let k = 1; k <= options.length; k++) {
      const n = options.length;
      const i = (((from + step * k) % n) + n) % n;
      if (options[i].disabled) continue;
      onChange(options[i].value);
      buttons.current[i]?.focus();
      return;
    }
  };
  return (
    <div role="radiogroup" aria-label={label} title={title} data-own-keys className={`flex w-fit gap-0.5 rounded-lg bg-soft p-0.5 ${className}`}>
      {options.map(({ value: v, label: text, className: extra = "", ...props }, i) => {
        const on = i === current && v === value;
        return (
          <button
            key={v}
            ref={(el) => {
              buttons.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === current ? 0 : -1}
            onClick={() => onChange(v)}
            onKeyDown={(e) => {
              const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
              if (!step) return;
              e.preventDefault();
              move(i, step);
            }}
            className={`rounded-md transition-colors disabled:opacity-50 ${size === "sm" ? "px-2 py-0.5 text-[12px]" : "px-2.5 py-1 text-[13px]"} ${
              on ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
            } ${extra}`}
            {...props}
          >
            {text}
          </button>
        );
      })}
    </div>
  );
}

/** A titled group of rows in a bordered box: settings, the MCP page. */
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-[13px] font-medium text-muted">{title}</h2>
      <div className="divide-y divide-line rounded-2xl border border-line">{children}</div>
    </section>
  );
}

/** One setting in a Section: name and explanation on the left, its control on the right. */
export function Row({
  label,
  hint,
  control,
}: {
  label: string;
  hint?: ReactNode;
  control?: (ids: { labelId: string; hintId: string }) => ReactNode;
}) {
  const labelId = useId();
  const hintId = useId();
  return (
    <div className="flex min-h-[60px] items-center gap-6 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={labelId} className="font-medium">
          {label}
        </span>
        {hint && (
          <span id={hintId} className="text-[13px] break-words text-muted">
            {hint}
          </span>
        )}
      </div>
      {control && <div className="shrink-0">{control({ labelId, hintId })}</div>}
    </div>
  );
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

/** `tone="danger"`: red, for what cannot be undone. */
export function IconButton({
  label,
  tone,
  className = "",
  ...props
}: ComponentProps<"button"> & { label: string; tone?: "danger" }) {
  const color = tone === "danger" ? "text-danger hover:bg-danger/10" : "text-muted hover:bg-soft-2 hover:text-ink";
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={`grid size-7 shrink-0 place-items-center rounded-md ${color} transition-colors [&>svg]:size-[15px] ${className}`}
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

/** Room kept between a floating panel and the window's edges. */
const EDGE = 8;

/**
 * Places an open floating panel by its anchor, in fixed position, so a box that
 * scrolls (a side panel, a list) never cuts it: under the anchor (or over it, for
 * `side` "top"), flipped to the other side when that one has more room, aligned
 * on the anchor's `align` edge and kept inside the window; `side` "beside" puts
 * it at the anchor's right, or its left when there is no room. It follows the
 * anchor as things scroll, and its own size as it changes. `match`: as wide as
 * the anchor.
 *
 * The panel must be `fixed`, with no margin. A parent with a transform or a
 * filter (a blurred sticky header) holds fixed boxes: a probe beside the panel
 * finds where that box starts, so it lands right there too.
 */
export function useFloating(
  anchor: RefObject<HTMLElement | null>,
  panel: RefObject<HTMLElement | null>,
  open: boolean,
  {
    align = "left",
    side = "bottom",
    gap = 4,
    match = false,
  }: { align?: "left" | "right"; side?: "top" | "bottom" | "beside"; gap?: number; match?: boolean } = {},
) {
  useLayoutEffect(() => {
    const p = panel.current;
    if (!open || !p) return;
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      if (!a || !p.parentElement) return;
      if (match) p.style.width = `${a.width}px`;
      const probe = document.createElement("div");
      probe.style.cssText = "position:fixed;top:0;left:0";
      p.parentElement.appendChild(probe);
      const origin = probe.getBoundingClientRect();
      probe.remove();
      const { offsetWidth: w, offsetHeight: h } = p;
      if (side === "beside") {
        // On its right if it fits there, else on its left; its top at the anchor's, kept on screen.
        const right = a.right + gap + w <= innerWidth - EDGE;
        const left = right ? a.right + gap : a.left - gap - w >= EDGE ? a.left - gap - w : innerWidth - EDGE - w;
        const top = Math.max(EDGE, Math.min(a.top, innerHeight - EDGE - h));
        p.style.top = `${top - origin.top}px`;
        p.style.left = `${Math.max(EDGE, left) - origin.left}px`;
        p.style.transformOrigin = right ? "left top" : "right top";
        return;
      }
      const below = innerHeight - a.bottom - gap - EDGE;
      const above = a.top - gap - EDGE;
      const up = side === "top" ? above >= h || above > below : below < h && above > below;
      const top = up ? Math.max(EDGE, a.top - gap - h) : Math.max(EDGE, Math.min(a.bottom + gap, innerHeight - EDGE - h));
      const left = Math.max(EDGE, Math.min(align === "right" ? a.right - w : a.left, innerWidth - EDGE - w));
      p.style.top = `${top - origin.top}px`;
      p.style.left = `${left - origin.left}px`;
      p.style.transformOrigin = up ? "bottom" : "top";
    };
    place();
    const sized = new ResizeObserver(place);
    sized.observe(p);
    // Its own list scrolling does not move it.
    const scrolled = (e: Event) => !p.contains(e.target as Node) && place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", scrolled, true);
    return () => {
      sized.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", scrolled, true);
    };
  }, [anchor, panel, open, align, side, gap, match]);
}

type TriggerProps = { onClick: () => void; "aria-expanded": boolean };

/** Floating panel by its trigger (see `useFloating`); closes on outside click and Escape. */
export function Popover({
  trigger,
  children,
  align = "right",
  side = "bottom",
  role = "dialog",
  label,
  className = "",
  around,
  onOpenChange,
}: {
  trigger: (props: TriggerProps) => ReactNode;
  children: (close: () => void) => ReactNode;
  align?: "left" | "right";
  side?: "top" | "bottom";
  role?: "dialog" | "menu";
  label?: string;
  className?: string;
  /** Opens by this ancestor of the trigger (a selector), so it leaves all of it in view. */
  around?: string;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const changed = useRef(onOpenChange);
  changed.current = onOpenChange;
  useEffect(() => changed.current?.(open), [open]);
  const box = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const anchor = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    anchor.current = (around && box.current?.closest<HTMLElement>(around)) || box.current;
  });
  useFloating(anchor, panel, open, { align, side, gap: side === "top" ? 8 : 4 });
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
          ref={panel}
          role={role}
          aria-label={label}
          className={`animate-pop fixed z-50 rounded-xl border border-line bg-white shadow-[0_8px_24px_rgba(0,0,0,0.08)] ${className}`}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** `hint`: its keys, shown after it ("Ctrl+C"). `divided`: a line above it, starting a group. */
type MenuItem = { label: string; onSelect: () => void; danger?: boolean; icon?: ReactNode; checked?: boolean; hint?: string; divided?: boolean };

function MenuItems({ items, close }: { items: MenuItem[]; close: () => void }) {
  return items.map((it) => (
    <Fragment key={it.label}>
      {it.divided && <div role="separator" className="mx-1 my-1 h-px bg-line" />}
      <button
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
        {it.hint && <span className="pl-4 text-[12px] text-muted">{it.hint}</span>}
        {it.checked && <Check aria-hidden className="text-ink" />}
      </button>
    </Fragment>
  ));
}

const menuPanel = "min-w-[180px] p-1";

/** Small popover menu anchored under its trigger. */
export function Menu({
  trigger,
  items,
  align = "right",
  onOpenChange,
}: {
  trigger: (props: TriggerProps) => ReactNode;
  items: MenuItem[];
  align?: "left" | "right";
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Popover trigger={trigger} align={align} role="menu" className={menuPanel} onOpenChange={onOpenChange}>
      {(close) => <MenuItems items={items} close={close} />}
    </Popover>
  );
}

/**
 * A menu opened where the pointer is (a right click), with Menu's look. Clicked, it
 * leaves the focus where it was; it closes on a click away and on Escape.
 */
export function ContextMenu({ at, items, onClose }: { at: { x: number; y: number }; items: MenuItem[]; onClose: () => void }) {
  const anchor = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useFloating(anchor, panel, true, { gap: 0 });
  useEscape(onClose);
  useEffect(() => {
    const away = (e: Event) => !panel.current?.contains(e.target as Node) && onClose();
    window.addEventListener("mousedown", away);
    window.addEventListener("blur", onClose);
    return () => {
      window.removeEventListener("mousedown", away);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);
  return createPortal(
    <>
      <span ref={anchor} aria-hidden style={{ position: "fixed", left: at.x, top: at.y }} />
      <div
        ref={panel}
        role="menu"
        onMouseDown={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
        className={`chrome animate-pop fixed z-50 rounded-xl border border-line bg-white shadow-[0_8px_24px_rgba(0,0,0,0.08)] ${menuPanel}`}
      >
        <MenuItems items={items} close={onClose} />
      </div>
    </>,
    document.body,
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
    <div className="animate-fade fixed inset-0 z-50 grid place-items-center bg-black/20 p-6" onMouseDown={onClose}>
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

/** The mark of an important reminder: an exclamation mark, as tall as an icon. */
export function ImportantMark({ className = "size-3" }: { className?: string }) {
  return (
    <span aria-hidden data-important-mark className={`grid shrink-0 place-items-center text-[1.1em] leading-none font-bold ${className}`}>
      !
    </span>
  );
}
