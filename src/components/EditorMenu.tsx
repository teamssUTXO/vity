import { TextSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/react";
import { ClipboardPaste, Copy, ImagePlus, Scissors, Table, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { ContextMenu } from "./ui";

type Point = { x: number; y: number };

/**
 * Where a right click in the note opens its menu, null in a note that cannot change
 * (the system's menu stays, to copy). Made away from the selection, it first moves the
 * caret there, so what the menu puts in goes where the click was.
 */
export function editorMenuAt(editor: Editor, e: MouseEvent): Point | null {
  if (!editor.isEditable) return null;
  const { state, view } = editor;
  const at = view.posAtCoords({ left: e.clientX, top: e.clientY });
  if (at && (at.pos < state.selection.from || at.pos > state.selection.to)) {
    view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(at.pos))));
  }
  return { x: e.clientX, y: e.clientY };
}

/** Puts in the note what the clipboard holds, as Ctrl+V does: text, a page's HTML, an image. */
async function paste(editor: Editor) {
  const data = new DataTransfer();
  for (const item of await navigator.clipboard.read()) {
    for (const type of item.types) {
      const blob = await item.getType(type);
      if (type.startsWith("image/")) data.items.add(new File([blob], `image.${type.slice("image/".length)}`, { type }));
      else data.setData(type, await blob.text());
    }
  }
  editor.view.focus();
  editor.view.dom.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}

/** The note's right click menu: cut, copy and paste, and what a note takes (a table, an image). */
export function EditorMenu({ editor, at, onClose, pickImage }: { editor: Editor; at: Point; onClose: () => void; pickImage: () => void }) {
  const { t } = useI18n();
  const selected = !editor.state.selection.empty;
  // A table in a table could not be written as Markdown.
  const inTable = editor.isActive("table");
  const clipboard = (command: "cut" | "copy") => () => {
    editor.view.focus();
    document.execCommand(command);
  };
  return (
    <ContextMenu
      at={at}
      onClose={onClose}
      items={[
        ...(selected
          ? [
              { label: t("editor.cut"), icon: <Scissors />, hint: "Ctrl+X", onSelect: clipboard("cut") },
              { label: t("editor.copy"), icon: <Copy />, hint: "Ctrl+C", onSelect: clipboard("copy") },
            ]
          : []),
        { label: t("editor.paste"), icon: <ClipboardPaste />, hint: "Ctrl+V", onSelect: () => void paste(editor) },
        ...(inTable
          ? []
          : [
              {
                label: t("page.insertTable"),
                icon: <Table />,
                divided: true,
                onSelect: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
              },
            ]),
        { label: t("page.insertImage"), icon: <ImagePlus />, divided: inTable, onSelect: pickImage },
        ...(inTable
          ? [{ label: t("table.delete"), icon: <Trash2 />, danger: true, divided: true, onSelect: () => editor.chain().focus().deleteTable().run() }]
          : []),
      ]}
    />
  );
}
