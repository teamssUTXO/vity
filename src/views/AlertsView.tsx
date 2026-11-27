import { useEffect, useRef, useState } from "react";
import type React from "react";
import type { ReactNode } from "react";
import { Bell, Check, ChevronRight, Clock, FileText, Maximize2, Pencil, Repeat, Trash2 } from "lucide-react";
import { DatePicker } from "../components/DatePicker";
import { TimePicker } from "../components/TimePicker";
import { Button, IconButton } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { alerts as api, nextTime, RECURRENCES, type Alert, type AlertAction, type AlertLogEntry, type Recurrence } from "../lib/alerts";
import { useCountdown, useMinuteTick } from "../lib/countdown";
import { useBump, useData } from "../lib/data";
import { fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import { useStoredFlag } from "../lib/prefs";
import { useRoute } from "../lib/route";
import { PageHeader } from "./PageHeader";

const REPEAT_LABEL: Record<Recurrence | "none", MessageKey> = {
  none: "alerts.repeatNone",
  daily: "alerts.repeatDaily",
  weekdays: "alerts.repeatWeekdays",
  weekly: "alerts.repeatWeekly",
};

const pad = (n: number) => String(n).padStart(2, "0");
/** Alerts shown in the timeline per page. */
const PAGE = 20;
/** Remembers whether "Lately" is open. */
const RECENT_OPEN = "vity.alertsRecentOpen";
/** The next full hour, as a default time. */
function nextHour() {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return { day: toIsoDay(d), time: `${pad(d.getHours())}:00` };
}

/** "Today", "Tomorrow", or "Monday 30 November". */
function useDayLabel() {
  const { t, locale } = useI18n();
  return (day: string) => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    if (day === todayIso()) return t("date.today");
    if (day === toIsoDay(tomorrow)) return t("date.tomorrow");
    return new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(day));
  };
}

type Draft = { id: number | null; message: string; day: string; time: string; repeat: Recurrence | null; important: boolean };
const emptyDraft = (): Draft => ({ id: null, message: "", ...nextHour(), repeat: null, important: false });

function Composer({ draft, setDraft }: { draft: Draft; setDraft: React.Dispatch<React.SetStateAction<Draft>> }) {
  const { t } = useI18n();
  const bump = useBump();
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const editing = draft.id !== null;

  // Editing an alert: a click anywhere else, or Escape, leaves it as it was.
  useEffect(() => {
    if (!editing) return;
    const cancel = () => {
      setDraft(emptyDraft());
      setError("");
    };
    const onDown = (e: MouseEvent) => {
      if (!form.current?.contains(e.target as Node)) cancel();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [editing, setDraft]);

  const save = async () => {
    const input = {
      message: draft.message,
      fire_at: `${draft.day}T${draft.time}`,
      recurrence: draft.repeat,
      page_id: null,
      important: draft.important,
    };
    try {
      if (draft.id === null) await api.create(input);
      else await api.update(draft.id, input);
      // Keep anything typed while it was saving.
      const saved = draft;
      setDraft((d) => (d.message === saved.message && d.id === saved.id ? emptyDraft() : d));
      setError("");
      bump();
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <form
      ref={form}
      data-alert-form={editing ? "edit" : "new"}
      className={`rounded-2xl border bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] focus-within:border-line-strong ${
        editing ? "border-line-strong" : "border-line"
      }`}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex items-center gap-3 px-4 pt-3.5 pb-2">
        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-soft text-muted">
          {draft.id === null ? <Bell className="size-4" /> : <Pencil className="size-3.5" />}
        </span>
        <input
          value={draft.message}
          data-alert-message
          onChange={(e) => setDraft({ ...draft, message: e.target.value })}
          placeholder={t("alerts.messagePlaceholder")}
          aria-label={t("alerts.message")}
          className="h-9 min-w-0 flex-1 bg-transparent text-[16px] font-medium outline-none placeholder:font-normal placeholder:text-faint"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-2.5">
        <DatePicker value={draft.day} clearable={false} label={t("alerts.day")} onChange={(day) => day && setDraft({ ...draft, day })} />
        <TimePicker
          value={draft.time}
          data-alert-time
          required
          aria-label={t("alerts.time")}
          onChange={(time) => setDraft((d) => ({ ...d, time }))}
        />
        <div role="radiogroup" aria-label={t("alerts.repeat")} className="flex gap-0.5 rounded-lg bg-soft p-0.5">
          {(["none", ...RECURRENCES] as const).map((r) => {
            const on = (draft.repeat ?? "none") === r;
            return (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => setDraft({ ...draft, repeat: r === "none" ? null : r })}
                className={`rounded-md px-2.5 py-1 text-[13px] transition-colors ${
                  on ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
                }`}
              >
                {t(REPEAT_LABEL[r])}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-pressed={draft.important}
          data-alert-important
          title={t("alerts.importantHint")}
          onClick={() => setDraft({ ...draft, important: !draft.important })}
          className={`flex h-7 items-center gap-1.5 rounded-lg px-2.5 text-[13px] transition-colors ${
            draft.important ? "bg-ink text-white" : "text-muted hover:bg-soft hover:text-ink"
          }`}
        >
          <Maximize2 className="size-3.5" />
          {t("alerts.important")}
        </button>
        <div className="ml-auto flex gap-2">
          {draft.id !== null && (
            <Button type="button" variant="ghost" onClick={() => setDraft(emptyDraft())}>
              {t("common.cancel")}
            </Button>
          )}
          <Button variant="primary" type="submit" disabled={!draft.message.trim()}>
            {draft.id === null ? t("alerts.add") : t("alerts.save")}
          </Button>
        </div>
      </div>
      {error && <p className="px-4 pb-3 text-[13px] text-warn">{error}</p>}
    </form>
  );
}

function TimelineRow({ alert, next, editing, onEdit }: { alert: Alert; next: boolean; editing: boolean; onEdit: () => void }) {
  const { t } = useI18n();
  const bump = useBump();
  const { go } = useRoute();
  const countdown = useCountdown();
  const when = nextTime(alert);
  return (
    <li className="group relative flex gap-4" data-alert-row={alert.id}>
      <span className="w-14 shrink-0 pt-2.5 text-right font-head text-[17px] font-semibold tabular-nums">{when.slice(11, 16)}</span>
      <span aria-hidden className="relative flex w-3 shrink-0 justify-center">
        <span className="absolute top-0 bottom-0 w-px bg-line group-last:bottom-auto group-last:h-4" />
        <span
          className={`relative mt-[15px] size-2.5 rounded-full ring-4 ring-white ${
            next ? "bg-ink" : alert.snoozed_until ? "bg-warn" : "border-2 border-line-strong bg-white"
          }`}
        />
      </span>
      <button
        type="button"
        onClick={onEdit}
        aria-pressed={editing}
        className={`mb-1 flex min-w-0 flex-1 items-start gap-3 rounded-xl px-3 py-2 text-left transition-colors hover:bg-soft ${
          editing ? "bg-soft" : ""
        }`}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium">{alert.message}</span>
            {next && (
              <span className="shrink-0 rounded-full bg-ink px-2 py-px text-[11px] font-medium text-white">{t("alerts.next")}</span>
            )}
          </span>
          <span className="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            {alert.recurrence && (
              <span className="flex items-center gap-1 rounded-md bg-soft px-1.5 py-0.5">
                <Repeat className="size-3" />
                {t(REPEAT_LABEL[alert.recurrence])}
              </span>
            )}
            {alert.snoozed_until && (
              <span className="flex items-center gap-1 rounded-md bg-warn-bg px-1.5 py-0.5 text-warn">
                <Clock className="size-3" />
                {t("alerts.snoozedUntil", { time: alert.snoozed_until.slice(11, 16) })}
              </span>
            )}
            {alert.page_title && (
              <span
                role="link"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  go({ view: "page", id: alert.page_id!, place: "inbox" });
                }}
                className="flex items-center gap-1 rounded-md bg-soft px-1.5 py-0.5 hover:text-ink"
              >
                <FileText className="size-3" />
                {alert.page_title}
              </span>
            )}
          </span>
        </span>
        <span className="shrink-0 pt-0.5 pr-8 text-[13px] text-faint tabular-nums">{countdown(when)}</span>
      </button>
      <IconButton
        label={t("alerts.delete")}
        className="invisible absolute top-1.5 right-1.5 group-hover:visible focus-visible:visible"
        onClick={async () => {
          await api.remove(alert.id);
          bump();
        }}
      >
        <Trash2 />
      </IconButton>
    </li>
  );
}

function Timeline({ list, editing, onEdit }: { list: Alert[]; editing: number | null; onEdit: (a: Alert) => void }) {
  const dayLabel = useDayLabel();
  const groups = new Map<string, Alert[]>();
  for (const a of list) {
    const day = nextTime(a).slice(0, 10);
    groups.set(day, [...(groups.get(day) ?? []), a]);
  }
  return (
    <div className="flex flex-col rounded-2xl border border-line bg-white px-3 py-4">
      {[...groups].map(([day, items]) => (
        <section key={day} className="flex flex-col gap-1 border-t border-line pt-4 first:border-t-0 first:pt-0 [&:not(:last-child)]:pb-4">
          <h3 className="flex items-baseline gap-2 pb-1 pl-[88px] font-head text-[15px] font-semibold first-letter:uppercase">
            {dayLabel(day)}
            <span className="font-sans text-xs font-normal text-faint">{items.length}</span>
          </h3>
          <ul className="flex flex-col">
            {items.map((a) => (
              <TimelineRow key={a.id} alert={a} next={a.id === list[0].id} editing={a.id === editing} onEdit={() => onEdit(a)} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** How an answer looks in "Lately": its icon, colors and words. */
const ACTION: Record<AlertAction, { icon: ReactNode; className: string; label: MessageKey }> = {
  done: { icon: <Check className="size-3" />, className: "bg-ok-bg text-ok", label: "alerts.actionDone" },
  snoozed: { icon: <Clock className="size-3" />, className: "bg-warn-bg text-warn", label: "alerts.actionSnoozed" },
};

function Recent({ list }: { list: AlertLogEntry[] }) {
  const { t, intl } = useI18n();
  const [open, setOpen] = useStoredFlag(RECENT_OPEN);
  if (!list.length) return null;
  const fmt = new Intl.DateTimeFormat(intl, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <section className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="vity-alerts-recent"
        data-alerts-recent
        onClick={() => setOpen(!open)}
        className="flex w-fit items-center gap-1.5 text-[13px] font-medium text-muted hover:text-ink"
      >
        <ChevronRight aria-hidden className={`size-3.5 transition-transform ${open ? "rotate-90" : ""}`} />
        {t("alerts.recent")}
      </button>
      {open && (
        <ul id="vity-alerts-recent" className="flex flex-col rounded-2xl border border-line bg-white px-2 py-1.5">
          {list.map((e) => {
            const look = ACTION[e.action];
            return (
              <li key={e.id} data-recent={e.action} className="flex items-center gap-3 px-2 py-1.5 text-[13px]">
                <span title={t(look.label)} className={`grid size-5 shrink-0 place-items-center rounded-full ${look.className}`}>
                  {look.icon}
                </span>
                <span className="min-w-0 flex-1 truncate">{e.message}</span>
                <span className="shrink-0 text-xs text-muted">{t(look.label)}</span>
                <span className="w-32 shrink-0 text-right text-xs whitespace-nowrap text-faint tabular-nums">{fmt.format(new Date(e.at))}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** Alerts: plan one, see what is coming as a timeline, and what was answered lately. */
export function AlertsView() {
  const { t } = useI18n();
  const bump = useBump();
  useMinuteTick();
  // A page of the timeline at a time; one more than shown tells if there are more.
  const [limit, setLimit] = useState(PAGE);
  const { data: page } = useData(() => api.list(limit + 1), [limit]);
  const list = page?.slice(0, limit);
  const more = (page?.length ?? 0) > limit;
  const { data: recent } = useData(() => api.recent(5), []);
  const [draft, setDraft] = useState<Draft>(emptyDraft);

  const test = async () => {
    const d = new Date();
    await api.create({
      message: t("alerts.testMessage"),
      fire_at: `${todayIso()}T${pad(d.getHours())}:${pad(d.getMinutes())}`,
      recurrence: null,
      page_id: null,
    });
    bump();
  };

  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-col gap-10 px-10 py-10">
      <div className="flex items-end justify-between gap-4">
        <PageHeader title={t("nav.alerts")}>{t("alerts.intro")}</PageHeader>
        <Button onClick={test} data-alert-test>
          <Bell className="size-3.5" />
          {t("alerts.test")}
        </Button>
      </div>

      <Composer draft={draft} setDraft={setDraft} />

      <section className="flex flex-col gap-3 border-t border-line pt-8">
        <h2 className="text-[13px] font-medium text-muted">{t("alerts.upcoming")}</h2>
        {list && list.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line px-6 py-10 text-center">
            <span className="grid size-10 place-items-center rounded-full bg-soft text-muted">
              <Bell className="size-4" />
            </span>
            <span className="font-medium">{t("alerts.emptyTitle")}</span>
            <span className="max-w-[380px] text-[13px] text-muted">{t("alerts.empty")}</span>
          </div>
        ) : (
          <Timeline
            list={list ?? []}
            editing={draft.id}
            onEdit={(a) =>
              setDraft({
                id: a.id,
                message: a.message,
                day: a.fire_at.slice(0, 10),
                time: a.fire_at.slice(11, 16),
                repeat: a.recurrence,
                important: a.important,
              })
            }
          />
        )}
        {more && (
          <button
            type="button"
            data-alerts-more
            onClick={() => setLimit((n) => n + PAGE)}
            className="mx-auto rounded-lg px-3 py-1.5 text-[13px] text-muted hover:bg-soft hover:text-ink"
          >
            {t("alerts.more")}
          </button>
        )}
      </section>

      <Recent list={recent ?? []} />
    </div>
  );
}
