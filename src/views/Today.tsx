import { CalendarDays, TriangleAlert } from "lucide-react";
import { HomeCover, ModuleTiles } from "../components/HomeHero";
import { DayList } from "../components/DayList";
import { useI18n } from "../i18n";
import type { AppStatus } from "../lib/api";
import { useData } from "../lib/data";
import { dayItems } from "../lib/day";
import { todayIso } from "../lib/dates";
import { notes } from "../lib/notes";
import { COVER_HIDDEN, useStoredFlag } from "../lib/prefs";
import { tasks } from "../lib/tasks";
import { useRoute } from "../lib/route";
import { PageHeader } from "./PageHeader";

export function Today({ status }: { status: AppStatus | null }) {
  const { t, rich, shortcut } = useI18n();
  const [coverHidden, setCoverHidden] = useStoredFlag(COVER_HIDDEN);
  const today = todayIso();
  const { go } = useRoute();
  const { data: pages } = useData(() => notes.pages("all"), []);
  const { data: todayTasks } = useData(() => tasks.day(today), [today]);
  // Notes due today, and late ones not done yet: they wait here like carried tasks.
  const due = (pages ?? [])
    .filter((p) => p.next_step_date && p.next_step_date <= today && p.status !== "done")
    .sort((a, b) => a.next_step_date!.localeCompare(b.next_step_date!));
  const items = dayItems(todayTasks ?? [], due, today, t("common.untitled"));

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-8 px-10 py-10">
      {coverHidden ? (
        <PageHeader title={t("today.title")} />
      ) : (
        <HomeCover onHide={() => setCoverHidden(true)} />
      )}

      {status && !status.hotkey.registered && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl bg-warn-bg px-4 py-3 text-[13px] text-warn"
        >
          <TriangleAlert aria-hidden className="mt-px size-4 shrink-0" />
          <span>
            {rich("today.hotkeyConflict", {
              key: <kbd>{shortcut(status.hotkey.shortcut)}</kbd>,
            })}
          </span>
        </div>
      )}

      <section className="flex flex-col gap-2.5">
        <div className="flex items-center gap-3">
          <h2 className="text-[13px] font-medium text-muted">
            {t("tasks.title")}
          </h2>
          <button
            type="button"
            onClick={() => go({ view: "calendar" })}
            className="ml-auto flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted hover:bg-soft hover:text-ink"
          >
            <CalendarDays aria-hidden className="size-3.5" />
            {t("today.openCalendar")}
          </button>
        </div>
        <div className="rounded-2xl border border-line p-1.5">
          {/* No drag here: Today is for doing, the calendar is for planning. */}
          <DayList date={today} items={items} />
        </div>
      </section>

      <ModuleTiles />

      <p className="text-[13px] text-faint">{t("today.hint")}</p>
    </div>
  );
}
