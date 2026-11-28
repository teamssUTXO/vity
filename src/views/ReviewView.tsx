import { useState } from "react";
import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight, FileText } from "lucide-react";
import { IconButton } from "../components/ui";
import { useI18n } from "../i18n";
import { useData } from "../lib/data";
import { formatDay, fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import { notes } from "../lib/notes";
import { TINT, formatDuration, repeatLabel, sessions, toMin, workedSecs, type Color, type Session } from "../lib/sessions";
import { PageHeader } from "./PageHeader";

type Period = "week" | "month";

/** The days of the week (Monday first) or the month holding `day`, moved by `offset` periods. */
function rangeOf(period: Period, offset: number) {
  const d = new Date();
  if (period === "week") {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
    return Array.from({ length: 7 }, (_, i) => {
      const x = new Date(d);
      x.setDate(d.getDate() + i);
      return toIsoDay(x);
    });
  }
  const first = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return Array.from({ length: count }, (_, i) => toIsoDay(new Date(first.getFullYear(), first.getMonth(), i + 1)));
}

/** Minutes a session was planned for: its slot, when it had one. */
const plannedMin = (s: Session) => (s.start && s.end ? toMin(s.end) - toMin(s.start) : 0);

function Tile({ label, value, sub }: { label: string; value: ReactNode; sub?: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-2xl border border-line px-4 py-3.5">
      <span className="text-[12px] text-muted">{label}</span>
      <span className="font-head text-[26px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{value}</span>
      {sub && <span className="text-[12px] text-faint">{sub}</span>}
    </div>
  );
}

type Project = { key: string; name: string; color: Color | "gray"; secs: number };

/** Time worked per project: one bar each, longest first, named and valued at its tip. */
function ByProject({ projects, total }: { projects: Project[]; total: number }) {
  const { t } = useI18n();
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(...projects.map((p) => p.secs), 1);
  return (
    <ul className="flex flex-col gap-2.5" aria-label={t("review.byProject")}>
      {projects.map((p) => {
        const share = Math.round((p.secs / Math.max(total, 1)) * 100);
        return (
          <li
            key={p.key}
            data-review-project={p.key}
            className="relative grid grid-cols-[minmax(0,150px)_minmax(0,1fr)] items-center gap-3 rounded-lg py-0.5"
            onMouseEnter={() => setHover(p.key)}
            onMouseLeave={() => setHover(null)}
          >
            <span className="flex min-w-0 items-center gap-2 text-[13px]">
              <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: TINT[p.color].ink }} />
              <span className="truncate">{p.name}</span>
            </span>
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className="h-2.5 rounded-r-[4px] transition-[width] duration-500"
                style={{ width: `${Math.max(1.5, (p.secs / max) * 82)}%`, background: TINT[p.color].ink }}
              />
              <span className="shrink-0 text-[12px] text-muted tabular-nums">{formatDuration(t, p.secs)}</span>
            </span>
            {hover === p.key && (
              <span role="tooltip" className="pointer-events-none absolute -top-8 left-[150px] z-10 rounded-lg bg-ink px-2 py-1 text-[12px] whitespace-nowrap text-white">
                {t("review.share", { name: p.name, time: formatDuration(t, p.secs), share })}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Time worked per day: one column each on a shared baseline; hover tells the day and the time. */
function ByDay({ days, secs, today }: { days: string[]; secs: number[]; today: string }) {
  const { t, intl } = useI18n();
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(...secs, 1);
  const week = days.length <= 7;
  const label = (d: string) =>
    week ? new Intl.DateTimeFormat(intl, { weekday: "short" }).format(fromIsoDay(d)) : String(Number(d.slice(8)));
  return (
    <div className="flex flex-col gap-2">
      <div className="relative flex h-36 items-end gap-[2px] border-b border-line" role="list" aria-label={t("review.byDay")}>
        {days.map((d, i) => (
          <div
            key={d}
            role="listitem"
            aria-label={`${formatDay(d, intl)}: ${formatDuration(t, secs[i])}`}
            className="flex h-full flex-1 cursor-default items-end justify-center"
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
          >
            <span
              className={`w-full max-w-6 rounded-t-[4px] transition-[height,background-color] duration-500 ${
                hover === i ? "bg-ink" : d === today ? "bg-ink/80" : "bg-ink/45"
              }`}
              style={{ height: secs[i] ? `${Math.max(3, (secs[i] / max) * 100)}%` : 0 }}
            />
          </div>
        ))}
        {hover !== null && (
          <span
            role="tooltip"
            className="pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-ink px-2 py-1 text-[12px] whitespace-nowrap text-white"
            style={{ left: `${((hover + 0.5) / days.length) * 100}%` }}
          >
            {formatDay(days[hover], intl)} · {formatDuration(t, secs[hover])}
          </span>
        )}
      </div>
      <div className="flex gap-[2px] text-[10.5px] text-faint capitalize">
        {days.map((d, i) => (
          <span key={d} className={`flex-1 text-center ${d === today ? "font-semibold text-ink" : ""}`}>
            {week || i % 5 === 0 || d === today ? label(d) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

type Series = { id: number; title: string; color: Color | "gray"; rule: string; list: Session[] };

/** How each series held over the period: one mark per session, filled when done. */
function BySeries({ series }: { series: Series[] }) {
  const { t, intl } = useI18n();
  return (
    <ul className="flex flex-col" aria-label={t("review.series")}>
      {series.map((s) => {
        const done = s.list.filter((x) => x.state === "done").length;
        const secs = s.list.reduce((sum, x) => sum + workedSecs(x), 0);
        const ink = TINT[s.color].ink;
        return (
          <li
            key={s.id}
            data-review-series={s.id}
            className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_auto] items-center gap-4 border-b border-line py-2.5 text-[13px] last:border-0"
          >
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{s.title}</span>
              <span className="truncate text-[12px] text-muted">{s.rule}</span>
            </span>
            <span className="flex flex-wrap items-center gap-1">
              {s.list.map((x) => (
                <span
                  key={x.id}
                  role="img"
                  aria-label={`${formatDay(x.day, intl)}: ${t(`session.state.${x.state}`)}`}
                  title={`${formatDay(x.day, intl)} · ${t(`session.state.${x.state}`)}`}
                  className="size-3 rounded-full border-2"
                  style={
                    x.state === "done"
                      ? { background: ink, borderColor: ink }
                      : x.state === "stopped"
                        ? { borderColor: ink }
                        : { borderColor: x.state === "missed" ? "var(--color-warn)" : "var(--color-line-strong)" }
                  }
                />
              ))}
            </span>
            <span className="flex items-baseline gap-3 text-right whitespace-nowrap text-muted tabular-nums">
              <span>{t("review.seriesDone", { done, count: s.list.length })}</span>
              <span className="w-14">{secs >= 60 ? formatDuration(t, secs) : ""}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

const STATE_TONE: Record<string, string> = {
  done: "bg-ok-bg text-ok",
  stopped: "bg-soft text-muted",
  skipped: "bg-soft text-muted",
  missed: "bg-warn-bg text-warn",
  running: "bg-ok-bg text-ok",
  paused: "bg-warn-bg text-warn",
};

/**
 * The review: how the time set aside was really spent, over a week or a month.
 * Time worked and planned, sessions done, missed or skipped, the time per project
 * (the space of the session's first note) and per day, how each series held,
 * then the history.
 */
export function ReviewView() {
  const { t, intl, locale } = useI18n();
  const [period, setPeriod] = useState<Period>("week");
  const [offset, setOffset] = useState(0);
  const today = todayIso();
  const days = rangeOf(period, offset);
  const last = days[days.length - 1];
  const { data: list = [] } = useData(() => sessions.list(days[0], last), [days[0], last]);
  const { data: spaces = [] } = useData(notes.spaces, []);

  // What has happened: nothing still to come counts yet.
  const past = list.filter((s) => s.day <= today && s.state !== "planned");
  const worked = past.reduce((sum, s) => sum + workedSecs(s), 0);
  const planned = past.filter((s) => s.state !== "skipped").reduce((sum, s) => sum + plannedMin(s) * 60, 0);
  const counted = past.filter((s) => s.state !== "skipped");
  const done = past.filter((s) => s.state === "done").length;
  const skipped = past.filter((s) => s.state === "skipped" || s.state === "missed").length;

  const projects = new Map<string, Project>();
  for (const s of past) {
    const secs = workedSecs(s);
    if (!secs) continue;
    const space = spaces.find((x) => x.id === s.space_id);
    const key = space ? String(space.id) : "none";
    const p = projects.get(key) ?? {
      key,
      name: space?.name ?? t("review.noProject"),
      color: (space?.color ?? "gray") as Color | "gray",
      secs: 0,
    };
    p.secs += secs;
    projects.set(key, p);
  }
  const byProject = [...projects.values()].sort((a, b) => b.secs - a.secs);
  const byDay = days.map((d) => past.filter((s) => s.day === d).reduce((sum, s) => sum + workedSecs(s), 0));
  const series = new Map<number, Series>();
  for (const s of past) {
    if (s.series_id === null || !s.repeat) continue;
    const space = spaces.find((x) => x.id === s.space_id);
    const row = series.get(s.series_id) ?? {
      id: s.series_id,
      title: s.title,
      color: (s.color ?? space?.color ?? "gray") as Color | "gray",
      rule: repeatLabel(t, intl, s.repeat),
      list: [],
    };
    row.list.push(s);
    // Named as its latest session is.
    row.title = s.title;
    series.set(s.series_id, row);
  }
  const bySeries = [...series.values()].sort((a, b) => b.list.length - a.list.length || a.title.localeCompare(b.title));
  const history = [...past].sort((a, b) => b.day.localeCompare(a.day) || (b.start ?? "").localeCompare(a.start ?? ""));

  const title =
    period === "week"
      ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).formatRange(fromIsoDay(days[0]), fromIsoDay(days[6]))
      : new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(fromIsoDay(days[0]));

  return (
    <div className="mx-auto flex w-full max-w-[920px] flex-col gap-8 px-10 py-10">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <PageHeader title={t("nav.review")}>{t("review.intro")}</PageHeader>
        <div className="flex items-center gap-2">
          <div role="radiogroup" aria-label={t("review.period")} className="flex gap-0.5 rounded-lg bg-soft p-0.5">
            {(["week", "month"] as const).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={period === p}
                data-review-period={p}
                onClick={() => {
                  setPeriod(p);
                  setOffset(0);
                }}
                className={`rounded-md px-2.5 py-1 text-[13px] transition-colors ${
                  period === p ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
                }`}
              >
                {t(p === "week" ? "calendar.viewWeek" : "calendar.viewMonth")}
              </button>
            ))}
          </div>
          <IconButton label={t("calendar.prev")} onClick={() => setOffset((o) => o - 1)}>
            <ChevronLeft />
          </IconButton>
          <IconButton label={t("calendar.next")} disabled={offset >= 0} onClick={() => setOffset((o) => o + 1)}>
            <ChevronRight />
          </IconButton>
        </div>
      </div>

      <h2 className="-mb-4 font-head text-[18px] font-semibold first-letter:uppercase">{title}</h2>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Tile label={t("review.worked")} value={formatDuration(t, worked)} />
        <Tile
          label={t("review.planned")}
          value={formatDuration(t, planned)}
          sub={planned > 0 ? t("review.ofPlanned", { n: Math.round((worked / planned) * 100) }) : undefined}
        />
        <Tile label={t("review.done")} value={`${done}/${counted.length}`} />
        <Tile label={t("review.skipped")} value={skipped} />
      </div>

      <section className="flex flex-col gap-3">
        <h3 className="text-[13px] font-medium text-muted">{t("review.byProject")}</h3>
        {byProject.length ? <ByProject projects={byProject} total={worked} /> : <p className="text-[13px] text-faint">{t("review.empty")}</p>}
      </section>

      <section className="flex flex-col gap-3">
        <h3 className="text-[13px] font-medium text-muted">{t("review.byDay")}</h3>
        <ByDay days={days} secs={byDay} today={today} />
      </section>

      {bySeries.length > 0 && (
        <section className="flex flex-col gap-1">
          <h3 className="text-[13px] font-medium text-muted">{t("review.series")}</h3>
          <BySeries series={bySeries} />
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h3 className="text-[13px] font-medium text-muted">{t("review.history")}</h3>
        {history.length === 0 && <p className="text-[13px] text-faint">{t("review.empty")}</p>}
        <ul className="flex flex-col">
          {history.map((s) => {
            const space = spaces.find((x) => x.id === s.space_id);
            const color = (s.color ?? space?.color ?? "gray") as Color | "gray";
            const secs = workedSecs(s);
            return (
              <li key={s.id} data-review-session={s.id} className="flex items-center gap-3 border-b border-line py-2 text-[13px] last:border-0">
                <span className="w-[104px] shrink-0 whitespace-nowrap text-muted tabular-nums">
                  {formatDay(s.day, intl)}
                  {s.start && <span className="ml-1.5 text-faint">{s.start}</span>}
                </span>
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: TINT[color].ink }} />
                <span className="min-w-0 flex-1 truncate font-medium">{s.title}</span>
                {s.pages.length > 0 && (
                  <span className="hidden max-w-[180px] items-center gap-1 truncate text-[12px] text-muted md:flex">
                    <FileText aria-hidden className="size-3 shrink-0" />
                    <span className="truncate">{s.pages.map((p) => p.title || t("common.untitled")).join(", ")}</span>
                  </span>
                )}
                <span className="w-16 shrink-0 text-right text-muted tabular-nums">{secs >= 60 ? formatDuration(t, secs) : ""}</span>
                <span className={`w-20 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-medium ${STATE_TONE[s.state] ?? "bg-soft text-muted"}`}>
                  {t(`session.state.${s.state}`)}
                </span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
