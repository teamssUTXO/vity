import type { ReactNode } from "react";
import { Lightbulb } from "lucide-react";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { Popover } from "./ui";

type Tip = { key: MessageKey; type: string; sample: ReactNode };

const lineTips: Tip[] = [
  { key: "tips.h1", type: "# ", sample: <span className="font-head text-[15px] font-semibold">Aa</span> },
  { key: "tips.h2", type: "## ", sample: <span className="font-head text-[13px] font-semibold">Aa</span> },
  { key: "tips.bullet", type: "- ", sample: "•" },
  { key: "tips.numbered", type: "1. ", sample: "1." },
  { key: "tips.task", type: "[ ] ", sample: <span className="inline-block size-3 rounded-[3px] border border-muted" /> },
  { key: "tips.quote", type: "> ", sample: <span className="inline-block h-3.5 w-0.5 rounded bg-line-strong" /> },
  { key: "tips.codeBlock", type: "``` ", sample: <span className="font-mono text-[11px]">{"{}"}</span> },
  { key: "tips.divider", type: "---", sample: <span className="inline-block h-px w-3.5 bg-muted" /> },
];

const inlineTips: Tip[] = [
  { key: "tips.bold", type: "**text**", sample: <b>B</b> },
  { key: "tips.italic", type: "*text*", sample: <i>I</i> },
  { key: "tips.strike", type: "~~text~~", sample: <s>S</s> },
  { key: "tips.code", type: "`text`", sample: <span className="font-mono text-[11px]">`</span> },
];

function TipList({ title, tips }: { title: string; tips: Tip[] }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col">
      <div className="px-2 pt-1 pb-1.5 text-xs font-medium text-faint">{title}</div>
      <dl className="flex flex-col">
        {tips.map((tip) => (
          <div key={tip.key} className="flex h-8 items-center gap-2.5 rounded-md px-2">
            <span aria-hidden className="grid size-6 shrink-0 place-items-center rounded-md bg-soft text-muted">
              {tip.sample}
            </span>
            <dt className="flex-1 text-[13px]">{t(tip.key)}</dt>
            <dd>
              <kbd className="font-mono">{tip.type.trimEnd()}</kbd>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** Floating lightbulb at the bottom right of a page: a cheat sheet of the Markdown shortcuts. */
export function MarkdownTips() {
  const { t } = useI18n();
  return (
    <div className="fixed right-6 bottom-6 z-20">
      <Popover
        label={t("tips.open")}
        side="top"
        className="w-[300px] p-1.5"
        trigger={(p) => (
          <button
            type="button"
            aria-label={t("tips.open")}
            title={t("tips.open")}
            {...p}
            className={`grid size-10 place-items-center rounded-full border border-line bg-white text-muted shadow-[0_4px_14px_rgba(0,0,0,0.08)] transition-colors hover:text-ink ${
              p["aria-expanded"] ? "text-ink" : ""
            }`}
          >
            <Lightbulb aria-hidden className="size-[17px]" />
          </button>
        )}
      >
        {() => (
          <div className="flex flex-col gap-2">
            <TipList title={t("tips.lines")} tips={lineTips} />
            <TipList title={t("tips.inline")} tips={inlineTips} />
            <p className="border-t border-line px-2 pt-2 pb-1 text-xs text-muted">{t("tips.footer")}</p>
          </div>
        )}
      </Popover>
    </div>
  );
}
