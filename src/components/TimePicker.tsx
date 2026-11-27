import { useEffect, useRef, useState } from "react";
import type React from "react";
import { Clock } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");

/** Every quarter of an hour, for the list. */
const SLOTS = Array.from({ length: 96 }, (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`);

/**
 * Reads a typed time the way people write it: "9", "930", "09:30", "9h30", "21.15".
 * Returns `HH:MM`, or null when it is not a time.
 */
export function parseTime(text: string): string | null {
  const s = text.trim().toLowerCase().replace(/\s/g, "");
  const m = /^(\d{1,2})(?:[:h.]?(\d{2}))?(?:h|:)?$/.exec(s);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  return h < 24 && min < 60 ? `${pad(h)}:${pad(min)}` : null;
}

/**
 * Time field: type it ("9h30" works) or pick it from a list of quarter hours that
 * opens under the field, scrolled to the time chosen. `value` and `onChange` use
 * `HH:MM`. Extra props (data-*, aria-label) go on the text field.
 */
export function TimePicker({
  value,
  onChange,
  ...input
}: {
  value: string;
  onChange: (time: string) => void;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const [text, setText] = useState(value);
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLUListElement>(null);
  // The closest quarter at or before the time: where the list opens.
  const near = [...SLOTS].reverse().find((s) => s <= value) ?? SLOTS[0];

  // Follow the value from outside, but never rewrite what is being typed.
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setText(value);
  }, [value]);
  useEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>(`[data-slot="${near}"]`)?.scrollIntoView({ block: "center" });
  }, [open, near]);

  const pick = (time: string) => {
    typing.current = false;
    onChange(time);
    setText(time);
  };

  return (
    <div className="relative">
      <Clock aria-hidden className="pointer-events-none absolute top-1/2 left-2 size-[14px] -translate-y-1/2 text-muted" />
      <input
        {...input}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        value={text}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          typing.current = true;
          setText(e.target.value);
          const time = parseTime(e.target.value);
          if (time) onChange(time);
        }}
        onBlur={() => {
          typing.current = false;
          setOpen(false);
          setText(parseTime(text) ?? value);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && open) {
            e.stopPropagation();
            setOpen(false);
          }
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            // From a time off the list, Up goes to the quarter just before it.
            const back = SLOTS.includes(value) ? -1 : 0;
            const i = SLOTS.indexOf(near) + (e.key === "ArrowDown" ? 1 : back);
            pick(SLOTS[(i + SLOTS.length) % SLOTS.length]);
            setOpen(true);
          }
        }}
        className="h-7 w-[84px] rounded-md bg-transparent pr-2 pl-7 text-[13px] tabular-nums outline-none hover:bg-soft focus:bg-soft"
      />
      {open && (
        <ul
          ref={list}
          role="listbox"
          // Keep the focus in the field while picking.
          onMouseDown={(e) => e.preventDefault()}
          className="animate-pop absolute top-full left-0 z-30 mt-1 flex max-h-[232px] w-[112px] flex-col overflow-y-auto rounded-xl border border-line bg-white p-1 shadow-[0_8px_24px_rgba(0,0,0,0.08)]"
        >
          {SLOTS.map((s) => (
            <li key={s}>
              <button
                type="button"
                role="option"
                aria-selected={s === value}
                data-slot={s}
                tabIndex={-1}
                onClick={() => {
                  pick(s);
                  setOpen(false);
                }}
                className={`w-full rounded-lg px-2.5 py-1.5 text-left text-[13px] tabular-nums transition-colors ${
                  s === value ? "bg-ink text-white" : s === near ? "bg-soft text-ink" : "text-muted hover:bg-soft hover:text-ink"
                }`}
              >
                {s}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
