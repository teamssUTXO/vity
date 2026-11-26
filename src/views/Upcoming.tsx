import { useI18n } from "../i18n";
import { PageHeader } from "./PageHeader";

export function Upcoming({ title, step }: { title: string; step: number }) {
  const { t } = useI18n();
  return (
    <div className="mx-auto flex w-full max-w-[680px] flex-col gap-2 px-10 py-10">
      <PageHeader title={title}>{t("upcoming.text", { step })}</PageHeader>
    </div>
  );
}
