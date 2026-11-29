import type { ReactNode } from "react";
import {
  Bold,
  Code,
  Heading1,
  Heading2,
  Italic,
  Lightbulb,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Quote,
  SquareCode,
  Strikethrough,
  X,
} from "lucide-react";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { IconButton, Popover } from "./ui";

/** One shortcut: an icon, its name, and what to type. */
type Tip = { key: MessageKey; icon: ReactNode; type: string };

const blocks: Tip[] = [
  { key: "tips.h1", icon: <Heading1 />, type: "#" },
  { key: "tips.h2", icon: <Heading2 />, type: "##" },
  { key: "tips.bullet", icon: <List />, type: "-" },
  { key: "tips.numbered", icon: <ListOrdered />, type: "1." },
  { key: "tips.task", icon: <ListChecks />, type: "[ ]" },
  { key: "tips.quote", icon: <Quote />, type: ">" },
  { key: "tips.codeBlock", icon: <SquareCode />, type: "```" },
  { key: "tips.divider", icon: <Minus />, type: "---" },
];

const inline: Tip[] = [
  { key: "tips.bold", icon: <Bold />, type: "**text**" },
  { key: "tips.italic", icon: <Italic />, type: "*text*" },
  { key: "tips.strike", icon: <Strikethrough />, type: "~~text~~" },
  { key: "tips.code", icon: <Code />, type: "`text`" },
];

function Group({ title, tips }: { title: string; tips: Tip[] }) {
  const { t } = useI18n();
  return (
    <section className="flex flex-col">
      <h3 className="px-3 pb-1 text-xs text-faint">{title}</h3>
      {/* Two columns: the whole sheet fits without scrolling. */}
      <dl className="grid grid-cols-2 gap-x-2">
        {tips.map((tip) => (
          <div key={tip.key} className="flex h-8 min-w-0 items-center gap-2.5 px-3 text-[13px]">
            <span aria-hidden className="grid size-4 shrink-0 place-items-center text-faint [&>svg]:size-[15px]">
              {tip.icon}
            </span>
            <dt className="min-w-0 flex-1 truncate text-muted">{t(tip.key)}</dt>
            <dd className="shrink-0 font-mono text-xs text-ink">{tip.type}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** Floating lightbulb at the bottom right of a page: a quiet cheat sheet of the Markdown shortcuts. */
export function MarkdownTips() {
  const { t } = useI18n();
  return (
    <div className="fixed right-6 bottom-6 z-20">
      <Popover
        label={t("tips.open")}
        side="top"
        className="flex w-[min(520px,calc(100vw-48px))] flex-col overflow-hidden rounded-2xl"
        trigger={(p) => (
          <button
            type="button"
            aria-label={t("tips.open")}
            title={t("tips.open")}
            {...p}
            className={`grid size-9 place-items-center rounded-full border border-line bg-white shadow-[0_2px_8px_rgba(0,0,0,0.06)] transition-colors hover:text-ink ${
              p["aria-expanded"] ? "text-ink" : "text-faint"
            }`}
          >
            <Lightbulb aria-hidden className="size-4" />
          </button>
        )}
      >
        {(close) => (
          <>
            <header className="flex items-center justify-between py-1.5 pr-1.5 pl-3">
              <span className="text-[13px] font-medium text-ink">{t("tips.open")}</span>
              <IconButton label={t("common.close")} onClick={close}>
                <X />
              </IconButton>
            </header>
            <div className="flex flex-col gap-2 pb-2">
              <Group title={t("tips.lines")} tips={blocks} />
              <Group title={t("tips.inline")} tips={inline} />
            </div>
            <footer className="border-t border-line px-3 py-2 text-xs text-faint">{t("tips.footer")}</footer>
          </>
        )}
      </Popover>
    </div>
  );
}
