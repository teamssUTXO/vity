import { useEffect, useRef, useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { Bell, Check, ChevronDown, ChevronRight, Clock, FileText, Maximize2, Repeat, Trash2 } from "lucide-react";
import { DatePicker } from "../components/DatePicker";
import { TimePicker } from "../components/TimePicker";
import { Button, IconButton, Menu } from "../components/ui";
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
/** Alerts shown in the list per page. */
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
const draftOf = (a: Alert): Draft => ({
  id: a.id,
  message: a.message,
  day: a.fire_at.slice(0, 10),
  time: a.fire_at.slice(11, 16),
  repeat: a.recurrence,
  important: a.important,
});

/** A titled group of rows in one card, like Settings. */
function Section({ title, aside, children }: { title: ReactNode; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <div className="flex items-baseline gap-2">
        <h2 className="text-[13px] font-medium text-muted first-letter:uppercase">{title}</h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** How often it comes back: a small menu, its choice on the button. */
function RepeatMenu({ value, onChange }: { value: Recurrence | null; onChange: (r: Recurrence | null) => void }) {
  const { t } = useI18n();
  return (
    <Menu
      align="left"
      items={(["none", ...RECURRENCES] as const).map((r) => ({
        label: t(REPEAT_LABEL[r]),
        checked: (value ?? "none") === r,
        onSelect: () => onChange(r === "none" ? null : r),
      }))}
      trigger={(p) => (
        <button
          type="button"
          {...p}
          aria-haspopup="menu"
          aria-label={`${t("alerts.repeat")}: ${t(REPEAT_LABEL[value ?? "none"])}`}
          data-alert-repeat
          className="inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors hover:bg-soft aria-expanded:bg-soft"
        >
          <Repeat aria-hidden className="size-[14px] text-muted" />
          {t(REPEAT_LABEL[value ?? "none"])}
          <ChevronDown aria-hidden className="size-3 text-faint" />
        </button>
      )}
    />
  );
}

/**
 * Writes a reminder: its words, then when, how often and how loud, on one line.
 * A new one stays on top of the page; one being changed opens in its row, where
 * a click elsewhere or Escape leaves it as it was (`onClose`).
 */
function Composer({ draft, setDraft, onClose }: { draft: Draft; setDraft: Dispatch<SetStateAction<Draft>>; onClose?: () => void }) {
  const { t } = useI18n();
  const bump = useBump();
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  const editing = draft.id !== null;

  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!editing) return;
    const onDown = (e: MouseEvent) => {
      if (!form.current?.contains(e.target as Node)) close.current?.();
    };
    // The pickers' own lists close first on Escape.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close.current?.();
    };
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [editing]);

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
      setError("");
      if (editing) onClose?.();
      // A new one: the composer empties, keeping anything typed while it was saving.
      else setDraft((d) => (d.message === draft.message ? emptyDraft() : d));
      bump();
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <form
      ref={form}
      data-alert-form={editing ? "edit" : "new"}
      className={editing ? "animate-pop bg-soft/60" : "rounded-2xl border border-line bg-white transition-colors focus-within:border-line-strong"}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="flex items-center gap-3 px-4 pt-3 pb-1.5">
        <Bell aria-hidden className="size-4 shrink-0 text-faint" />
        <input
          value={draft.message}
          autoFocus={editing}
          data-alert-message
          onChange={(e) => setDraft((d) => ({ ...d, message: e.target.value }))}
          placeholder={t("alerts.messagePlaceholder")}
          aria-label={t("alerts.message")}
          className="h-9 min-w-0 flex-1 bg-transparent text-[15px] font-medium outline-none placeholder:font-normal placeholder:text-faint"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1 px-3 pb-3">
        <DatePicker value={draft.day} clearable={false} label={t("alerts.day")} onChange={(day) => day && setDraft((d) => ({ ...d, day }))} />
        <TimePicker
          value={draft.time}
          data-alert-time
          required
          aria-label={t("alerts.time")}
          onChange={(time) => setDraft((d) => ({ ...d, time }))}
        />
        <span aria-hidden className="mx-1 h-4 w-px bg-line" />
        <RepeatMenu value={draft.repeat} onChange={(repeat) => setDraft((d) => ({ ...d, repeat }))} />
        <button
          type="button"
          aria-pressed={draft.important}
          data-alert-important
          title={t("alerts.importantHint")}
          onClick={() => setDraft((d) => ({ ...d, important: !d.important }))}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] transition-colors ${
            draft.important ? "bg-ink text-white" : "text-muted hover:bg-soft hover:text-ink"
          }`}
        >
          <Maximize2 aria-hidden className="size-3.5" />
          {t("alerts.important")}
        </button>
        <div className="ml-auto flex gap-1.5">
          {editing && (
            <Button variant="ghost" onClick={onClose}>
              {t("common.cancel")}
            </Button>
          )}
          <Button variant="primary" type="submit" disabled={!draft.message.trim()}>
            {editing ? t("alerts.save") : t("alerts.add")}
          </Button>
        </div>
      </div>
      {error && <p className="px-4 pb-3 text-[13px] text-warn">{error}</p>}
    </form>
  );
}

/** What else a reminder carries, as quiet tags under its words. */
function Tag({ icon, children, className = "text-muted" }: { icon: ReactNode; children: ReactNode; className?: string }) {
  return <span className={`inline-flex items-center gap-1 [&>svg]:size-3 ${className}`}>{icon}{children}</span>;
}

/** One reminder: its time, its words and tags, how soon. A click opens it here to change. */
function Row({ alert, next, onEdit }: { alert: Alert; next: boolean; onEdit: () => void }) {
  const { t } = useI18n();
  const bump = useBump();
  const { go } = useRoute();
  const countdown = useCountdown();
  const when = nextTime(alert);
  return (
    <div className="group relative flex items-center">
      <button
        type="button"
        onClick={onEdit}
        className="flex min-w-0 flex-1 items-center gap-4 py-3 pr-12 pl-4 text-left transition-colors hover:bg-soft/60 focus-visible:bg-soft/60"
      >
        <span className="w-12 shrink-0 font-head text-[15px] font-semibold tabular-nums">{when.slice(11, 16)}</span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[14px] font-medium">{alert.message}</span>
          {(alert.recurrence || alert.snoozed_until || alert.important || alert.page_title) && (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
              {alert.snoozed_until && (
                <Tag icon={<Clock aria-hidden />} className="text-warn">
                  {t("alerts.snoozedUntil", { time: alert.snoozed_until.slice(11, 16) })}
                </Tag>
              )}
              {alert.recurrence && <Tag icon={<Repeat aria-hidden />}>{t(REPEAT_LABEL[alert.recurrence])}</Tag>}
              {alert.important && <Tag icon={<Maximize2 aria-hidden />}>{t("alerts.important")}</Tag>}
              {alert.page_title && (
                <span
                  role="link"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    go({ view: "page", id: alert.page_id!, place: "inbox" });
                  }}
                  className="inline-flex min-w-0 items-center gap-1 text-muted underline-offset-2 hover:text-ink hover:underline"
                >
                  <FileText aria-hidden className="size-3 shrink-0" />
                  <span className="truncate">{alert.page_title}</span>
                </span>
              )}
            </span>
          )}
        </span>
        <span className={`shrink-0 text-[13px] tabular-nums ${next ? "font-medium text-ink" : "text-faint"}`}>
          {next && <span className="sr-only">{t("alerts.next")}: </span>}
          {countdown(when)}
        </span>
      </button>
      <IconButton
        label={t("alerts.delete")}
        className="absolute right-3 opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
        onClick={async () => {
          await api.remove(alert.id);
          bump();
        }}
      >
        <Trash2 />
      </IconButton>
    </div>
  );
}

/** What is coming, a titled card per day; the next one reads first. */
function Upcoming({ list, edit, setEdit }: { list: Alert[]; edit: Draft | null; setEdit: Dispatch<SetStateAction<Draft | null>> }) {
  const dayLabel = useDayLabel();
  const groups = new Map<string, Alert[]>();
  for (const a of list) {
    const day = nextTime(a).slice(0, 10);
    groups.set(day, [...(groups.get(day) ?? []), a]);
  }
  const setDraft: Dispatch<SetStateAction<Draft>> = (u) => setEdit((e) => e && (typeof u === "function" ? u(e) : u));
  return (
    <div className="flex flex-col gap-6">
      {[...groups].map(([day, items]) => (
        <Section key={day} title={dayLabel(day)} aside={<span className="text-xs text-faint tabular-nums">{items.length}</span>}>
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {items.map((a) => (
              <li key={a.id} data-alert-row={a.id}>
                {edit?.id === a.id ? (
                  <Composer draft={edit} setDraft={setDraft} onClose={() => setEdit(null)} />
                ) : (
                  <Row alert={a} next={a.id === list[0].id} onEdit={() => setEdit(draftOf(a))} />
                )}
              </li>
            ))}
          </ul>
        </Section>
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
    <section className="flex flex-col gap-2.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="vity-alerts-recent"
        data-alerts-recent
        onClick={() => setOpen(!open)}
        className="-ml-1 flex w-fit items-center gap-1 rounded-md px-1 text-[13px] font-medium text-muted transition-colors hover:text-ink"
      >
        <ChevronRight aria-hidden className={`size-3.5 transition-transform duration-200 ${open ? "rotate-90" : ""}`} />
        {t("alerts.recent")}
      </button>
      {open && (
        <ul id="vity-alerts-recent" className="animate-pop divide-y divide-line rounded-2xl border border-line bg-white">
          {list.map((e) => {
            const look = ACTION[e.action];
            return (
              <li key={e.id} data-recent={e.action} className="flex items-center gap-3 px-4 py-2.5 text-[13px]">
                <span aria-hidden className={`grid size-5 shrink-0 place-items-center rounded-full ${look.className}`}>
                  {look.icon}
                </span>
                <span className="min-w-0 flex-1 truncate text-ink">{e.message}</span>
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

/** Reminders: write one, see what is coming day by day, and what was answered lately. */
export function AlertsView() {
  const { t } = useI18n();
  const bump = useBump();
  useMinuteTick();
  // A page of the list at a time; one more than shown tells if there are more.
  const [limit, setLimit] = useState(PAGE);
  const { data: page } = useData(() => api.list(limit + 1), [limit]);
  const list = page?.slice(0, limit);
  const more = (page?.length ?? 0) > limit;
  const { data: recent } = useData(() => api.recent(5), []);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  /** The reminder open in its row, being changed. */
  const [edit, setEdit] = useState<Draft | null>(null);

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
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-10 py-10">
      <div className="flex items-start justify-between gap-6">
        <PageHeader title={t("nav.alerts")}>{t("alerts.intro")}</PageHeader>
        <Button onClick={test} data-alert-test className="mt-1.5 shrink-0 whitespace-nowrap">
          <Bell className="size-3.5" />
          {t("alerts.test")}
        </Button>
      </div>

      <Composer draft={draft} setDraft={setDraft} />

      {list && list.length === 0 ? (
        <Section title={t("alerts.upcoming")}>
          <div className="flex flex-col items-center gap-1 rounded-2xl border border-line px-6 py-9 text-center">
            <Bell aria-hidden className="mb-1.5 size-5 text-faint" />
            <span className="text-[14px] font-medium">{t("alerts.emptyTitle")}</span>
            <span className="max-w-[360px] text-[13px] text-muted">{t("alerts.empty")}</span>
          </div>
        </Section>
      ) : (
        <div className="flex flex-col gap-3">
          <Upcoming list={list ?? []} edit={edit} setEdit={setEdit} />
          {more && (
            <button
              type="button"
              data-alerts-more
              onClick={() => setLimit((n) => n + PAGE)}
              className="mx-auto rounded-lg px-3 py-1.5 text-[13px] text-muted transition-colors hover:bg-soft hover:text-ink"
            >
              {t("alerts.more")}
            </button>
          )}
        </div>
      )}

      <Recent list={recent ?? []} />
    </div>
  );
}
