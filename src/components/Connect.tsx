import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { useI18n } from "../i18n";
import { claudeCodeCommand, claudeDesktopConfig, type McpStatus } from "../lib/mcp";
import { IconButton } from "./ui";

/** One way to plug an AI assistant into vity: what to do, then what to paste. */
export type Client = {
  id: "claude-code" | "claude-desktop" | "other";
  title: string;
  hint: ReactNode;
  /** What `text` is, for its copy button. */
  label: string;
  /** Unknown until the server's status is read. */
  text: string | undefined;
};

/** The ways to connect, in the order shown (Settings › AI assistants, and the guide). */
export function useClients(server: McpStatus | undefined): Client[] {
  const { t } = useI18n();
  return [
    {
      id: "claude-code",
      title: "Claude Code",
      hint: t("settings.aiClaudeCodeHint"),
      label: t("settings.aiCommand"),
      text: server && claudeCodeCommand(server),
    },
    {
      id: "claude-desktop",
      title: "Claude Desktop",
      hint: t("settings.aiClaudeDesktopHint"),
      label: t("settings.aiConfig"),
      text: server && claudeDesktopConfig(server),
    },
    {
      id: "other",
      title: t("settings.aiOther"),
      hint: t("settings.aiOtherHint", { arg: server?.args.join(" ") ?? "--mcp" }),
      label: t("settings.aiProgram"),
      text: server?.command,
    },
  ];
}

/** Text to paste elsewhere, as it must be typed, with a button that copies it. */
export function CopyBlock({ text, label }: { text: string; label: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <div className="relative">
      <pre aria-label={label} className="overflow-x-auto rounded-xl bg-soft py-2.5 pr-11 pl-3 font-mono text-xs leading-relaxed whitespace-pre-wrap break-all text-ink select-text">
        {text}
      </pre>
      <IconButton
        label={copied ? t("settings.copied") : t("settings.copy", { what: label })}
        onClick={() => navigator.clipboard.writeText(text).then(() => setCopied(true))}
        className="absolute top-1.5 right-1.5 bg-soft"
      >
        {copied ? <Check className="text-ok" /> : <Copy />}
      </IconButton>
      <span aria-live="polite" className="sr-only">
        {copied ? t("settings.copied") : ""}
      </span>
    </div>
  );
}
