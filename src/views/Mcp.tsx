import { useMemo, useState } from "react";
import type { ReactNode } from "react";
import { ArrowRight, BellPlus, CalendarPlus, ChevronDown, ChevronRight, FolderTree, Lightbulb, RotateCw, Search, Sparkles } from "lucide-react";
import { Button, Segmented } from "../components/ui";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { fromIsoDay, todayIso, toIsoDay } from "../lib/dates";
import { mcp, type McpMade, type McpStatus } from "../lib/mcp";
import { notes } from "../lib/notes";
import { useRoute, type Route } from "../lib/route";

type Kind = McpMade["kind"];
type Filter = "all" | Kind;

/** What an assistant can do with vity's tools, in the user's words. */
const ABILITIES = [
  { id: "capture", icon: <Lightbulb /> },
  { id: "find", icon: <Search /> },
  { id: "organize", icon: <FolderTree /> },
  { id: "plan", icon: <CalendarPlus /> },
  { id: "remind", icon: <BellPlus /> },
] as const;

const KINDS: Kind[] = ["note", "session", "reminder"];
/** A busy day shows this many at first, the rest one click away. */
const FOLD = 5;

/** Each kind as a state chip, the only place colour shows on the page. */
const BADGE: Record<Kind, string> = {
  note: "bg-info-bg text-info",
  session: "bg-ok-bg text-ok",
  reminder: "bg-warn-bg text-warn",
};

/**
 * The assistant's side of vity, laid out like a changelog: whether one is set up,
 * what it can do, and what it made, day by day. Connecting lives in Settings.
 */
export function Mcp() {
  const { t } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const { data: status, error } = useData(mcp.status, []);
  const setUp = !!status?.client;

  return (
    <div className="@container mx-auto flex w-full max-w-[760px] flex-col gap-12 px-10 py-10">
      <header className="flex flex-col gap-5 border-b border-line pb-8">
        <div className="flex flex-col items-start gap-4 @[600px]:flex-row @[600px]:justify-between @[600px]:gap-8">
          <div className="flex min-w-0 flex-col gap-2">
            <h1 className="font-head text-[28px] leading-tight font-semibold tracking-[-0.02em]">{t("nav.mcp")}</h1>
            <p className="text-[15px] leading-relaxed text-muted">{t("mcp.intro")}</p>
          </div>
          <Button data-mcp-connect variant={setUp ? "secondary" : "primary"} className="shrink-0" onClick={() => go({ view: "settings", tab: "ai" })}>
            {setUp ? t("mcp.connectionSettings") : t("mcp.connect")}
            {!setUp && <ArrowRight aria-hidden className="size-[14px]" />}
          </Button>
        </div>
        <ClientStatus status={status} />
      </header>

      <PageSection id="mcp-can" title={t("mcp.sectionCan")}>
        <ul className="grid grid-cols-1 gap-x-10 gap-y-6 @[560px]:grid-cols-2">
          {ABILITIES.map(({ id, icon }) => (
            <li key={id} className="flex items-start gap-3.5">
              <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-soft text-ink [&>svg]:size-[17px]">
                {icon}
              </span>
              <div className="flex min-w-0 flex-col gap-0.5 pt-0.5">
                <span className="font-medium">{t(`mcp.can.${id}.title`)}</span>
                <span className="text-[13px] leading-relaxed text-muted">{t(`mcp.can.${id}.desc`)}</span>
              </div>
            </li>
          ))}
        </ul>
      </PageSection>

      <Activity status={status} error={error} onRetry={bump} />
    </div>
  );
}

/** A titled part of the page, with an optional control on the right of its title. */
function PageSection({ id, title, action, children }: { id: string; title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-6">
      <div className="flex min-h-8 items-center justify-between gap-4">
        <h2 id={id} className="font-head text-[17px] font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Whether an assistant was set up, and which one connected last. */
function ClientStatus({ status }: { status: McpStatus | undefined }) {
  const { t, ago } = useI18n();
  if (!status) return <span aria-hidden className="h-[22px] w-56 animate-pulse rounded-full bg-soft" />;
  const client = status.client;
  return (
    <p data-mcp-client className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13.5px]">
      <span
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[12.5px] font-medium ${client ? "bg-ok-bg text-ok" : "bg-soft text-muted"}`}
      >
        <span aria-hidden className={`size-1.5 rounded-full ${client ? "bg-ok" : "bg-faint"}`} />
        {client ? t("mcp.setUp") : t("mcp.notSetUp")}
      </span>
      <span className="text-muted">{client ? t("mcp.lastClient", { name: client.name, when: ago(client.at) }) : t("mcp.notSetUpHint")}</span>
    </p>
  );
}

/** What the assistant made, newest first, grouped by the day it made it. */
function Activity({ status, error, onRetry }: { status: McpStatus | undefined; error: string | null; onRetry: () => void }) {
  const { t, intl } = useI18n();
  const { go } = useRoute();
  const [filter, setFilter] = useState<Filter>("all");
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const { data: spaces = [] } = useData(notes.spaces, []);
  const made = status?.activity;

  // Filters show once there is more than one kind to tell apart.
  const kinds = KINDS.filter((k) => made?.some((m) => m.kind === k));
  const active: Filter = filter !== "all" && kinds.includes(filter) ? filter : "all";
  const days = useMemo(() => {
    const groups = new Map<string, McpMade[]>();
    for (const m of made ?? []) {
      if (active !== "all" && m.kind !== active) continue;
      const day = toIsoDay(new Date(m.created_at));
      groups.set(day, [...(groups.get(day) ?? []), m]);
    }
    return [...groups];
  }, [made, active]);

  const relative = new Intl.RelativeTimeFormat(intl, { numeric: "auto" });
  const long = new Intl.DateTimeFormat(intl, { day: "numeric", month: "long", year: "numeric" });
  const dayLabel = (day: string) => {
    const diff = Math.round((fromIsoDay(day).getTime() - fromIsoDay(todayIso()).getTime()) / 86_400_000);
    return diff === 0 || diff === -1 ? relative.format(diff, "day") : long.format(fromIsoDay(day));
  };

  const filters = kinds.length > 1 && (
    <Segmented
      label={t("mcp.filter")}
      value={active}
      onChange={setFilter}
      options={[{ value: "all" as Filter, label: t("mcp.filterAll") }, ...kinds.map((k) => ({ value: k as Filter, label: t(`mcp.filter.${k}`) }))]}
    />
  );

  let body: ReactNode;
  if (error && !made) {
    body = (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line px-5 py-4">
        <span className="text-[13.5px] text-muted">{t("mcp.loadError")}</span>
        <Button onClick={onRetry}>
          <RotateCw aria-hidden className="size-[14px]" />
          {t("mcp.retry")}
        </Button>
      </div>
    );
  } else if (!made) {
    body = (
      <div aria-hidden className="grid animate-pulse gap-x-6 gap-y-3 @[560px]:grid-cols-[128px_minmax(0,1fr)]">
        <span className="h-3.5 w-24 rounded bg-soft-2" />
        <span className="flex flex-col gap-2.5">
          <span className="h-4 w-16 rounded-full bg-soft-2" />
          <span className="h-4 w-1/2 rounded bg-soft-2" />
          <span className="h-3 w-3/4 rounded bg-soft" />
        </span>
      </div>
    );
  } else if (made.length === 0) {
    body = (
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-line px-6 py-14 text-center">
        <span aria-hidden className="grid size-10 place-items-center rounded-xl bg-soft text-muted [&>svg]:size-[18px]">
          <Sparkles />
        </span>
        <div className="flex max-w-[380px] flex-col gap-1">
          <span className="font-medium">{t("mcp.emptyTitle")}</span>
          <span className="text-[13px] leading-relaxed text-muted">{t("mcp.emptyText")}</span>
        </div>
      </div>
    );
  } else {
    body = (
      <ol key={active} className="animate-fade flex flex-col">
        {days.map(([day, items]) => {
          const open = unfolded.has(day) || items.length <= FOLD + 1;
          return (
            <li
              key={day}
              className="grid gap-x-6 gap-y-1 border-t border-line py-6 first:border-t-0 first:pt-0 last:pb-0 @[560px]:grid-cols-[128px_minmax(0,1fr)]"
            >
              <h3 className="self-start pt-2.5 text-[13.5px] text-muted first-letter:uppercase @[560px]:sticky @[560px]:top-6">
                <time dateTime={day}>{dayLabel(day)}</time>
              </h3>
              <div className="flex flex-col items-start">
                <ul className="-mx-3 flex w-[calc(100%+1.5rem)] flex-col">
                  {(open ? items : items.slice(0, FOLD)).map((m) => (
                    <li key={`${m.kind}${m.id}`} className="animate-fade">
                      <MadeRow made={m} spaceName={(id) => spaces.find((s) => s.id === id)?.name} onOpen={go} />
                    </li>
                  ))}
                </ul>
                {!open && (
                  <Button variant="ghost" className="mt-1 -ml-3" onClick={() => setUnfolded((s) => new Set(s).add(day))}>
                    {t("mcp.showMore", { n: items.length - FOLD })}
                    <ChevronDown aria-hidden className="size-[14px]" />
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    );
  }

  return (
    <PageSection id="mcp-activity" title={t("mcp.sectionActivity")} action={filters}>
      {body}
    </PageSection>
  );
}

/** One thing the assistant made: what, where or when, and it opens where it lives. */
function MadeRow({ made, spaceName, onOpen }: { made: McpMade; spaceName: (id: number) => string | undefined; onOpen: (r: Route) => void }) {
  const { t, intl } = useI18n();
  const short = (day: string) => new Intl.DateTimeFormat(intl, { weekday: "short", day: "numeric", month: "short" }).format(fromIsoDay(day));
  const at = new Date(made.created_at);

  let detail = "";
  let to: Route;
  if (made.kind === "note") {
    const name = made.space_id === null ? undefined : spaceName(made.space_id);
    detail = name ? t("mcp.madeIn", { place: name }) : t("mcp.madeInbox");
    to = { view: "page", id: made.id, place: made.space_id ?? "inbox" };
  } else if (made.kind === "session") {
    if (made.day) {
      detail =
        made.start && made.end
          ? t("mcp.madeSessionAt", { day: short(made.day), from: made.start, to: made.end })
          : t("mcp.madeSessionDay", { day: short(made.day) });
    }
    to = made.day === todayIso() ? { view: "today" } : { view: "calendar" };
  } else {
    if (made.day && made.start) detail = t("mcp.madeReminder", { day: short(made.day), time: made.start });
    to = { view: "alerts" };
  }

  return (
    <button
      type="button"
      data-mcp-made={`${made.kind}:${made.id}`}
      onClick={() => onOpen(to)}
      className="group flex w-full items-center gap-4 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-soft"
    >
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`font-head text-[16px] leading-snug font-semibold tracking-[-0.01em] break-words ${made.title ? "" : "text-faint"}`}>
          {made.title || t("common.untitled")}
        </span>
        <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted">
          <span className={`rounded-full px-2 py-px text-[12px] font-medium ${BADGE[made.kind]}`}>{t(`mcp.kind.${made.kind}`)}</span>
          {detail && <span>{detail}</span>}
          <span aria-hidden className="text-faint">·</span>
          <time dateTime={made.created_at} className="text-faint tabular-nums">
            {at.toLocaleTimeString(intl, { hour: "2-digit", minute: "2-digit" })}
          </time>
        </span>
      </span>
      <ChevronRight
        aria-hidden
        className="size-4 shrink-0 -translate-x-1 text-faint opacity-0 transition-[opacity,transform] duration-150 group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100"
      />
    </button>
  );
}
