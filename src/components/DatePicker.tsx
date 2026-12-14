import { DayPicker } from "@daypicker/react";
import { enUS, fr } from "@daypicker/react/locale";
import "@daypicker/react/style.css";
import { CalendarDays, X } from "lucide-react";
import { useI18n } from "../i18n";
import { formatDay, fromIsoDay, toIsoDay } from "../lib/dates";
import { IconButton, Popover } from "./ui";

const addDays = (d: Date, n: number) => {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
};

const nextMonday = (d: Date) => addDays(d, (8 - d.getDay()) % 7 || 7);

/**
 * Day picker in a popover: quick choices first, then a month grid.
 * `value` and `onChange` use `YYYY-MM-DD`; "" clears the date.
 */
export function DatePicker({
  value,
  onChange,
  label,
  iconOnly = false,
  clearable = true,
  placeholder,
  align = "right",
}: {
  value: string | null;
  onChange: (iso: string) => void;
  label: string;
  /** Compact trigger for list rows: just the calendar icon. */
  iconOnly?: boolean;
  clearable?: boolean;
  /** Shown with no day picked (by default "Pick a date"). */
  placeholder?: string;
  /** The trigger's edge the calendar lines up with. */
  align?: "left" | "right";
}) {
  const { t, locale, intl } = useI18n();
  const selected = value ? fromIsoDay(value) : undefined;
  const today = new Date();
  const quick = [
    { label: t("date.today"), day: today },
    { label: t("date.tomorrow"), day: addDays(today, 1) },
    { label: t("date.nextWeek"), day: nextMonday(today) },
  ];

  return (
    <Popover
      align={align}
      label={label}
      className="w-[300px] p-2"
      trigger={(p) =>
        iconOnly ? (
          <IconButton label={label} {...p}>
            <CalendarDays />
          </IconButton>
        ) : (
          <button
            type="button"
            {...p}
            aria-label={value ? t("common.labelled", { label, value: formatDay(value, intl) }) : label}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors hover:bg-soft [&>svg]:size-[14px] ${
              value ? "text-ink" : "text-muted hover:text-ink"
            }`}
          >
            <CalendarDays aria-hidden />
            {value ? formatDay(value, intl) : (placeholder ?? t("date.pick"))}
          </button>
        )
      }
    >
      {(close) => {
        const pick = (iso: string) => {
          onChange(iso);
          close();
        };
        return (
          <div className="flex flex-col gap-1">
            <div className="mb-1 flex gap-2 border-b border-line px-1 pt-1 pb-2.5">
              {quick.map((q) => (
                <button
                  key={q.label}
                  type="button"
                  onClick={() => pick(toIsoDay(q.day))}
                  className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                    value === toIsoDay(q.day)
                      ? "bg-ink text-white"
                      : "bg-soft text-muted hover:bg-soft-2 hover:text-ink"
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
            <DayPicker
              mode="single"
              selected={selected}
              defaultMonth={selected ?? today}
              onSelect={(d) => d && pick(toIsoDay(d))}
              locale={locale === "fr" ? fr : enUS}
              weekStartsOn={1}
              showOutsideDays
              autoFocus
              className="vity-calendar"
            />
            {value && clearable && (
              <button
                type="button"
                onClick={() => pick("")}
                className="flex items-center justify-center gap-1.5 rounded-md py-1.5 text-xs text-muted hover:bg-soft hover:text-ink [&>svg]:size-3"
              >
                <X aria-hidden />
                {t("date.clear")}
              </button>
            )}
          </div>
        );
      }}
    </Popover>
  );
}
