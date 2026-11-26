import { useI18n } from "../i18n";
import { PageHeader } from "./PageHeader";

const tools = ["capture", "find", "plan", "alert"] as const;

export function Mcp() {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex w-full max-w-[680px] flex-col gap-8 px-10 py-10">
      <PageHeader title={t("nav.mcp")} badge={t("mcp.badge")}>
        {t("mcp.intro")}
      </PageHeader>

      <section className="rounded-xl border border-line px-5 py-2">
        {tools.map((id) => (
          <div key={id} className="flex flex-col gap-0.5 border-b border-line py-3 last:border-b-0">
            <span className="font-medium">{t(`mcp.${id}.title`)}</span>
            <span className="text-[13px] text-muted">{t(`mcp.${id}.desc`)}</span>
          </div>
        ))}
      </section>

      <p className="text-[13px] text-faint">{t("mcp.footer")}</p>
    </div>
  );
}
