import { useEffect, useReducer, useState, type CSSProperties, type RefObject } from "react";
import type { Editor } from "@tiptap/react";
import { ArrowDownToLine, ArrowLeftToLine, ArrowRightToLine, ArrowUpToLine, Copy, Eraser, GripHorizontal, GripVertical, Plus, Trash2 } from "lucide-react";
import { useI18n } from "../i18n";
import { addLine, editLine, selectLine, type Axis, type LineEdit } from "../lib/tableEdit";
import { Menu } from "./ui";

/** The cell under the pointer: its table, its row and its column. */
type Hover = { table: HTMLTableElement; row: number; col: number };

/** How far from its table the pointer may go (to a handle) before the handles go. */
const REACH = 24;

function near(table: HTMLTableElement, e: PointerEvent) {
  const r = table.getBoundingClientRect();
  return e.clientX > r.left - REACH && e.clientX < r.right + REACH && e.clientY > r.top - REACH && e.clientY < r.bottom + REACH;
}

const bar = "absolute grid place-items-center rounded-[4px] bg-soft text-muted transition-colors hover:bg-soft-2 hover:text-ink [&>svg]:size-3";

/**
 * Over the table under the pointer: a bar along its bottom and one along its right side
 * add a row and a column; the grips of the cell's column (on its top edge) and of its
 * row (on its left edge) select it and open what can be done to it. They leave the
 * caret where it was, and never cover the line above the table.
 */
export function TableHandles({ editor, box }: { editor: Editor; box: RefObject<HTMLElement | null> }) {
  const { t } = useI18n();
  const [hover, setHover] = useState<Hover | null>(null);
  // While a grip's menu is open, the handles stay where they are.
  const [open, setOpen] = useState<Axis | null>(null);
  const [, redraw] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    if (open) return;
    const move = (e: PointerEvent) => {
      const target = e.target instanceof Element ? e.target : null;
      const cell = target?.closest("td, th");
      if (cell instanceof HTMLTableCellElement && editor.isEditable && editor.view.dom.contains(cell)) {
        const table = cell.closest("table")!;
        const row = (cell.parentElement as HTMLTableRowElement).rowIndex;
        setHover((h) => (h?.table === table && h.row === row && h.col === cell.cellIndex ? h : { table, row, col: cell.cellIndex }));
      } else if (!target?.closest("[data-table-handles]")) {
        setHover((h) => (h && h.table.isConnected && near(h.table, e) ? h : null));
      }
    };
    document.addEventListener("pointermove", move);
    return () => document.removeEventListener("pointermove", move);
  }, [editor, open]);

  // The table changes size as it is written in, and with the window.
  useEffect(() => {
    if (!hover) return;
    editor.on("update", redraw);
    window.addEventListener("resize", redraw);
    return () => {
      editor.off("update", redraw);
      window.removeEventListener("resize", redraw);
    };
  }, [editor, hover]);

  const table = hover?.table;
  if (!hover || !table?.isConnected || !table.rows.length || !box.current) return null;
  const origin = box.current.getBoundingClientRect();
  const x = (v: number) => v - origin.left;
  const y = (v: number) => v - origin.top;
  const whole = table.getBoundingClientRect();
  // A table wider than the note scrolls in its box: the handles stay on what shows.
  const right = Math.min(whole.right, table.parentElement!.getBoundingClientRect().right);
  const rowCells = table.rows[Math.min(hover.row, table.rows.length - 1)].cells;
  const headCells = table.rows[0].cells;
  const colHead = headCells[Math.min(hover.col, headCells.length - 1)];
  const row = rowCells[0].parentElement!.getBoundingClientRect();
  const col = colHead.getBoundingClientRect();

  const items = (axis: Axis, cell: HTMLTableCellElement) => {
    const run = (edit: LineEdit) => () => {
      editLine(editor.view, cell, axis, edit);
      setOpen(null);
      setHover(null);
    };
    const column = axis === "col";
    return [
      { label: t(column ? "table.insertLeft" : "table.insertAbove"), icon: column ? <ArrowLeftToLine /> : <ArrowUpToLine />, onSelect: run("before") },
      { label: t(column ? "table.insertRight" : "table.insertBelow"), icon: column ? <ArrowRightToLine /> : <ArrowDownToLine />, onSelect: run("after") },
      { label: t("table.duplicate"), icon: <Copy />, onSelect: run("duplicate") },
      { label: t("table.clear"), icon: <Eraser />, onSelect: run("clear") },
      { label: t("table.deleteLine"), icon: <Trash2 />, danger: true, onSelect: run("delete") },
    ];
  };

  const grip = (axis: Axis, cell: HTMLTableCellElement, at: CSSProperties) => {
    const label = t(axis === "col" ? "table.columnActions" : "table.rowActions");
    return (
      <div className="absolute z-10" style={at}>
        <Menu
          align="left"
          onOpenChange={(o) => setOpen((now) => (o ? axis : now === axis ? null : now))}
          trigger={(p) => (
            <button
              type="button"
              aria-label={label}
              title={label}
              aria-haspopup="menu"
              aria-expanded={p["aria-expanded"]}
              data-table-grip={axis}
              onClick={() => {
                if (!p["aria-expanded"]) selectLine(editor.view, cell, axis);
                p.onClick();
              }}
              className={`grid place-items-center rounded-[4px] border border-line bg-white text-muted shadow-[0_1px_2px_rgba(0,0,0,0.06)] transition-colors hover:bg-soft hover:text-ink aria-expanded:bg-soft aria-expanded:text-ink [&>svg]:size-3 ${
                axis === "col" ? "h-3.5 w-5" : "h-5 w-3.5"
              }`}
            >
              {axis === "col" ? <GripHorizontal /> : <GripVertical />}
            </button>
          )}
          items={items(axis, cell)}
        />
      </div>
    );
  };

  return (
    <div data-table-handles className="chrome" onMouseDown={(e) => e.preventDefault()}>
      {open && (
        <div
          aria-hidden
          data-table-line={open}
          className="pointer-events-none absolute rounded-[2px] ring-2 ring-ink/70"
          style={
            open === "col"
              ? { left: x(col.left), top: y(whole.top), width: col.width, height: whole.height }
              : { left: x(whole.left), top: y(row.top), width: right - whole.left, height: row.height }
          }
        />
      )}
      {grip("col", colHead, { left: x(col.left + col.width / 2) - 10, top: y(whole.top) - 7 })}
      {grip("row", rowCells[0], { left: x(whole.left) - 7, top: y(row.top + row.height / 2) - 10 })}
      <button
        type="button"
        aria-label={t("table.addRow")}
        title={t("table.addRow")}
        data-table-add="row"
        onClick={() => addLine(editor.view, table, "row")}
        style={{ left: x(whole.left), top: y(whole.bottom) + 2, width: right - whole.left }}
        className={`${bar} h-3`}
      >
        <Plus />
      </button>
      <button
        type="button"
        aria-label={t("table.addColumn")}
        title={t("table.addColumn")}
        data-table-add="col"
        onClick={() => addLine(editor.view, table, "col")}
        style={{ left: x(right) + 2, top: y(whole.top), height: whole.height }}
        className={`${bar} w-3`}
      >
        <Plus />
      </button>
    </div>
  );
}
