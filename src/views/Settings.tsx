import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { ArrowRight, Check, ChevronDown, Copy, FolderOpen } from "lucide-react";
import { ShortcutField } from "../components/ShortcutField";
import { Button, IconButton, Menu, Section, Switch } from "../components/ui";
import { LOCALES, useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { api, type AppStatus, type HotkeyStatus } from "../lib/api";
import { BAR_POSITIONS, bar, type BarPosition } from "../lib/bar";
import { useBump, useData } from "../lib/data";
import { claudeCodeCommand, claudeDesktopConfig, mcp } from "../lib/mcp";
import { useRoute } from "../lib/route";
import { sessions } from "../lib/sessions";

type Tab = "general" | "ai";

/** One setting: name and explanation on the left, its control on the right. */
function Row({
  label,
  hint,
  control,
}: {
  label: string;
  hint?: ReactNode;
  control?: (ids: { labelId: string; hintId: string }) => ReactNode;
}) {
  const labelId = useId();
  const hintId = useId();
  return (
    <div className="flex min-h-[60px] items-center gap-6 px-4 py-3">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={labelId} className="font-medium">
          {label}
        </span>
        {hint && (
          <span id={hintId} className="text-[13px] break-words text-muted">
            {hint}
          </span>
        )}
      </div>
      {control && <div className="shrink-0">{control({ labelId, hintId })}</div>}
    </div>
  );
}

function LanguageSelect({ labelId }: { labelId: string }) {
  const { locale, setLocale } = useI18n();
  const current = LOCALES.find((l) => l.code === locale);
  return (
    <Menu
      trigger={(p) => (
        <Button {...p} aria-labelledby={labelId} aria-haspopup="menu" className="min-w-[132px] justify-between">
          <span lang={current?.code}>{current?.label}</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted" />
        </Button>
      )}
      items={LOCALES.map((l) => ({
        label: l.label,
        checked: l.code === locale,
        onSelect: () => setLocale(l.code),
      }))}
    />
  );
}

function useAutostart() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (!isTauri()) return;
    api.getAutostart().then(setEnabled).catch(() => setEnabled(null));
  }, []);
  const change = async (v: boolean) => {
    setEnabled(v);
    try {
      setEnabled(await api.setAutostart(v));
    } catch {
      setEnabled(!v);
    }
  };
  return [enabled, change] as const;
}

function useCarryOver() {
  const bump = useBump();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    sessions.carryOverEnabled().then(setEnabled).catch(() => setEnabled(null));
  }, []);
  const change = async (v: boolean) => {
    setEnabled(v);
    try {
      // Turning it on applies right away rather than on the next tick.
      setEnabled(await sessions.setCarryOver(v));
      bump();
    } catch {
      setEnabled(!v);
    }
  };
  return [enabled, change] as const;
}

function useBarEnabled() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    bar.enabled().then(setEnabled).catch(() => setEnabled(null));
  }, []);
  const change = async (v: boolean) => {
    setEnabled(v);
    try {
      setEnabled(await bar.setEnabled(v));
    } catch {
      setEnabled(!v);
    }
  };
  return [enabled, change] as const;
}

function useBarPosition() {
  const [value, setValue] = useState<BarPosition | null>(null);
  useEffect(() => {
    bar.position().then(setValue).catch(() => setValue(null));
  }, []);
  const change = async (v: BarPosition) => {
    const before = value;
    setValue(v);
    try {
      setValue(await bar.setPosition(v));
    } catch {
      setValue(before);
    }
  };
  return [value, change] as const;
}

const POSITION_LABEL: Record<BarPosition, MessageKey> = {
  "top-center": "settings.posTopCenter",
  "top-left": "settings.posTopLeft",
  "top-right": "settings.posTopRight",
  "bottom-left": "settings.posBottomLeft",
  "bottom-right": "settings.posBottomRight",
};

const PAUSE_CHOICES = [0, 5, 10, 15, 20, 30];

/** How long on a break before "still on a break?" rings; never, or a few minutes. */
function PauseReminderSelect({ labelId }: { labelId: string }) {
  const { t } = useI18n();
  const [minutes, setMinutes] = useState<number | null>(null);
  useEffect(() => {
    sessions.pauseReminder().then(setMinutes).catch(() => setMinutes(null));
  }, []);
  const label = (n: number) => (n ? t("settings.minutes", { n }) : t("settings.pauseOff"));
  const change = async (n: number) => {
    const before = minutes;
    setMinutes(n);
    try {
      setMinutes(await sessions.setPauseReminder(n));
    } catch {
      setMinutes(before);
    }
  };
  return (
    <Menu
      trigger={(p) => (
        <Button {...p} aria-labelledby={labelId} aria-haspopup="menu" disabled={minutes === null} className="min-w-[132px] justify-between" data-pause-reminder>
          <span>{minutes === null ? "…" : label(minutes)}</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted" />
        </Button>
      )}
      items={PAUSE_CHOICES.map((n) => ({ label: label(n), checked: minutes === n, onSelect: () => void change(n) }))}
    />
  );
}

function PositionSelect({ labelId }: { labelId: string }) {
  const { t } = useI18n();
  const [position, setPosition] = useBarPosition();
  return (
    <Menu
      trigger={(p) => (
        <Button {...p} aria-labelledby={labelId} aria-haspopup="menu" disabled={!position} className="min-w-[132px] justify-between" data-focus-position>
          <span>{position ? t(POSITION_LABEL[position]) : "…"}</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted" />
        </Button>
      )}
      items={BAR_POSITIONS.map((v) => ({
        label: t(POSITION_LABEL[v]),
        checked: v === position,
        onSelect: () => void setPosition(v),
      }))}
    />
  );
}

function General({ status }: { status: AppStatus | null }) {
  const { t } = useI18n();
  const [autostart, setAutostart] = useAutostart();
  const [folderError, setFolderError] = useState<string | null>(null);
  const [carryOver, setCarryOver] = useCarryOver();
  const [startPopup, setStartPopup] = useBarEnabled();
  // The one just picked, until the app's status catches up.
  const [picked, setPicked] = useState<HotkeyStatus | null>(null);
  const hotkey = picked ?? status?.hotkey;

  return (
    <div className="flex flex-col gap-8">
      <Section title={t("settings.sectionGeneral")}>
        <Row
          label={t("settings.language")}
          hint={t("settings.languageHint")}
          control={({ labelId }) => <LanguageSelect labelId={labelId} />}
        />
      </Section>

      <Section title={t("settings.sectionShortcut")}>
        <Row
          label={t("settings.shortcut")}
          hint={
            hotkey && !hotkey.registered ? (
              <span className="text-warn">{t("settings.shortcutConflict")}</span>
            ) : (
              t("settings.shortcutHint")
            )
          }
          control={({ labelId }) => <ShortcutField hotkey={hotkey} labelId={labelId} onChange={setPicked} />}
        />
      </Section>

      <Section title={t("settings.sectionPlanning")}>
        <Row
          label={t("settings.carryOver")}
          hint={t("settings.carryOverHint")}
          control={({ labelId, hintId }) => (
            <Switch
              checked={!!carryOver}
              disabled={carryOver === null}
              onChange={setCarryOver}
              aria-labelledby={labelId}
              aria-describedby={hintId}
            />
          )}
        />
      </Section>

      <Section title={t("settings.sectionAlerts")}>
        <Row
          label={t("settings.startPopup")}
          hint={t("settings.startPopupHint")}
          control={({ labelId, hintId }) => (
            <Switch
              checked={!!startPopup}
              disabled={startPopup === null}
              onChange={setStartPopup}
              aria-labelledby={labelId}
              aria-describedby={hintId}
            />
          )}
        />
        <Row
          label={t("settings.focusPosition")}
          hint={t("settings.focusPositionHint")}
          control={({ labelId }) => <PositionSelect labelId={labelId} />}
        />
        <Row
          label={t("settings.pauseReminder")}
          hint={t("settings.pauseReminderHint")}
          control={({ labelId }) => <PauseReminderSelect labelId={labelId} />}
        />
      </Section>

      <Section title={t("settings.sectionStartup")}>
        <Row
          label={t("settings.autostart")}
          hint={status?.dev ? `${t("settings.autostartHint")} ${t("settings.autostartDev")}` : t("settings.autostartHint")}
          control={({ labelId, hintId }) => (
            <Switch
              checked={!!autostart}
              disabled={autostart === null}
              onChange={setAutostart}
              aria-labelledby={labelId}
              aria-describedby={hintId}
            />
          )}
        />
      </Section>

      <Section title={t("settings.sectionData")}>
        <Row
          label={t("settings.dataFolder")}
          hint={
            status ? (
              <>
                <span className="font-mono text-xs">{status.db_path}</span>
                {folderError && (
                  <span role="alert" className="block text-warn">
                    {t("settings.openFolderFailed", { error: folderError })}
                  </span>
                )}
              </>
            ) : undefined
          }
          control={() => (
            <Button
              disabled={!status}
              onClick={() => {
                setFolderError(null);
                api.openDataDir().catch((e) => setFolderError(String(e)));
              }}
            >
              <FolderOpen aria-hidden className="size-[14px]" />
              {t("settings.openFolder")}
            </Button>
          )}
        />
        <Row
          label={t("settings.version")}
          control={() => (
            <span className="text-[13px] text-muted">{status ? status.version : "—"}</span>
          )}
        />
      </Section>
    </div>
  );
}

/** Text to paste elsewhere, as it must be typed, with a button that copies it. */
function CopyBlock({ text, label }: { text: string; label: string }) {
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

/** One way to connect: what to do, then what to paste. */
function Connect({ title, hint, label, text }: { title: string; hint: ReactNode; label: string; text: string | undefined }) {
  return (
    <div className="flex flex-col gap-2.5 px-4 py-3.5">
      <div className="flex flex-col gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-[13px] text-muted">{hint}</span>
      </div>
      {text !== undefined && <CopyBlock text={text} label={label} />}
    </div>
  );
}

/** How to plug an AI assistant into vity; what it can do is on the MCP page. */
function Assistants({ status }: { status: AppStatus | null }) {
  const { t } = useI18n();
  const { go } = useRoute();
  const { data: server } = useData(mcp.status, []);
  return (
    <div className="flex flex-col gap-8">
      <p className="text-muted">{t("settings.aiIntro")}</p>
      {status?.dev && <p className="-mt-4 text-[13px] text-warn">{t("settings.aiDev")}</p>}
      <Section title={t("settings.aiConnect")}>
        <Connect
          title="Claude Code"
          hint={t("settings.aiClaudeCodeHint")}
          label={t("settings.aiCommand")}
          text={server && claudeCodeCommand(server)}
        />
        <Connect
          title="Claude Desktop"
          hint={t("settings.aiClaudeDesktopHint")}
          label={t("settings.aiConfig")}
          text={server && claudeDesktopConfig(server)}
        />
        <Connect
          title={t("settings.aiOther")}
          hint={t("settings.aiOtherHint", { arg: server?.args.join(" ") ?? "--mcp" })}
          label={t("settings.aiProgram")}
          text={server?.command}
        />
      </Section>
      <Button variant="ghost" className="-ml-3 w-fit" onClick={() => go({ view: "mcp" })}>
        {t("settings.aiSeeMcp")}
        <ArrowRight aria-hidden className="size-[14px]" />
      </Button>
    </div>
  );
}

export function Settings({ status }: { status: AppStatus | null }) {
  const { t } = useI18n();
  const { route } = useRoute();
  const [tab, setTab] = useState<Tab>((route.view === "settings" && route.tab) || "general");
  const tabs: { id: Tab; label: string }[] = [
    { id: "general", label: t("settings.tabGeneral") },
    { id: "ai", label: t("settings.tabAi") },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-10 py-10">
      <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em]">{t("settings.title")}</h1>

      <div role="tablist" aria-label={t("settings.title")} className="flex gap-5 border-b border-line">
        {tabs.map((tb) => {
          const active = tab === tb.id;
          return (
            <button
              key={tb.id}
              type="button"
              role="tab"
              id={`settings-tab-${tb.id}`}
              aria-selected={active}
              aria-controls={`settings-panel-${tb.id}`}
              // One stop in the tab order; the arrows move between tabs.
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(tb.id)}
              onKeyDown={(e) => {
                const i = tabs.findIndex((x) => x.id === tb.id);
                const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
                if (to === undefined) return;
                e.preventDefault();
                const next = tabs[(to + tabs.length) % tabs.length];
                setTab(next.id);
                document.getElementById(`settings-tab-${next.id}`)?.focus();
              }}
              className={`-mb-px border-b-2 pb-2.5 text-sm transition-colors ${
                active ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {tb.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" tabIndex={0} id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`} className="pt-2 focus-visible:outline-none">
        {tab === "general" ? <General status={status} /> : <Assistants status={status} />}
      </div>
    </div>
  );
}
