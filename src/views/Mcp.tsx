import type { ReactNode } from "react";
import { ArrowRight, Bell, BellPlus, CalendarClock, CalendarPlus, FolderTree, Lightbulb, Search } from "lucide-react";
import { Button, PageIcon, Section } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { useData } from "../lib/data";
import { formatDay, todayIso } from "../lib/dates";
import { mcp, type McpMade } from "../lib/mcp";
import { notes } from "../lib/notes";
import { useRoute, type Route } from "../lib/route";
import { PageHeader } from "./PageHeader";

/** What an assistant can do with vity's tools, in the user's words. */
const CAN: { id: string; icon: ReactNode }[] = [
  { id: "capture", icon: <Lightbulb /> },
  { id: "find", icon: <Search /> },
  { id: "organize", icon: <FolderTree /> },
  { id: "plan", icon: <CalendarPlus /> },
  { id: "remind", icon: <BellPlus /> },
];

const ICON: Record<McpMade["kind"], ReactNode> = {
  note: <PageIcon className="text-faint" />,
  session: <CalendarClock aria-hidden className="size-[15px] text-faint" />,
  reminder: <Bell aria-hidden className="size-[15px] text-faint" />,
};

/** Who connected, what the assistant can do, and what it made: setup lives in Settings. */
export function Mcp() {
  const { t, ago } = useI18n();
  const { go } = useRoute();
  const { data: status } = useData(mcp.status, []);
  const { data: spaces = [] } = useData(notes.spaces, []);
  const spaceName = (id: number) => spaces.find((s) => s.id === id)?.name ?? "";
  const client = status?.client;
  const toSettings = () => go({ view: "settings", tab: "ai" });

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-10 py-10">
      <PageHeader title={t("nav.mcp")}>{t("mcp.intro")}</PageHeader>

      <div data-mcp-client className="flex items-center gap-3 rounded-2xl border border-line px-4 py-3">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${client ? "bg-ok" : "bg-line-strong"}`} />
        <span className="min-w-0 flex-1 truncate">
          {status === undefined ? " " : client ? t("mcp.connected", { name: client.name, when: ago(client.at) }) : t("mcp.notConnected")}
        </span>
        <Button variant={client ? "secondary" : "primary"} onClick={toSettings}>
          {client ? t("mcp.connectionSettings") : t("mcp.connect")}
          {!client && <ArrowRight aria-hidden className="size-[14px]" />}
        </Button>
      </div>

      <Section title={t("mcp.sectionCan")}>
        {CAN.map(({ id, icon }) => (
          <div key={id} className="flex items-start gap-3 px-4 py-3">
            <span aria-hidden className="mt-0.5 grid size-[15px] shrink-0 place-items-center text-muted [&>svg]:size-full">
              {icon}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="font-medium">{t(`mcp.can.${id}.title` as MessageKey)}</span>
              <span className="text-[13px] text-muted">{t(`mcp.can.${id}.desc` as MessageKey)}</span>
            </div>
          </div>
        ))}
      </Section>

      <Section title={t("mcp.sectionMade")}>
        {status && status.activity.length === 0 && <p className="px-4 py-3 text-[13px] text-faint">{t("mcp.madeEmpty")}</p>}
        {status?.activity.map((m) => <MadeRow key={`${m.kind}${m.id}`} made={m} spaceName={spaceName} />)}
      </Section>
    </div>
  );
}

/** One thing the assistant made: opens where it lives. */
function MadeRow({ made, spaceName }: { made: McpMade; spaceName: (id: number) => string }) {
  const { t, intl, ago } = useI18n();
  const { go } = useRoute();

  let where: string;
  let to: Route;
  if (made.kind === "note") {
    const space = made.place === null ? null : Number(made.place);
    where = space === null ? t("nav.inbox") : spaceName(space);
    to = { view: "page", id: made.id, place: space ?? "inbox" };
  } else if (made.kind === "session") {
    where = made.place ? formatDay(made.place, intl) : "";
    to = made.place === todayIso() ? { view: "today" } : { view: "calendar" };
  } else {
    where = made.place ? `${formatDay(made.place.slice(0, 10), intl)} · ${made.place.slice(11, 16)}` : "";
    to = { view: "alerts" };
  }
  return (
    <button
      type="button"
      data-mcp-made={`${made.kind}:${made.id}`}
      onClick={() => go(to)}
      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors first:rounded-t-2xl last:rounded-b-2xl hover:bg-soft"
    >
      {ICON[made.kind]}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={`truncate font-medium ${made.title ? "" : "text-faint"}`}>{made.title || t("common.untitled")}</span>
        <span className="truncate text-[12.5px] text-muted">
          {t(`mcp.kind.${made.kind}`)}
          {where && ` · ${where}`}
        </span>
      </span>
      <span className="shrink-0 text-[12px] text-faint tabular-nums">{ago(made.created_at)}</span>
    </button>
  );
}
