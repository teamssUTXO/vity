import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { ArrowRight, BellPlus, CalendarPlus, Check, ChevronDown, FolderTree, Lightbulb, RotateCw, Search, Sparkles, User } from "lucide-react";
import { Logo } from "../components/TitleBar";
import { Button, Segmented } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { useBump, useData } from "../lib/data";
import { fromIsoDay, todayIso, toIsoDay } from "../lib/dates";
import { mcp, type McpMade, type McpStatus } from "../lib/mcp";
import { notes } from "../lib/notes";
import { TINT } from "../lib/sessions";
import { useRoute, type Route } from "../lib/route";

type Kind = McpMade["kind"];
type Filter = "all" | Kind;

/**
 * One thing to ask, played back: the request, the vity tools the assistant calls on it
 * (with what it called them on), its answer, and what it made.
 */
type Use = {
  id: "capture" | "plan" | "find" | "remind" | "organize";
  icon: ReactNode;
  tools: { name: string; arg?: MessageKey }[];
  made: { kind: Kind; title: MessageKey; detail: MessageKey }[];
};

const USES: Use[] = [
  {
    id: "capture",
    icon: <Lightbulb />,
    tools: [{ name: "search_notes", arg: "mcp.use.capture.arg1" }, { name: "list_spaces" }, { name: "create_note", arg: "mcp.use.capture.arg3" }],
    made: [{ kind: "note", title: "mcp.use.capture.made1", detail: "mcp.use.capture.made1Detail" }],
  },
  {
    id: "plan",
    icon: <CalendarPlus />,
    tools: [{ name: "get_today" }, { name: "list_sessions", arg: "mcp.use.plan.arg2" }, { name: "plan_session", arg: "mcp.use.plan.arg3" }],
    made: [{ kind: "session", title: "mcp.use.plan.made1", detail: "mcp.use.plan.made1Detail" }],
  },
  {
    id: "find",
    icon: <Search />,
    tools: [{ name: "search_notes", arg: "mcp.use.find.arg1" }, { name: "read_note", arg: "mcp.use.find.arg2" }],
    made: [],
  },
  {
    id: "remind",
    icon: <BellPlus />,
    tools: [{ name: "get_today" }, { name: "create_reminder", arg: "mcp.use.remind.arg2" }, { name: "create_reminder", arg: "mcp.use.remind.arg3" }],
    made: [
      { kind: "reminder", title: "mcp.use.remind.made1", detail: "mcp.use.remind.made1Detail" },
      { kind: "reminder", title: "mcp.use.remind.made2", detail: "mcp.use.remind.made2Detail" },
    ],
  },
  {
    id: "organize",
    icon: <FolderTree />,
    tools: [{ name: "search_notes", arg: "mcp.use.organize.arg1" }, { name: "create_space", arg: "mcp.use.organize.arg2" }, { name: "update_note", arg: "mcp.use.organize.arg3" }],
    made: [
      { kind: "note", title: "mcp.use.organize.made1", detail: "mcp.use.organize.madeDetail" },
      { kind: "note", title: "mcp.use.organize.made2", detail: "mcp.use.organize.madeDetail" },
    ],
  },
];

/** A kind's colour as a mark: a dot, a beam. */
const MARK: Record<Kind, string> = { note: "var(--color-info)", session: "var(--color-ok)", reminder: TINT.amber.ink };

/** Where the assistant writes, at the end of the diagram's beams. */
const FLOW_OUT: { id: "notes" | "spaces" | "sessions" | "reminders"; color: string }[] = [
  { id: "notes", color: MARK.note },
  { id: "spaces", color: "var(--color-ink)" },
  { id: "sessions", color: MARK.session },
  { id: "reminders", color: MARK.reminder },
];

/** More requests to try, by the kind of thing they touch. */
const TRY: { kind: Kind; title: MessageKey; items: MessageKey[] }[] = [
  { kind: "note", title: "mcp.try.notes", items: ["mcp.try.notes1", "mcp.try.notes2", "mcp.try.notes3"] },
  { kind: "session", title: "mcp.try.days", items: ["mcp.try.days1", "mcp.try.days2", "mcp.try.days3"] },
  { kind: "reminder", title: "mcp.try.reminders", items: ["mcp.try.reminders1", "mcp.try.reminders2", "mcp.try.reminders3"] },
];

const KINDS: Kind[] = ["note", "session", "reminder"];
/** A busy day shows this many at first, the rest one click away. */
const FOLD = 5;

/** Each kind as a state chip, the only place colour shows on the page. */
const BADGE: Record<Kind, string> = {
  note: "bg-info-bg text-info",
  session: "bg-ok-bg text-ok",
  reminder: "bg-warn-bg text-warn",
};

/** A day's date, then its entries; on a narrow page the date sits above them. */
const DAY = "@[560px]:grid-cols-[112px_minmax(0,1fr)]";
/** An entry's columns: title, where or when, kind, time made. */
const LEDGER = "@[560px]:grid-cols-[minmax(0,1fr)_144px_72px_64px]";

/**
 * The assistant's side of vity, laid out like a changelog: which one connected, what it
 * can do, and what it made, day by day. Connecting lives in Settings.
 */
export function Mcp() {
  const { t } = useI18n();
  const bump = useBump();
  const { data: status, error } = useData(mcp.status, []);

  return (
    <div className="@container mx-auto flex w-full max-w-[760px] flex-col gap-12 px-10 py-10">
      <header className="flex flex-col gap-6 border-b border-line pb-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-head text-[28px] leading-tight font-semibold tracking-[-0.02em]">{t("nav.mcp")}</h1>
          <p className="text-[15px] leading-relaxed text-muted">{t("mcp.intro")}</p>
        </div>
        <ClientStatus status={status} />
      </header>

      <PageSection
        id="mcp-can"
        title={t("mcp.sectionCan")}
        action={<span className="text-[13px] text-muted">{t("mcp.canAside")}</span>}
      >
        <div className="flex flex-col gap-5">
          <Flow assistant={status?.client?.name ?? t("mcp.flow.assistant")} />
          <Uses chat={status?.client ? t("mcp.chat", { name: status.client.name }) : t("mcp.chatAny")} />
          <Try />
        </div>
      </PageSection>

      <Activity status={status} error={error} onRetry={bump} />
    </div>
  );
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * How it works, drawn: you, your assistant, vity, then what vity writes, joined by
 * lines a light runs along. The lines are measured from the boxes, so they follow
 * the page's width.
 */
function Flow({ assistant }: { assistant: string }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const you = useRef<HTMLSpanElement>(null);
  const ai = useRef<HTMLSpanElement>(null);
  const hub = useRef<HTMLSpanElement>(null);
  const outs = useRef<(HTMLSpanElement | null)[]>([]);
  const [paths, setPaths] = useState<{ d: string; color: string }[]>([]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const o = el.getBoundingClientRect();
      const at = (n: Element | null) => {
        const r = n!.getBoundingClientRect();
        return { left: r.left - o.left, right: r.right - o.left, y: r.top - o.top + r.height / 2 };
      };
      const [a, b, h] = [at(you.current), at(ai.current), at(hub.current)];
      setPaths([
        { d: `M${a.right},${a.y} L${b.left},${b.y}`, color: "var(--color-ink)" },
        { d: `M${b.right},${b.y} L${h.left},${h.y}`, color: "var(--color-ink)" },
        ...FLOW_OUT.map(({ color }, i) => {
          const end = at(outs.current[i]);
          const mid = (h.right + end.left) / 2;
          return { d: `M${h.right},${h.y} C${mid},${h.y} ${mid},${end.y} ${end.left},${end.y}`, color };
        }),
      ]);
    };
    measure();
    // A box changing size (the page, or a label's font coming in) moves the ends.
    const watch = new ResizeObserver(measure);
    for (const n of [el, you.current, ai.current, hub.current, ...outs.current]) if (n) watch.observe(n);
    return () => watch.disconnect();
  }, [assistant]);

  const node = "flex h-9 items-center gap-2 rounded-xl border border-line bg-white px-3 text-[13px] whitespace-nowrap shadow-[0_2px_12px_-8px_rgba(0,0,0,0.25)]";
  return (
    <div
      ref={box}
      role="img"
      aria-label={t("mcp.flow")}
      className="vity-rise relative grid h-[280px] grid-cols-[auto_minmax(20px,1fr)_auto_minmax(20px,1fr)_auto_minmax(32px,1.4fr)_auto] items-center overflow-hidden rounded-[20px] border border-line bg-[radial-gradient(circle_at_50%_50%,#fff_0,var(--color-side)_100%)] px-7"
    >
      <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
        {paths.map((p, i) => (
          <g key={i}>
            <path d={p.d} fill="none" stroke="var(--color-line)" strokeWidth={1.5} />
            <path
              d={p.d}
              pathLength={100}
              fill="none"
              stroke={p.color}
              strokeWidth={2}
              strokeLinecap="round"
              className="mcp-beam"
              style={{ animationDelay: `${i * 0.35}s` }}
            />
          </g>
        ))}
      </svg>
      <span ref={you} className={node}>
        <User aria-hidden className="size-[15px]" />
        {t("mcp.flow.you")}
      </span>
      <span />
      <span ref={ai} className={`${node} max-w-[160px]`}>
        <Sparkles aria-hidden className="size-[15px] shrink-0" />
        <span className="truncate">{assistant}</span>
      </span>
      <span />
      <span ref={hub} className="grid place-items-center rounded-[14px] shadow-[0_6px_24px_-10px_rgba(0,0,0,0.5)]">
        <Logo size={52} />
      </span>
      <span />
      <span className="flex flex-col gap-2.5">
        {FLOW_OUT.map(({ id, color }, i) => (
          <span
            key={id}
            ref={(n) => void (outs.current[i] = n)}
            className="grid grid-cols-[auto_1fr] items-center gap-x-2 rounded-xl border border-line bg-white px-3 py-1.5 text-[13px] whitespace-nowrap shadow-[0_2px_12px_-8px_rgba(0,0,0,0.25)]"
          >
            <span aria-hidden className="size-2 rounded-full" style={{ background: color }} />
            <span className="font-medium">{t(`mcp.flow.${id}`)}</span>
            <span className="col-start-2 text-[12px] text-muted">{t(`mcp.flow.${id}Do`)}</span>
          </span>
        ))}
      </span>
    </div>
  );
}

/** How long one example stays before the next takes its place. */
const USE_MS = 10_000;

/**
 * The examples as tabs, each played back in a chat window: the request types itself,
 * the tools it calls tick off, then the answer and what landed in vity. They follow
 * one another until one is picked; hovering holds the current one.
 */
function Uses({ chat }: { chat: string }) {
  const { t } = useI18n();
  const [at, setAt] = useState(0);
  const [auto, setAuto] = useState(true);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const use = USES[at];
  const ask = t(`mcp.use.${use.id}.ask`);
  const shown = useReplay(use, ask);

  const pick = (i: number) => {
    setAt(i);
    setAuto(false);
  };
  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (at + step + USES.length) % USES.length;
    pick(next);
    tabs.current[next]?.focus();
  };

  return (
    <div className="mcp-uses grid gap-4 @[640px]:grid-cols-[236px_minmax(0,1fr)]">
      <div role="tablist" aria-label={t("mcp.uses")} aria-orientation="vertical" onKeyDown={onKey} className="flex flex-col gap-1">
        {USES.map((u, i) => {
          const on = i === at;
          return (
            <button
              key={u.id}
              ref={(n) => void (tabs.current[i] = n)}
              type="button"
              role="tab"
              id={`mcp-use-${u.id}`}
              aria-selected={on}
              aria-controls="mcp-use-panel"
              tabIndex={on ? 0 : -1}
              data-mcp-use={u.id}
              onClick={() => pick(i)}
              className={`relative flex items-start gap-3 overflow-hidden rounded-xl border px-3 py-2.5 text-left transition-colors ${
                on ? "border-line bg-white shadow-[0_4px_16px_-10px_rgba(0,0,0,0.2)]" : "border-transparent hover:bg-soft"
              }`}
            >
              <span
                aria-hidden
                className={`grid size-7 shrink-0 place-items-center rounded-lg transition-colors [&>svg]:size-[14px] ${on ? "bg-ink text-white" : "bg-soft text-ink"}`}
              >
                {u.icon}
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{t(`mcp.use.${u.id}.title`)}</span>
                <span className="text-[12.5px] leading-snug text-muted">{t(`mcp.use.${u.id}.desc`)}</span>
              </span>
              {on && auto && (
                <span aria-hidden className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-soft-2">
                  <span
                    key={at}
                    className="mcp-progress block h-full rounded-full bg-ink"
                    style={{ animationDuration: `${USE_MS}ms` }}
                    onAnimationEnd={() => setAt((i) => (i + 1) % USES.length)}
                  />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div
        id="mcp-use-panel"
        role="tabpanel"
        aria-labelledby={`mcp-use-${use.id}`}
        className="flex min-h-[472px] min-w-0 flex-col overflow-hidden rounded-[18px] border border-line bg-white"
      >
        <div className="flex items-center gap-2 border-b border-line bg-side px-4 py-2.5 text-[12.5px] text-muted">
          <span aria-hidden className="flex gap-1.5">
            {[0, 1, 2].map((i) => (
              <span key={i} className="size-2.5 rounded-full bg-line-strong" />
            ))}
          </span>
          <span className="ml-2 truncate">{chat}</span>
        </div>
        <p className="sr-only">
          {ask} {t(`mcp.use.${use.id}.reply`)}
        </p>
        <div aria-hidden className="flex flex-1 flex-col gap-3.5 p-5">
          <p className="max-w-[85%] self-end rounded-[16px_16px_4px_16px] bg-ink px-3.5 py-2.5 text-[14px] leading-relaxed text-white">
            {ask.slice(0, shown.chars)}
            {shown.chars < ask.length && <span className="mcp-caret" />}
          </p>
          {shown.tools > 0 && (
            <ul className="flex flex-col gap-1 font-mono text-[12.5px] text-muted">
              {use.tools.slice(0, shown.tools).map((tool, i) => (
                <li key={i} className="animate-fade flex items-center gap-2">
                  <Check className="size-[13px] shrink-0 text-ok" strokeWidth={2.5} />
                  <span className="text-ink">{tool.name}</span>
                  {tool.arg && <span className="truncate">{t(tool.arg)}</span>}
                </li>
              ))}
            </ul>
          )}
          {shown.reply && (
            <>
              <p className="vity-rise text-[14px] leading-relaxed">{t(`mcp.use.${use.id}.reply`)}</p>
              {use.made.map((m, i) => (
                <div
                  key={i}
                  className="vity-rise flex items-center gap-3 rounded-xl border border-line px-3.5 py-3"
                  style={{ animationDelay: `${(i + 1) * 120}ms` }}
                >
                  <span className={`shrink-0 rounded-full px-2 py-px text-[12px] font-medium ${BADGE[m.kind]}`}>{t(`mcp.kind.${m.kind}`)}</span>
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate font-head text-[15px] font-semibold tracking-[-0.01em]">{t(m.title)}</span>
                    <span className="truncate text-[12.5px] text-muted">{t(m.detail)}</span>
                  </span>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** How far an example's playback has got: letters typed, tools ticked, answer shown. */
function useReplay(use: Use, ask: string) {
  const [shown, setShown] = useState({ chars: 0, tools: 0, reply: false });
  useEffect(() => {
    if (reducedMotion()) {
      setShown({ chars: ask.length, tools: use.tools.length, reply: true });
      return;
    }
    setShown({ chars: 0, tools: 0, reply: false });
    const timers: number[] = [];
    const at = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    for (let c = 1; c <= ask.length; c++) at(200 + c * 22, () => setShown((s) => ({ ...s, chars: c })));
    const toolsAt = 500 + ask.length * 22;
    use.tools.forEach((_, i) => at(toolsAt + i * 380, () => setShown((s) => ({ ...s, tools: i + 1 }))));
    at(toolsAt + use.tools.length * 380 + 120, () => setShown((s) => ({ ...s, reply: true })));
    return () => timers.forEach(clearTimeout);
  }, [use, ask]);
  return shown;
}

/** More requests to try, by what they touch, to read at leisure. */
function Try() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-3 pt-3">
      <h3 className="text-[13px] text-muted">{t("mcp.try")}</h3>
      <div className="grid gap-x-7 gap-y-5 @[560px]:grid-cols-3">
        {TRY.map((g) => (
          <div key={g.kind} className="flex flex-col gap-1">
            <h4 className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
              <span aria-hidden className="size-2 rounded-full" style={{ background: MARK[g.kind] }} />
              {t(g.title)}
            </h4>
            <ul className="flex flex-col">
              {g.items.map((k) => (
                <li key={k} className="py-1 text-[13.5px] leading-snug">
                  {t(k)}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Which assistant connected last, and the way to Settings to connect one. */
function ClientStatus({ status }: { status: McpStatus | undefined }) {
  const { t, ago } = useI18n();
  const { go } = useRoute();
  const client = status?.client;
  return (
    <div data-mcp-client className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-line py-2.5 pr-2.5 pl-4">
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${client ? "bg-ok" : "bg-line-strong"}`} />
      <span className="min-w-0 flex-1 truncate text-[14px]">
        {status && (client ? t("mcp.connected", { name: client.name, when: ago(client.at) }) : t("mcp.notConnected"))}
      </span>
      <Button data-mcp-connect variant={client ? "secondary" : "primary"} onClick={() => go({ view: "settings", tab: "ai" })}>
        {client ? t("mcp.connectionSettings") : t("mcp.connect")}
        {!client && <ArrowRight aria-hidden className="size-[14px]" />}
      </Button>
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
      <div aria-hidden className={`grid animate-pulse gap-x-6 gap-y-3 ${DAY}`}>
        <span className="mt-3 h-3.5 w-20 rounded bg-soft-2" />
        <span className="flex flex-col divide-y divide-line">
          {[0, 1].map((i) => (
            <span key={i} className={`grid items-center gap-x-3 gap-y-2 py-3.5 ${LEDGER}`}>
              <span className="h-4 w-2/3 rounded bg-soft-2" />
              <span className="h-3 w-24 rounded bg-soft" />
              <span className="h-3 w-12 rounded bg-soft" />
              <span className="h-3 w-9 rounded bg-soft" />
            </span>
          ))}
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
          // A long day shows its first few; its button unfolds the rest and folds them again.
          const long = items.length > FOLD + 1;
          const open = !long || unfolded.has(day);
          return (
            <li
              key={day}
              className={`grid gap-x-6 gap-y-1 border-t border-line py-6 first:border-t-0 first:pt-0 last:pb-0 ${DAY}`}
            >
              <h3 className="self-start text-[13.5px] text-muted first-letter:uppercase @[560px]:sticky @[560px]:top-6 @[560px]:pt-3.5">
                <time dateTime={day}>{dayLabel(day)}</time>
              </h3>
              <div className="flex flex-col items-start">
                <ul className="-mx-3 flex w-[calc(100%+1.5rem)] flex-col divide-y divide-line">
                  {(open ? items : items.slice(0, FOLD)).map((m) => (
                    <li key={`${m.kind}${m.id}`} className="animate-fade">
                      <MadeRow made={m} spaceName={(id) => spaces.find((s) => s.id === id)?.name} onOpen={go} />
                    </li>
                  ))}
                </ul>
                {long && (
                  <Button
                    variant="ghost"
                    className="mt-1 -ml-3"
                    aria-expanded={open}
                    data-mcp-fold={day}
                    onClick={() =>
                      setUnfolded((s) => {
                        const next = new Set(s);
                        if (next.has(day)) next.delete(day);
                        else next.add(day);
                        return next;
                      })
                    }
                  >
                    {open ? t("mcp.showLess") : t("mcp.showMore", { n: items.length - FOLD })}
                    <ChevronDown aria-hidden className={`size-[14px] transition-transform ${open ? "rotate-180" : ""}`} />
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

/**
 * One thing the assistant made, as a ledger line: the title takes the room, then where
 * or when it lives, its kind and the time it was made, in columns that line up from one
 * day to the next. A narrow page stacks the columns under the title. It opens where it lives.
 */
function MadeRow({ made, spaceName, onOpen }: { made: McpMade; spaceName: (id: number) => string | undefined; onOpen: (r: Route) => void }) {
  const { t, intl } = useI18n();
  const short = (day: string) => new Intl.DateTimeFormat(intl, { weekday: "short", day: "numeric", month: "short" }).format(fromIsoDay(day));

  let detail = "";
  let to: Route;
  if (made.kind === "note") {
    detail = (made.space_id !== null && spaceName(made.space_id)) || t("nav.inbox");
    to = { view: "page", id: made.id, place: made.space_id ?? "inbox" };
  } else if (made.kind === "session") {
    if (made.day) detail = `${short(made.day)} · ${made.start && made.end ? `${made.start}–${made.end}` : t("session.anyTime")}`;
    to = made.day === todayIso() ? { view: "today" } : { view: "calendar" };
  } else {
    if (made.day && made.start) detail = `${short(made.day)} · ${made.start}`;
    to = { view: "alerts" };
  }
  const title = made.title || t("common.untitled");

  return (
    <button
      type="button"
      data-mcp-made={`${made.kind}:${made.id}`}
      onClick={() => onOpen(to)}
      className={`grid w-full items-center gap-x-3 gap-y-1 rounded-lg px-3 py-3 text-left transition-colors hover:bg-soft ${LEDGER}`}
    >
      <span title={title} className={`truncate font-head text-[15px] font-semibold tracking-[-0.01em] ${made.title ? "" : "text-muted"}`}>
        {title}
      </span>
      <span className="flex min-w-0 items-center gap-2 text-[13px] @[560px]:contents">
        <span className="min-w-0 truncate text-muted">{detail}</span>
        <span className={`order-first justify-self-start rounded-full px-2 py-px text-[12px] font-medium @[560px]:order-none ${BADGE[made.kind]}`}>
          {t(`mcp.kind.${made.kind}`)}
        </span>
        <time dateTime={made.created_at} className="ml-auto whitespace-nowrap text-muted tabular-nums @[560px]:ml-0 @[560px]:text-right">
          {new Date(made.created_at).toLocaleTimeString(intl, { hour: "2-digit", minute: "2-digit" })}
        </time>
      </span>
    </button>
  );
}
