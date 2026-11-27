import { useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { isTauri } from "@tauri-apps/api/core";
import { ChevronDown, FolderOpen } from "lucide-react";
import { Button, Menu, Switch } from "../components/ui";
import { LOCALES, useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { api, type AppStatus } from "../lib/api";
import { FOCUS_POSITIONS, focus, type FocusPosition } from "../lib/focus";
import { notes } from "../lib/notes";
import { COVER_HIDDEN, useStoredFlag } from "../lib/prefs";
import { useBump } from "../lib/data";
import { todayIso } from "../lib/dates";
import { McpTools } from "./Mcp";

type Tab = "general" | "ai";

/** Small heading above a group of rows. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2.5">
      <h2 className="text-[13px] font-medium text-muted">{title}</h2>
      <div className="divide-y divide-line rounded-2xl border border-line">{children}</div>
    </section>
  );
}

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
    notes.carryOverEnabled().then(setEnabled).catch(() => setEnabled(null));
  }, []);
  const change = async (v: boolean) => {
    setEnabled(v);
    try {
      setEnabled(await notes.setCarryOver(v));
      // Turning it on applies right away rather than on the next start.
      if (v && (await notes.carryOver(todayIso())) > 0) bump();
    } catch {
      setEnabled(!v);
    }
  };
  return [enabled, change] as const;
}

function useStartPopup() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    focus.popupEnabled().then(setEnabled).catch(() => setEnabled(null));
  }, []);
  const change = async (v: boolean) => {
    setEnabled(v);
    try {
      setEnabled(await focus.setPopup(v));
    } catch {
      setEnabled(!v);
    }
  };
  return [enabled, change] as const;
}

function useFocusPosition() {
  const [value, setValue] = useState<FocusPosition | null>(null);
  useEffect(() => {
    focus.position().then(setValue).catch(() => setValue(null));
  }, []);
  const change = async (v: FocusPosition) => {
    const before = value;
    setValue(v);
    try {
      setValue(await focus.setPosition(v));
    } catch {
      setValue(before);
    }
  };
  return [value, change] as const;
}

const POSITION_LABEL: Record<FocusPosition, MessageKey> = {
  "top-center": "settings.posTopCenter",
  "top-left": "settings.posTopLeft",
  "top-right": "settings.posTopRight",
  "bottom-left": "settings.posBottomLeft",
  "bottom-right": "settings.posBottomRight",
};

function PositionSelect({ labelId }: { labelId: string }) {
  const { t } = useI18n();
  const [position, setPosition] = useFocusPosition();
  return (
    <Menu
      trigger={(p) => (
        <Button {...p} aria-labelledby={labelId} aria-haspopup="menu" disabled={!position} className="min-w-[132px] justify-between" data-focus-position>
          <span>{position ? t(POSITION_LABEL[position]) : "…"}</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted" />
        </Button>
      )}
      items={FOCUS_POSITIONS.map((v) => ({
        label: t(POSITION_LABEL[v]),
        checked: v === position,
        onSelect: () => void setPosition(v),
      }))}
    />
  );
}

function General({ status }: { status: AppStatus | null }) {
  const { t, shortcut } = useI18n();
  const [autostart, setAutostart] = useAutostart();
  const [folderError, setFolderError] = useState<string | null>(null);
  const [coverHidden, setCoverHidden] = useStoredFlag(COVER_HIDDEN);
  const [carryOver, setCarryOver] = useCarryOver();
  const [startPopup, setStartPopup] = useStartPopup();
  const hotkey = status?.hotkey;

  return (
    <div className="flex flex-col gap-8">
      <Section title={t("settings.sectionGeneral")}>
        <Row
          label={t("settings.language")}
          hint={t("settings.languageHint")}
          control={({ labelId }) => <LanguageSelect labelId={labelId} />}
        />
        <Row
          label={t("settings.cover")}
          hint={t("settings.coverHint")}
          control={({ labelId, hintId }) => (
            <Switch
              checked={!coverHidden}
              onChange={(v) => setCoverHidden(!v)}
              aria-labelledby={labelId}
              aria-describedby={hintId}
            />
          )}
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
          control={() => <kbd className="text-[13px]">{shortcut(hotkey?.shortcut ?? "Alt+Space")}</kbd>}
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

export function Settings({ status }: { status: AppStatus | null }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("general");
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
              onClick={() => setTab(tb.id)}
              className={`-mb-px border-b-2 pb-2.5 text-sm transition-colors ${
                active ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {tb.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`} className="pt-2">
        {tab === "general" ? <General status={status} /> : <McpTools />}
      </div>
    </div>
  );
}
