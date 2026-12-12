import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { Button, ConfirmDialog, IconButton, PageIcon } from "../components/ui";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, type PageSummary } from "../lib/notes";
import { useRoute } from "../lib/route";
import { PageHeader } from "./PageHeader";

export function TrashView() {
  const { t, ago } = useI18n();
  const bump = useBump();
  const { go } = useRoute();
  const { data: pages } = useData(notes.trash, []);
  const { data: days } = useData(notes.trashDays, []);
  const [confirm, setConfirm] = useState<PageSummary | "all" | null>(null);

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-6 px-10 py-10">
      <div className="flex items-end justify-between gap-4">
        <PageHeader title={t("nav.trash")}>{days ? t("trash.hintDays", { n: days }) : t("trash.hint")}</PageHeader>
        {pages && pages.length > 0 && (
          <Button variant="danger" data-trash-empty onClick={() => setConfirm("all")}>
            <Trash2 aria-hidden className="size-[14px]" />
            {t("trash.emptyAll")}
          </Button>
        )}
      </div>

      {pages && pages.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-line px-6 py-14 text-center text-muted">
          {t("trash.empty")}
        </p>
      ) : (
        <ul className="-mx-3 flex flex-col">
          {pages?.map((p) => {
            const title = p.title || t("common.untitled");
            return (
              <li key={p.id} className="group flex items-center gap-3 rounded-xl px-3 py-2.5 hover:bg-soft">
                {/* It opens to be read, with a word on where it is. */}
                <button
                  type="button"
                  data-trash-open={p.id}
                  onClick={() => go({ view: "page", id: p.id, place: p.space_id ?? "inbox" })}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  <PageIcon className="text-muted" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className={`truncate ${p.title ? "" : "text-muted"}`}>{title}</span>
                    {p.deleted_at && (
                      <span className="text-xs text-muted">{t("trash.deletedAgo", { ago: ago(p.deleted_at) })}</span>
                    )}
                  </span>
                </button>
                <Button
                  variant="ghost"
                  onClick={async () => {
                    await notes.restorePage(p.id);
                    bump();
                  }}
                >
                  <RotateCcw aria-hidden className="size-[14px]" />
                  {t("common.restore")}
                </Button>
                <IconButton label={t("trash.deleteForever")} tone="danger" data-trash-delete={p.id} onClick={() => setConfirm(p)}>
                  <Trash2 />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}

      {confirm && (
        <ConfirmDialog
          title={
            confirm === "all"
              ? t("trash.emptyTitle")
              : t("trash.deleteTitle", { title: confirm.title || t("common.untitled") })
          }
          body={confirm === "all" ? t("trash.emptyBody") : t("trash.deleteBody")}
          confirmLabel={confirm === "all" ? t("trash.emptyAll") : t("trash.deleteForever")}
          onClose={() => setConfirm(null)}
          onConfirm={async () => {
            await notes.purge(confirm === "all" ? null : confirm.id);
            bump();
          }}
        />
      )}
    </div>
  );
}
