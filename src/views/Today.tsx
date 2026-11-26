import { ArrowRight, CalendarDays, TriangleAlert } from "lucide-react";
import { HomeCover, ModuleTiles } from "../components/HomeHero";
import { TaskDnd } from "../components/TaskDnd";
import { TaskGhost, TaskList, TaskProgress } from "../components/TaskList";
import { PageIcon, StatusChip } from "../components/ui";
import { useI18n } from "../i18n";
import type { AppStatus } from "../lib/api";
import { useData } from "../lib/data";
import { formatDay, todayIso } from "../lib/dates";
import { notes, type PageSummary } from "../lib/notes";
import { COVER_HIDDEN, useStoredFlag } from "../lib/prefs";
import { tasks } from "../lib/tasks";
import { useRoute } from "../lib/route";
import { PageHeader } from "./PageHeader";

function DueRow({ page, today }: { page: PageSummary; today: string }) {
  const { t, intl } = useI18n();
  const { go } = useRoute();
  const late = page.next_step_date! < today;
  return (
    <li>
      <button
        type="button"
        onClick={() =>
          go({ view: "page", id: page.id, place: page.space_id ?? "inbox" })
        }
        className="flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-soft"
      >
        <PageIcon className="mt-[3px] text-faint" />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium">
              {page.title || t("common.untitled")}
            </span>
            {page.status && <StatusChip status={page.status} />}
          </span>
          {page.next_step && (
            <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-muted">
              <ArrowRight aria-hidden className="size-3 shrink-0" />
              <span className="truncate">{page.next_step}</span>
            </span>
          )}
        </span>
        <span
          className={`shrink-0 pt-px text-xs ${late ? "font-medium text-warn" : "text-faint"}`}
        >
          {late
            ? `${t("today.overdue")} · ${formatDay(page.next_step_date!, intl)}`
            : t("date.today")}
        </span>
      </button>
    </li>
  );
}

export function Today({ status }: { status: AppStatus | null }) {
  const { t, rich, shortcut, intl } = useI18n();
  const date = new Intl.DateTimeFormat(intl, {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(new Date());
  const [coverHidden, setCoverHidden] = useStoredFlag(COVER_HIDDEN);
  const today = todayIso();
  const { go } = useRoute();
  const { data: pages } = useData(() => notes.pages("all"), []);
  const { data: todayTasks } = useData(() => tasks.day(today), [today]);
  const due = (pages ?? [])
    .filter(
      (p) =>
        p.next_step_date && p.next_step_date <= today && p.status !== "done",
    )
    .sort((a, b) => a.next_step_date!.localeCompare(b.next_step_date!));

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-8 px-10 py-10">
      {coverHidden ? (
        <PageHeader eyebrow={date} title={t("today.title")} />
      ) : (
        <HomeCover date={date} onHide={() => setCoverHidden(true)} />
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
          <TaskProgress items={todayTasks} />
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
          <TaskDnd overlay={(task) => <TaskGhost task={task} />}>
            <TaskList date={today} items={todayTasks} />
          </TaskDnd>
        </div>
      </section>

      <section className="flex flex-col gap-2.5">
        <h2 className="text-[13px] font-medium text-muted">
          {t("today.nextSteps")}
        </h2>
        {pages && due.length === 0 ? (
          <div className="flex flex-col gap-0.5 rounded-2xl border border-dashed border-line px-4 py-6 text-center">
            <span className="font-medium">{t("today.nextStepsEmpty")}</span>
            <span className="text-[13px] text-muted">
              {t("today.nextStepsHint")}
            </span>
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line">
            {due.map((p) => (
              <DueRow key={p.id} page={p} today={today} />
            ))}
          </ul>
        )}
      </section>

      <ModuleTiles />

      <p className="text-[13px] text-faint">{t("today.hint")}</p>
    </div>
  );
}
