import { useI18n } from "../i18n";
import { PageHeader } from "./PageHeader";

const tools = ["capture", "find", "plan", "alert"] as const;

/** What the MCP server will offer; shared by the MCP view and the Settings tab. */
export function McpTools() {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4">
      <p className="text-muted">{t("mcp.intro")}</p>
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center gap-2">
          <h2 className="text-[13px] font-medium text-muted">{t("nav.mcp")}</h2>
          <span className="rounded-full bg-soft px-2 py-px text-xs font-medium text-muted">{t("mcp.badge")}</span>
        </div>
        <div className="divide-y divide-line rounded-2xl border border-line">
          {tools.map((id) => (
            <div key={id} className="flex flex-col gap-0.5 px-4 py-3">
              <span className="font-medium">{t(`mcp.${id}.title`)}</span>
              <span className="text-[13px] text-muted">{t(`mcp.${id}.desc`)}</span>
            </div>
          ))}
        </div>
      </div>
      <p className="text-[13px] text-faint">{t("mcp.footer")}</p>
    </div>
  );
}

export function Mcp() {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-8 px-10 py-10">
      <PageHeader title={t("nav.mcp")} />
      <McpTools />
    </div>
  );
}
