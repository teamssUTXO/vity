import type { RefObject } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { IconButton } from "./ui";

/** Where the table holding the caret starts, from the top left of `box`; null out of a table. */
function tableAt(editor: Editor, box: HTMLElement | null) {
  if (!box || !editor.isEditable || !editor.isActive("table")) return null;
  const at = editor.view.domAtPos(editor.state.selection.from).node;
  const table = (at instanceof Element ? at : at.parentElement)?.closest(".tableWrapper, table");
  if (!table) return null;
  const t = table.getBoundingClientRect();
  const b = box.getBoundingClientRect();
  return { top: t.top - b.top, left: t.left - b.left };
}

/** Over the table being written in: a row or a column more or less, or no table. */
export function TableBar({ editor, box }: { editor: Editor; box: RefObject<HTMLElement | null> }) {
  const { t } = useI18n();
  const at = useEditorState({
    editor,
    selector: ({ editor }) => tableAt(editor, box.current),
    equalityFn: (a, b) => a?.top === b?.top && a?.left === b?.left,
  });
  if (!at) return null;
  const run = (command: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) => command(editor.chain().focus()).run();
  const group = "flex items-center gap-0.5 pl-1.5 text-[12px] text-muted";
  return (
    <div
      role="toolbar"
      aria-label={t("table.bar")}
      data-table-bar
      // Clicked, it leaves the caret where it is.
      onMouseDown={(e) => e.preventDefault()}
      style={{ top: at.top, left: at.left }}
      className="chrome absolute z-10 flex -translate-y-full items-center gap-1 rounded-lg border border-line bg-white p-0.5 shadow-sm"
    >
      <span className={group}>
        {t("table.row")}
        <IconButton label={t("table.addRow")} onClick={() => run((c) => c.addRowAfter())}>
          <Plus />
        </IconButton>
        <IconButton label={t("table.deleteRow")} onClick={() => run((c) => c.deleteRow())}>
          <Minus />
        </IconButton>
      </span>
      <span aria-hidden className="h-4 w-px bg-line" />
      <span className={group}>
        {t("table.column")}
        <IconButton label={t("table.addColumn")} onClick={() => run((c) => c.addColumnAfter())}>
          <Plus />
        </IconButton>
        <IconButton label={t("table.deleteColumn")} onClick={() => run((c) => c.deleteColumn())}>
          <Minus />
        </IconButton>
      </span>
      <span aria-hidden className="h-4 w-px bg-line" />
      <IconButton label={t("table.delete")} tone="danger" onClick={() => run((c) => c.deleteTable())}>
        <Trash2 />
      </IconButton>
    </div>
  );
}
