import { useState } from "react";
import { ChevronDown, Repeat as RepeatIcon } from "lucide-react";
import { useI18n } from "../i18n";
import { EVERY_DAY, WEEKDAYS, WEEKEND, maskDays, repeatLabel, weekdayBit, type Repeat } from "../lib/sessions";
import { DatePicker } from "./DatePicker";
import { Menu } from "./ui";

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

/**
 * How a session repeats: once, every day, on weekdays, every week on its own day,
 * or on days picked one by one; then until when (for good by default).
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
  const preset = (mask: number) => mask === EVERY_DAY || mask === WEEKDAYS || mask === WEEKEND || mask === weekly;
  const [custom, setCustom] = useState(!!value && !preset(value.weekdays));
  const pick = (weekdays: number | null, choose = false) => {
    setCustom(choose);
    onChange(weekdays === null ? null : { weekdays, until: value?.until ?? null });
  };
  const is = (mask: number) => !custom && value?.weekdays === mask;
  const weekday = new Intl.DateTimeFormat(intl, { weekday: "long" });
  const narrow = new Intl.DateTimeFormat(intl, { weekday: "narrow" });
  const days = maskDays(EVERY_DAY);

  return (
    <div className="flex flex-col items-start gap-2">
      <Menu
        align="left"
        trigger={(p) => (
          <button
            type="button"
            {...p}
            data-session-repeat
            aria-label={`${t("session.repeat")}: ${value ? repeatLabel(t, intl, value) : t("repeat.once")}`}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors hover:bg-soft [&>svg]:size-[14px] ${
              value ? "text-ink" : "text-muted"
            }`}
          >
            <RepeatIcon aria-hidden className={value ? "" : "text-faint"} />
            {value ? repeatLabel(t, intl, value) : t("repeat.once")}
            <ChevronDown aria-hidden className="text-faint" />
          </button>
        )}
        items={[
          { label: t("repeat.once"), onSelect: () => pick(null), checked: !value },
          { label: t("repeat.daily"), onSelect: () => pick(EVERY_DAY), checked: is(EVERY_DAY) },
          { label: t("repeat.weekdays"), onSelect: () => pick(WEEKDAYS), checked: is(WEEKDAYS) },
          { label: t("repeat.weekend"), onSelect: () => pick(WEEKEND), checked: is(WEEKEND) },
          {
            label: t("repeat.weekly", { day: weekday.format(new Date(`${day}T12:00:00`)) }),
            onSelect: () => pick(weekly),
            checked: is(weekly),
          },
          { label: t("repeat.custom"), onSelect: () => pick(value?.weekdays ?? weekly, true), checked: custom },
        ]}
      />
      {custom && value && (
        <div role="group" aria-label={t("repeat.days")} className="flex gap-1 pl-1">
          {days.map((d, i) => {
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
        <div className="flex items-center gap-1 pl-2 text-[12px] text-muted">
          {t("repeat.until")}
          <DatePicker
            value={value.until}
            label={t("repeat.until")}
            placeholder={t("repeat.forever")}
            onChange={(until) => onChange({ ...value, until: until || null })}
          />
        </div>
      )}
    </div>
  );
}
