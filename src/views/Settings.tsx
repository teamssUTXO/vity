import { LOCALES, useI18n } from "../i18n";
import { PageHeader } from "./PageHeader";

export function Settings() {
  const { t, locale, setLocale } = useI18n();
  return (
    <div className="mx-auto flex w-full max-w-[680px] flex-col gap-8 px-10 py-10">
      <PageHeader title={t("settings.title")} />

      <section className="rounded-xl border border-line px-5 py-2">
        <div className="grid grid-cols-[180px_minmax(0,1fr)] items-center gap-4 py-3">
          <div className="flex flex-col gap-0.5">
            <span id="language-label">{t("settings.language")}</span>
            <span className="text-[13px] text-muted">{t("settings.languageHint")}</span>
          </div>
          <div
            role="radiogroup"
            aria-labelledby="language-label"
            className="flex w-fit gap-0.5 justify-self-end rounded-lg bg-soft p-0.5"
          >
            {LOCALES.map((l) => {
              const active = l.code === locale;
              return (
                <button
                  key={l.code}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  lang={l.code}
                  onClick={() => setLocale(l.code)}
                  className={`rounded-md px-3 py-1 text-[13px] transition-colors ${
                    active ? "bg-white text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]" : "text-muted hover:text-ink"
                  }`}
                >
                  {l.label}
                </button>
              );
            })}
          </div>
        </div>
      </section>
    </div>
  );
}
