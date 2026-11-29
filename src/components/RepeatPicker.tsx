import { useState } from "react";
import { Flag, Repeat as RepeatIcon } from "lucide-react";
import { useI18n } from "../i18n";
import { EVERY_DAY, WEEKDAYS, WEEKEND, maskDays, repeatLabel, weekdayBit, type Repeat } from "../lib/sessions";
import { DatePicker } from "./DatePicker";

/** The small ↻ by a session of a series, its rule on hover. */
export function RepeatMark({ repeat, className = "" }: { repeat: Repeat; className?: string }) {
  const { t, intl } = useI18n();
  const label = t("repeat.repeats", { rule: repeatLabel(t, intl, repeat) });
  return (
    <span title={label} className={`inline-flex shrink-0 ${className}`}>
      <RepeatIcon role="img" aria-label={label} className="size-3" />
    </span>
  );
}

type Preset = "once" | "daily" | "weekdays" | "weekend" | "weekly" | "custom";

/**
 * How a session repeats, as a row of choices: once, every day, on weekdays, on
 * weekends, every week on its own day, or on days picked one by one. Repeating,
 * "until" comes right under it, in plain sight: the first thing to decide.
 */
export function RepeatPicker({
  day,
  value,
  onChange,
}: {
  /** The session's day: "every week" means on its weekday. */
  day: string;
  value: Repeat | null;
  onChange: (repeat: Repeat | null) => void;
}) {
  const { t, intl } = useI18n();
  const weekly = weekdayBit(day);
  const masks: Partial<Record<Preset, number>> = { daily: EVERY_DAY, weekdays: WEEKDAYS, weekend: WEEKEND, weekly };
  const presetOf = (mask: number) => (Object.keys(masks) as Preset[]).find((p) => masks[p] === mask);
  const [custom, setCustom] = useState(!!value && !presetOf(value.weekdays));
  const current: Preset = !value ? "once" : custom ? "custom" : (presetOf(value.weekdays) ?? "custom");
  const weekday = new Intl.DateTimeFormat(intl, { weekday: "long" });
  const narrow = new Intl.DateTimeFormat(intl, { weekday: "narrow" });

  const pick = (p: Preset) => {
    setCustom(p === "custom");
    if (p === "once") return onChange(null);
    const weekdays = p === "custom" ? (value?.weekdays ?? weekly) : masks[p]!;
    onChange({ weekdays, until: value?.until ?? null });
  };
  const label: Record<Preset, string> = {
    once: t("repeat.once"),
    daily: t("repeat.daily"),
    weekdays: t("repeat.weekdays"),
    weekend: t("repeat.weekend"),
    weekly: t("repeat.weekly", { day: weekday.format(new Date(`${day}T12:00:00`)) }),
    custom: t("repeat.custom"),
  };

  return (
    <div className="flex flex-col gap-2" data-session-repeat>
      <div role="radiogroup" aria-label={t("session.repeat")} className="flex flex-wrap gap-1">
        {(Object.keys(label) as Preset[]).map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={current === p}
            data-repeat-preset={p}
            onClick={() => pick(p)}
            className={`h-7 rounded-md px-2.5 text-[12.5px] transition-colors ${
              current === p ? "bg-ink text-white" : "bg-soft text-muted hover:bg-soft-2 hover:text-ink"
            }`}
          >
            {label[p]}
          </button>
        ))}
      </div>
      {current === "custom" && value && (
        <div role="group" aria-label={t("repeat.days")} className="flex gap-1">
          {maskDays(EVERY_DAY).map((d, i) => {
            const bit = 1 << i;
            const on = (value.weekdays & bit) !== 0;
            return (
              <button
                key={i}
                type="button"
                aria-pressed={on}
                aria-label={weekday.format(d)}
                title={weekday.format(d)}
                data-repeat-day={i}
                // The last day stays: a series comes back at least once a week.
                onClick={() => (!on || value.weekdays !== bit) && onChange({ ...value, weekdays: value.weekdays ^ bit })}
                className={`grid size-7 place-items-center rounded-full text-[12px] font-medium uppercase transition-colors ${
                  on ? "bg-ink text-white" : "bg-soft text-muted hover:bg-soft-2 hover:text-ink"
                }`}
              >
                {narrow.format(d)}
              </button>
            );
          })}
        </div>
      )}
      {value && (
        <div
          data-repeat-until
          className="flex items-center gap-2 rounded-lg border-[1.5px] border-warn/50 bg-warn-bg py-1 pr-1 pl-3 text-[13px] font-medium text-warn"
        >
          <Flag aria-hidden className="size-[14px] shrink-0" />
          {t("repeat.until")}
          <span className="ml-auto">
            <DatePicker
              value={value.until}
              label={t("repeat.until")}
              placeholder={t("repeat.forever")}
              onChange={(until) => onChange({ ...value, until: until || null })}
            />
          </span>
        </div>
      )}
    </div>
  );
}
