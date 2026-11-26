import type { ReactNode } from "react";
import { Lightbulb, X } from "lucide-react";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { IconButton, Popover } from "./ui";

/** One shortcut: how it looks once formatted, what to type, and an optional key combo. */
type Tip = {
  key: MessageKey;
  /** Characters to type; "␣" stands for the space bar. */
  type: string[];
  combo?: string;
  preview: (label: string) => ReactNode;
};

const blocks: Tip[] = [
  {
    key: "tips.h1",
    type: ["#", "␣"],
    preview: (l) => <span className="font-head text-[17px] leading-none font-semibold">{l}</span>,
  },
  {
    key: "tips.h2",
    type: ["##", "␣"],
    preview: (l) => <span className="font-head text-[15px] leading-none font-semibold">{l}</span>,
  },
  {
    key: "tips.bullet",
    type: ["-", "␣"],
    preview: (l) => (
      <span className="flex items-center gap-2">
        <span className="size-1.5 rounded-full bg-ink" />
        {l}
      </span>
    ),
  },
  {
    key: "tips.numbered",
    type: ["1.", "␣"],
    preview: (l) => (
      <span className="flex items-center gap-1.5">
        <span className="text-muted tabular-nums">1.</span>
        {l}
      </span>
    ),
  },
  {
    key: "tips.task",
    type: ["[ ]", "␣"],
    preview: (l) => (
      <span className="flex items-center gap-2">
        <span className="size-3.5 rounded-[4px] border-[1.5px] border-muted" />
        {l}
      </span>
    ),
  },
  {
    key: "tips.quote",
    type: [">", "␣"],
    preview: (l) => <span className="border-l-[3px] border-ink pl-2 text-ink-hover">{l}</span>,
  },
  {
    key: "tips.codeBlock",
    type: ["```", "␣"],
    preview: (l) => <span className="rounded-md bg-soft px-2 py-0.5 font-mono text-[12px]">{l}</span>,
  },
  {
    key: "tips.divider",
    type: ["---"],
    preview: (l) => (
      <span className="flex items-center gap-2 text-muted">
        <span className="h-px w-6 bg-line-strong" />
        {l}
      </span>
    ),
  },
];

const inline: Tip[] = [
  { key: "tips.bold", type: ["**text**"], combo: "Ctrl B", preview: (l) => <b>{l}</b> },
  { key: "tips.italic", type: ["*text*"], combo: "Ctrl I", preview: (l) => <i>{l}</i> },
  { key: "tips.strike", type: ["~~text~~"], combo: "Ctrl Shift S", preview: (l) => <s>{l}</s> },
  {
    key: "tips.code",
    type: ["`text`"],
    combo: "Ctrl E",
    preview: (l) => <span className="rounded bg-soft px-1 font-mono text-[12px]">{l}</span>,
  },
];

function Keys({ type }: { type: string[] }) {
  const { t } = useI18n();
  return (
    <span className="flex shrink-0 items-center gap-1">
      {type.map((k) => (
        <kbd key={k} className={k === "␣" ? "" : "font-mono"}>
          {k === "␣" ? t("key.space") : k}
        </kbd>
      ))}
    </span>
  );
}

function Group({ title, hint, tips }: { title: string; hint: string; tips: Tip[] }) {
  const { t, shortcut } = useI18n();
  return (
    <section className="flex flex-col">
      <h3 className="flex items-baseline gap-2 px-3 pb-1">
        <span className="text-xs font-semibold text-ink">{title}</span>
        <span className="text-xs text-faint">{hint}</span>
      </h3>
      <ul>
        {tips.map((tip) => {
          const label = t(tip.key);
          return (
            <li key={tip.key} className="flex h-9 items-center gap-3 rounded-lg px-3 text-[13px] hover:bg-side">
              <span className="min-w-0 flex-1 truncate">{tip.preview(label)}</span>
              {tip.combo && <span className="shrink-0 text-[11px] text-faint">{shortcut(tip.combo.replace(/ /g, "+"))}</span>}
              <Keys type={tip.type} />
            </li>
          );
        })}
      </ul>
    </section>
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
        className="flex max-h-[min(560px,calc(100vh-120px))] w-[360px] flex-col overflow-hidden rounded-2xl shadow-[0_16px_48px_rgba(0,0,0,0.12)]"
        trigger={(p) => (
          <button
            type="button"
            aria-label={t("tips.open")}
            title={t("tips.open")}
            {...p}
            className={`grid size-10 place-items-center rounded-full border border-line bg-white shadow-[0_4px_14px_rgba(0,0,0,0.08)] transition-colors hover:text-ink ${
              p["aria-expanded"] ? "text-ink" : "text-muted"
            }`}
          >
            <Lightbulb aria-hidden className="size-[17px]" />
          </button>
        )}
      >
        {(close) => (
          <>
            <header className="flex items-start gap-3 border-b border-line px-4 pt-3.5 pb-3">
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-soft text-ink">
                <Lightbulb aria-hidden className="size-4" />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="font-head text-[15px] font-semibold">{t("tips.open")}</span>
                <span className="text-xs text-muted">{t("tips.subtitle")}</span>
              </span>
              <IconButton label={t("common.close")} onClick={close}>
                <X />
              </IconButton>
            </header>
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto px-1 py-3">
              <Group title={t("tips.blocks")} hint={t("tips.lines")} tips={blocks} />
              <Group title={t("tips.text")} hint={t("tips.inline")} tips={inline} />
            </div>
            <footer className="border-t border-line bg-side px-4 py-2.5 text-xs text-muted">{t("tips.footer")}</footer>
          </>
        )}
      </Popover>
    </div>
  );
}
