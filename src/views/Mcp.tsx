import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import claude from "@lobehub/icons-static-svg/icons/claude-color.svg";
import deepseek from "@lobehub/icons-static-svg/icons/deepseek-color.svg";
import gemini from "@lobehub/icons-static-svg/icons/gemini-color.svg";
import mistral from "@lobehub/icons-static-svg/icons/mistral-color.svg";
import openai from "@lobehub/icons-static-svg/icons/openai.svg";
import { ArrowRight, BellPlus, CalendarPlus, Check, ChevronDown, FolderTree, Lightbulb, LoaderCircle, RotateCw, Search } from "lucide-react";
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

/** Where the assistant writes in vity, one card each on the right of the stage. */
type Out = "notes" | "spaces" | "sessions" | "reminders";

/** A kind's colour as a mark: a dot, a beam, a card lit up. */
const MARK: Record<Kind, string> = { note: "var(--color-info)", session: "var(--color-ok)", reminder: TINT.amber.ink };

const OUTS: { id: Out; color: string }[] = [
  { id: "notes", color: MARK.note },
  { id: "spaces", color: "var(--color-ink)" },
  { id: "sessions", color: MARK.session },
  { id: "reminders", color: MARK.reminder },
];

/** The vity tools an example calls, and the card each one touches. */
const TOOL_OUT = {
  search_notes: "notes",
  read_note: "notes",
  create_note: "notes",
  update_note: "notes",
  list_spaces: "spaces",
  create_space: "spaces",
  get_today: "sessions",
  list_sessions: "sessions",
  plan_session: "sessions",
  create_reminder: "reminders",
} as const satisfies Record<string, Out>;
type Tool = keyof typeof TOOL_OUT;

/**
 * One thing to ask, played back in the chat: the request, the tools the assistant calls
 * on it (each lights its card up while it runs), its answer, and what it made.
 */
type Use = {
  id: "capture" | "plan" | "find" | "remind" | "organize";
  icon: ReactNode;
  tools: Tool[];
  made: { kind: Kind; title: MessageKey; detail: MessageKey }[];
};

const USES: Use[] = [
  {
    id: "capture",
    icon: <Lightbulb />,
    tools: ["search_notes", "list_spaces", "create_note"],
    made: [{ kind: "note", title: "mcp.use.capture.made1", detail: "mcp.use.capture.made1Detail" }],
  },
  {
    id: "plan",
    icon: <CalendarPlus />,
    tools: ["get_today", "list_sessions", "plan_session"],
    made: [{ kind: "session", title: "mcp.use.plan.made1", detail: "mcp.use.plan.made1Detail" }],
  },
  { id: "find", icon: <Search />, tools: ["search_notes", "read_note"], made: [] },
  {
    id: "remind",
    icon: <BellPlus />,
    tools: ["get_today", "create_reminder", "create_reminder"],
    made: [
      { kind: "reminder", title: "mcp.use.remind.made1", detail: "mcp.use.remind.made1Detail" },
      { kind: "reminder", title: "mcp.use.remind.made2", detail: "mcp.use.remind.made2Detail" },
    ],
  },
  {
    id: "organize",
    icon: <FolderTree />,
    tools: ["search_notes", "create_space", "update_note"],
    made: [
      { kind: "note", title: "mcp.use.organize.made1", detail: "mcp.use.organize.madeDetail" },
      { kind: "note", title: "mcp.use.organize.made2", detail: "mcp.use.organize.madeDetail" },
    ],
  },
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
    <div className="@container mx-auto flex w-full max-w-[1120px] flex-col gap-12 px-10 py-10">
      <header className="flex flex-col gap-6 border-b border-line pb-8">
        <div className="flex flex-col gap-2">
          <h1 className="font-head text-[28px] leading-tight font-semibold tracking-[-0.02em]">{t("nav.mcp")}</h1>
          <p className="max-w-[640px] text-[15px] leading-relaxed text-muted">{t("mcp.intro")}</p>
        </div>
        <ClientStatus status={status} />
      </header>

      <PageSection id="mcp-can" title={t("mcp.sectionCan")}>
        <Uses />
      </PageSection>

      <Activity status={status} error={error} onRetry={bump} />
    </div>
  );
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** How long one example stays before the next takes its place. */
const USE_MS = 10_000;

/**
 * What it can do, in one piece: the examples as tabs across the top; the one on show
 * plays in a chat on the left, joined by a line to vity, then on to the cards of what
 * vity writes. Examples follow one another; picking one plays it and goes on from there.
 */
function Uses() {
  const { t } = useI18n();
  const [at, setAt] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const use = USES[at];

  const onKey = (e: KeyboardEvent) => {
    const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = (at + step + USES.length) % USES.length;
    setAt(next);
    tabs.current[next]?.focus();
  };

  return (
    <div className="vity-rise flex flex-col gap-5">
      <div role="tablist" aria-label={t("mcp.uses")} onKeyDown={onKey} className="flex flex-wrap gap-1.5 @[760px]:grid @[760px]:grid-cols-5">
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
              onClick={() => setAt(i)}
              className={`relative flex items-center justify-center gap-2 overflow-hidden rounded-xl border bg-white py-2 pr-3 pl-2 text-[13.5px] font-medium transition-colors ${
                on ? "border-line-strong text-ink shadow-[0_2px_10px_-6px_rgba(0,0,0,0.2)]" : "border-line text-muted hover:text-ink"
              }`}
            >
              {/* The example's time on show, filling the tab from the left. */}
              {on && (
                <span
                  key={at}
                  aria-hidden
                  className="mcp-progress absolute inset-0 bg-soft"
                  style={{ animationDuration: `${USE_MS}ms` }}
                  onAnimationEnd={() => setAt((i) => (i + 1) % USES.length)}
                />
              )}
              <span
                aria-hidden
                className={`relative grid size-6 place-items-center rounded-[7px] transition-colors [&>svg]:size-[13px] ${on ? "bg-white" : "bg-soft"}`}
              >
                {u.icon}
              </span>
              <span className="relative">{t(`mcp.use.${u.id}.title`)}</span>
            </button>
          );
        })}
      </div>

      <Stage use={use} />
    </div>
  );
}

/**
 * The chat, vity, and the cards it writes to, joined by lines measured from the boxes.
 * While a tool runs, the card it touches lights up.
 */
function Stage({ use }: { use: Use }) {
  const { t } = useI18n();
  const ask = t(`mcp.use.${use.id}.ask`);
  const reply = t(`mcp.use.${use.id}.reply`);
  const frame = useReplay(use, ask.length, words(reply).length);
  const running = frame.tools.indexOf("run");
  const lit: Out | null = running < 0 ? null : TOOL_OUT[use.tools[running]];
  const box = useRef<HTMLDivElement>(null);
  const chat = useRef<HTMLDivElement>(null);
  const hub = useRef<HTMLSpanElement>(null);
  const cards = useRef<(HTMLDivElement | null)[]>([]);
  const [paths, setPaths] = useState<string[]>([]);

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const o = el.getBoundingClientRect();
      const at = (n: Element | null) => {
        const r = n!.getBoundingClientRect();
        return { left: r.left - o.left, right: r.right - o.left, y: r.top - o.top + r.height / 2 };
      };
      const [c, h] = [at(chat.current), at(hub.current)];
      setPaths([
        `M${c.right},${h.y} L${h.left},${h.y}`,
        ...OUTS.map((_, i) => {
          const end = at(cards.current[i]);
          const mid = (h.right + end.left) / 2;
          return `M${h.right},${h.y} C${mid},${h.y} ${mid},${end.y} ${end.left},${end.y}`;
        }),
      ]);
    };
    measure();
    // The page resizing moves the ends.
    const watch = new ResizeObserver(measure);
    for (const n of [el, chat.current, ...cards.current]) if (n) watch.observe(n);
    return () => watch.disconnect();
  }, []);

  return (
    <div
      ref={box}
      id="mcp-use-panel"
      role="tabpanel"
      aria-labelledby={`mcp-use-${use.id}`}
      className="relative grid min-h-[300px] items-center gap-4 @[760px]:grid-cols-[minmax(0,1fr)_180px_250px] @[760px]:gap-0"
    >
      <p className="sr-only">
        {ask} {reply}
      </p>
      <svg aria-hidden className="pointer-events-none absolute inset-0 hidden size-full overflow-visible @[760px]:block">
        {paths.map((d, i) => {
          const out = i === 0 ? null : OUTS[i - 1];
          const on = out !== null && lit === out.id;
          return (
            <g key={i}>
              <path d={d} fill="none" stroke={on ? "var(--color-line-strong)" : "var(--color-line)"} strokeWidth={1.5} />
              <path
                d={d}
                pathLength={100}
                fill="none"
                stroke={out?.color ?? "var(--color-ink)"}
                strokeWidth={on ? 2.5 : 2}
                strokeLinecap="round"
                className="mcp-beam"
                style={{ animationDelay: `${i * 0.35}s`, animationDuration: on ? "1.1s" : undefined }}
              />
            </g>
          );
        })}
      </svg>

      {/* Every example sits in the chat, the others hidden, so it keeps the height of the
          longest one: nothing on the page moves while they play. */}
      <div
        ref={chat}
        aria-hidden
        className="relative grid min-h-[300px] items-center rounded-[18px] border border-line bg-white p-7 shadow-[0_10px_30px_-18px_rgba(0,0,0,0.25)] [&>*]:col-start-1 [&>*]:row-start-1"
      >
        {USES.map((u) => (
          <Transcript key={u.id} use={u} frame={u === use ? frame : null} />
        ))}
      </div>

      <span aria-hidden className="relative hidden place-items-center @[760px]:grid">
        <span ref={hub} className="rounded-2xl shadow-[0_8px_26px_-10px_rgba(0,0,0,0.6)]">
          <Logo size={58} />
        </span>
      </span>

      <div aria-hidden className="relative grid grid-cols-2 items-start gap-3 @[760px]:flex @[760px]:flex-col @[760px]:items-stretch">
        {OUTS.map((out, i) => {
          const on = lit === out.id;
          return (
            <div
              key={out.id}
              ref={(n) => void (cards.current[i] = n)}
              data-mcp-out={out.id}
              data-lit={on || undefined}
              className="rounded-[14px] border bg-white px-3 py-2.5 shadow-[0_2px_12px_-8px_rgba(0,0,0,0.25)] transition-[border-color,box-shadow,transform] duration-300"
              style={
                on
                  ? { borderColor: out.color, boxShadow: `0 0 0 3px color-mix(in srgb, ${out.color} 18%, transparent)`, transform: "translateX(-3px)" }
                  : { borderColor: "var(--color-line)" }
              }
            >
              <span className="flex items-center gap-2 text-[13.5px] font-medium">
                <span className="size-2 rounded-full" style={{ background: out.color }} />
                {t(`mcp.flow.${out.id}`)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * One example in the chat: the ask, a pill for each tool called, the reply, and a card
 * for each thing made. With no `frame` it is hidden, at its full length.
 */
function Transcript({ use, frame }: { use: Use; frame: Frame | null }) {
  const { t } = useI18n();
  const ask = t(`mcp.use.${use.id}.ask`);
  const reply = words(t(`mcp.use.${use.id}.reply`));
  const f = frame ?? frameAt(use, ask.length, reply.length, Infinity);

  return (
    <div data-mcp-transcript={frame ? use.id : undefined} className={`flex flex-col gap-4 ${frame ? "" : "invisible"}`}>
      <p className="max-w-[85%] self-end rounded-[16px_16px_4px_16px] bg-ink px-3.5 py-2.5 text-[14px] leading-relaxed text-white">
        {ask.slice(0, f.chars)}
        {f.chars < ask.length && <span className="mcp-caret" />}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {use.tools.map((tool, i) => (
          <span
            key={i}
            data-mcp-tool={tool}
            data-state={f.tools[i]}
            className={`inline-flex items-center gap-1.5 rounded-full bg-soft px-2.5 py-1 font-mono text-[11.5px] text-muted [&>svg]:size-3 ${
              f.tools[i] === "wait" ? "invisible" : "vity-rise"
            }`}
          >
            {f.tools[i] === "done" ? <Check /> : <LoaderCircle className="animate-spin" />}
            vity · {tool}
          </span>
        ))}
      </div>
      {/* Written word by word, in the room the whole reply takes. */}
      <p className="text-[15px] leading-relaxed">
        {reply.map((w, i) => (
          <span key={i} className={i < f.words ? "animate-fade" : "opacity-0"}>
            {w}
          </span>
        ))}
      </p>
      {use.made.length > 0 && (
        <div className="flex flex-col gap-2">
          {use.made.map((m, i) => (
            <MadeCard key={i} made={m} step={f.made[i]} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Something the example made, in the chat: a skeleton first, then its title, detail and kind. */
function MadeCard({ made, step }: { made: Use["made"][number]; step: Step }) {
  const { t } = useI18n();
  return (
    <div
      data-mcp-chat-made={made.kind}
      data-state={step}
      className={`flex items-center gap-3 rounded-xl border border-line bg-white px-3 py-2.5 shadow-[0_2px_12px_-8px_rgba(0,0,0,0.25)] ${
        step === "wait" ? "invisible" : "vity-rise"
      }`}
    >
      <span className="size-2 shrink-0 rounded-full" style={{ background: MARK[made.kind] }} />
      {step === "done" ? (
        <>
          <span className="animate-fade flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13.5px] leading-5 font-medium">{t(made.title)}</span>
            <span className="truncate text-[12px] leading-4 text-muted">{t(made.detail)}</span>
          </span>
          <span className={`animate-fade shrink-0 rounded-full px-2 py-px text-[12px] font-medium ${BADGE[made.kind]}`}>
            {t(`mcp.kind.${made.kind}`)}
          </span>
        </>
      ) : (
        <span className="flex flex-1 animate-pulse flex-col">
          <span className="flex h-5 items-center">
            <span className="h-2.5 w-3/5 rounded bg-soft-2" />
          </span>
          <span className="flex h-4 items-center">
            <span className="h-2 w-1/3 rounded bg-soft" />
          </span>
        </span>
      )}
    </div>
  );
}

/** A step of the playback: not yet, under way (a tool running, a thing made as a skeleton), done. */
type Step = "wait" | "run" | "done";

/** How far an example's playback has got: letters of the ask, each tool, words of the reply, each thing made. */
type Frame = { chars: number; tools: Step[]; words: number; made: Step[] };

/** A reply's words, each with the space after it, so they join back as written. */
const words = (s: string) => s.split(/(?<= )/);

const TOOL_MS = 500;
const SKELETON_MS = 700;

/**
 * When each step of an example plays, in ms from its start: the ask types itself, each
 * tool runs, the reply writes itself word by word, then each thing made shows.
 */
function timeline(use: Use, letters: number, wordCount: number) {
  const letter = (n: number) => 200 + n * 22;
  const tool = (i: number) => letter(letters) + 300 + i * (TOOL_MS + 150);
  const word = (n: number) => tool(use.tools.length) + n * 45;
  const made = (i: number) => word(wordCount) + 250 + i * 150;
  return { letter, tool, word, made };
}

/** The playback `ms` after its start. */
function frameAt(use: Use, letters: number, wordCount: number, ms: number): Frame {
  const at = timeline(use, letters, wordCount);
  const step = (from: number, length: number): Step => (ms < from ? "wait" : ms < from + length ? "run" : "done");
  const count = (n: number, time: (k: number) => number) => {
    let k = 0;
    while (k < n && time(k + 1) <= ms) k++;
    return k;
  };
  return {
    chars: count(letters, at.letter),
    tools: use.tools.map((_, i) => step(at.tool(i), TOOL_MS)),
    words: count(wordCount, at.word),
    made: use.made.map((_, i) => step(at.made(i), SKELETON_MS)),
  };
}

/** Plays an example from its start, one step at a time; with reduced motion, it is played already. */
function useReplay(use: Use, letters: number, wordCount: number): Frame {
  const [clock, setClock] = useState({ use, ms: 0 });
  const still = reducedMotion();
  useEffect(() => {
    if (still) return;
    setClock({ use, ms: 0 });
    const at = timeline(use, letters, wordCount);
    const upTo = (n: number, time: (k: number) => number) => Array.from({ length: n }, (_, k) => time(k + 1));
    const beats = [
      ...upTo(letters, at.letter),
      ...use.tools.flatMap((_, i) => [at.tool(i), at.tool(i) + TOOL_MS]),
      ...upTo(wordCount, at.word),
      ...use.made.flatMap((_, i) => [at.made(i), at.made(i) + SKELETON_MS]),
    ];
    const timers = beats.map((ms) => window.setTimeout(() => setClock({ use, ms }), ms));
    return () => timers.forEach(clearTimeout);
  }, [use, letters, wordCount, still]);
  return frameAt(use, letters, wordCount, still ? Infinity : clock.use === use ? clock.ms : 0);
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
        <AssistantReel />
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

/** Assistants that can connect, by their own marks (Lobe Icons, MIT). */
const ASSISTANTS = [
  { name: "Claude", logo: claude },
  { name: "ChatGPT", logo: openai },
  { name: "Gemini", logo: gemini },
  { name: "DeepSeek", logo: deepseek },
  { name: "Mistral", logo: mistral },
];

/** How long each mark stays, its slide included. */
const REEL_MS = 3_500;

/**
 * The marks of assistants that can connect, one at a time: each stays three seconds, then
 * slides down out of the frame as the next comes in from the top. Only the one leaving and
 * the one coming move; the others wait above, out of sight. With less motion asked for,
 * the first one stays.
 */
function AssistantReel() {
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (reducedMotion()) return;
    const timer = window.setInterval(() => setAt((i) => (i + 1) % ASSISTANTS.length), REEL_MS);
    return () => clearInterval(timer);
  }, []);
  const leaving = (at + ASSISTANTS.length - 1) % ASSISTANTS.length;

  return (
    <span
      role="img"
      aria-label={ASSISTANTS.map((a) => a.name).join(", ")}
      data-mcp-reel
      className="relative size-10 overflow-hidden rounded-xl bg-soft"
    >
      {ASSISTANTS.map((a, i) => (
        <span
          key={a.name}
          aria-hidden
          data-logo={a.name}
          className={`absolute inset-0 grid place-items-center ${i === at || i === leaving ? "transition-transform duration-500 ease-out" : ""}`}
          style={{ transform: i === at ? "none" : i === leaving ? "translateY(100%)" : "translateY(-100%)" }}
        >
          <img src={a.logo} alt="" className="size-[22px]" />
        </span>
      ))}
    </span>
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
