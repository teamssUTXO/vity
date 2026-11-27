import { useState } from "react";
import { Bell, FileText, Repeat, Trash2 } from "lucide-react";
import { DatePicker } from "../components/DatePicker";
import { Button, IconButton } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { alerts as api, formatWhen, nextTime, RECURRENCES, type Alert, type Recurrence } from "../lib/alerts";
import { useBump, useData } from "../lib/data";
import { toIsoDay, todayIso } from "../lib/dates";
import { useRoute } from "../lib/route";
import { PageHeader } from "./PageHeader";

const REPEAT_LABEL: Record<Recurrence | "none", MessageKey> = {
  none: "alerts.repeatNone",
  daily: "alerts.repeatDaily",
  weekdays: "alerts.repeatWeekdays",
  weekly: "alerts.repeatWeekly",
};

const pad = (n: number) => String(n).padStart(2, "0");

/** The next full hour, as a default time. */
function nextHour() {
  const d = new Date();
  d.setHours(d.getHours() + 1, 0, 0, 0);
  return { day: toIsoDay(d), time: `${pad(d.getHours())}:00` };
}

type Draft = { id: number | null; message: string; day: string; time: string; repeat: Recurrence | null };

const emptyDraft = (): Draft => ({ id: null, message: "", ...nextHour(), repeat: null });

function AlertForm({ draft, setDraft }: { draft: Draft; setDraft: (d: Draft) => void }) {
  const { t } = useI18n();
  const bump = useBump();
  const [error, setError] = useState("");

  const save = async () => {
    const input = {
      message: draft.message,
      fire_at: `${draft.day}T${draft.time}`,
      recurrence: draft.repeat,
      page_id: null,
    };
    try {
      if (draft.id === null) await api.create(input);
      else await api.update(draft.id, input);
      setDraft(emptyDraft());
      setError("");
      bump();
    } catch (e) {
      setError(String(e));
    }
  };

  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-line p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <input
        value={draft.message}
        data-alert-message
        onChange={(e) => setDraft({ ...draft, message: e.target.value })}
        placeholder={t("alerts.messagePlaceholder")}
        aria-label={t("alerts.message")}
        className="h-10 rounded-lg bg-transparent px-1 text-[16px] font-medium outline-none placeholder:font-normal placeholder:text-faint"
      />
      <div className="flex flex-wrap items-center gap-2">
        <DatePicker
          value={draft.day}
          clearable={false}
          label={t("alerts.day")}
          onChange={(day) => day && setDraft({ ...draft, day })}
        />
        <input
          type="time"
          value={draft.time}
          data-alert-time
          required
          aria-label={t("alerts.time")}
          onChange={(e) => setDraft({ ...draft, time: e.target.value })}
          className="h-8 rounded-lg border border-line px-2 text-[13px] tabular-nums outline-none focus:border-line-strong"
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
        <div className="ml-auto flex gap-2">
          {draft.id !== null && (
            <Button type="button" onClick={() => setDraft(emptyDraft())}>
              {t("common.cancel")}
            </Button>
          )}
          <Button variant="primary" type="submit" disabled={!draft.message.trim()}>
            {draft.id === null ? t("alerts.add") : t("alerts.save")}
          </Button>
        </div>
      </div>
      {error && <p className="text-[13px] text-warn">{error}</p>}
    </form>
  );
}

function AlertRow({ alert, onEdit }: { alert: Alert; onEdit: () => void }) {
  const { t, intl } = useI18n();
  const bump = useBump();
  const { go } = useRoute();
  const words = { today: t("date.today"), tomorrow: t("date.tomorrow") };
  return (
    <li className="group relative">
      <button
        type="button"
        onClick={onEdit}
        className="flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-soft"
      >
        <span className="w-28 shrink-0 pt-px text-[13px] text-muted tabular-nums">
          {formatWhen(nextTime(alert), intl, words)}
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-10">
          <span className="truncate font-medium">{alert.message}</span>
          <span className="flex flex-wrap items-center gap-3 text-xs text-faint">
            {alert.recurrence && (
              <span className="flex items-center gap-1">
                <Repeat className="size-3" />
                {t(REPEAT_LABEL[alert.recurrence])}
              </span>
            )}
            {alert.snoozed_until && <span>{t("alerts.snoozed")}</span>}
            {alert.page_title && (
              <span
                role="link"
                tabIndex={0}
                onClick={(e) => {
                  e.stopPropagation();
                  go({ view: "page", id: alert.page_id!, place: "inbox" });
                }}
                className="flex items-center gap-1 hover:text-ink"
              >
                <FileText className="size-3" />
                {alert.page_title}
              </span>
            )}
          </span>
        </span>
      </button>
      <IconButton
        label={t("alerts.delete")}
        className="invisible absolute top-2 right-2 group-hover:visible focus-visible:visible"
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

/** Alerts: set a message for a day and time; it shows full screen on every screen. */
export function AlertsView() {
  const { t } = useI18n();
  const bump = useBump();
  const { data: list } = useData(api.list, []);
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
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-10 py-10">
      <div className="flex items-end justify-between gap-4">
        <PageHeader title={t("nav.alerts")}>{t("alerts.intro")}</PageHeader>
        <Button onClick={test} data-alert-test>
          <Bell className="size-3.5" />
          {t("alerts.test")}
        </Button>
      </div>

      <AlertForm draft={draft} setDraft={setDraft} />

      <section className="flex flex-col gap-2">
        <h2 className="px-1 text-[13px] font-medium text-muted">{t("alerts.upcoming")}</h2>
        {list && list.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line px-4 py-6 text-center text-[13px] text-muted">
            {t("alerts.empty")}
          </p>
        ) : (
          <ul className="flex flex-col">
            {(list ?? []).map((a) => (
              <AlertRow
                key={a.id}
                alert={a}
                onEdit={() =>
                  setDraft({
                    id: a.id,
                    message: a.message,
                    day: a.fire_at.slice(0, 10),
                    time: a.fire_at.slice(11, 16),
                    repeat: a.recurrence,
                  })
                }
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
