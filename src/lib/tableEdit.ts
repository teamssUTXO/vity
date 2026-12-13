import { Slice, type NodeType } from "@tiptap/pm/model";
import { TextSelection, type Transaction } from "@tiptap/pm/state";
import { addColumn, addRow, CellSelection, cellAround, removeColumn, removeRow, TableMap, tableNodeTypes, type TableRect } from "@tiptap/pm/tables";
import type { EditorView } from "@tiptap/pm/view";

/** A table's rows or its columns. */
export type Axis = "row" | "col";
/** What a row's or a column's menu does to it. */
export type LineEdit = "before" | "after" | "duplicate" | "clear" | "delete";

/** The table a cell shown in the page belongs to, and that cell's row and column. */
function tableOf(view: EditorView, cell: HTMLTableCellElement) {
  const $cell = cellAround(view.state.doc.resolve(view.posAtDOM(cell, 0)))!;
  const table = $cell.node(-1);
  const map = TableMap.get(table);
  const tableStart = $cell.start(-1);
  const at = map.findCell($cell.pos - tableStart);
  const rect: TableRect = { map, table, tableStart, left: 0, top: 0, right: map.width, bottom: map.height };
  return { $cell, rect, row: at.top, col: at.left };
}

/** Where each cell of a row or a column starts, last first: editing one leaves the others' places. */
function cellsOf(tr: Transaction, tableStart: number, axis: Axis, index: number) {
  const map = TableMap.get(tr.doc.nodeAt(tableStart - 1)!);
  const count = axis === "row" ? map.width : map.height;
  return Array.from({ length: count }, (_, i) => tableStart + map.map[axis === "row" ? index * map.width + i : i * map.width + index]).reverse();
}

/** The caret at the start of a cell of the table, its row and column kept inside it. */
function caretIn(tr: Transaction, tableStart: number, row: number, col: number) {
  const map = TableMap.get(tr.doc.nodeAt(tableStart - 1)!);
  const at = tableStart + map.map[Math.min(row, map.height - 1) * map.width + Math.min(col, map.width - 1)];
  return tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
}

/** Markdown makes a table's first row its header, and no other: kept so once rows came or went. */
function keepHeader(tr: Transaction, tableStart: number, types: Record<"cell" | "header_cell", NodeType>) {
  tr.doc.nodeAt(tableStart - 1)!.forEach((row, rowOffset, r) =>
    row.forEach((cell, offset) => {
      const type = r === 0 ? types.header_cell : types.cell;
      if (cell.type !== type) tr.setNodeMarkup(tableStart + rowOffset + 1 + offset, type, cell.attrs);
    }),
  );
}

/** Selects the whole row or column of a cell. */
export function selectLine(view: EditorView, cell: HTMLTableCellElement, axis: Axis) {
  const { $cell } = tableOf(view, cell);
  view.dispatch(view.state.tr.setSelection(axis === "row" ? CellSelection.rowSelection($cell) : CellSelection.colSelection($cell)));
}

/** A row or a column more at the end of the table, with the caret in its first cell. */
export function addLine(view: EditorView, table: HTMLTableElement, axis: Axis) {
  const { rect } = tableOf(view, table.rows[0].cells[0]);
  const { map, tableStart } = rect;
  const tr = axis === "row" ? addRow(view.state.tr, rect, map.height) : addColumn(view.state.tr, rect, map.width);
  view.dispatch(caretIn(tr, tableStart, axis === "row" ? map.height : 0, axis === "row" ? 0 : map.width).scrollIntoView());
  view.focus();
}

/**
 * Changes the row or the column of a cell, then leaves the caret where writing goes
 * on: in the first cell of the new line, of the copy, of the line cleared. The last
 * row or column of a table takes the table with it.
 */
export function editLine(view: EditorView, cell: HTMLTableCellElement, axis: Axis, edit: LineEdit) {
  const { rect, row, col } = tableOf(view, cell);
  const { map, table, tableStart } = rect;
  const types = tableNodeTypes(view.state.schema);
  const index = axis === "row" ? row : col;
  const length = axis === "row" ? map.height : map.width;
  const tr = view.state.tr;
  if (edit === "delete" && length === 1) {
    tr.delete(tableStart - 1, tableStart - 1 + table.nodeSize);
    view.dispatch(tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(tableStart - 1, tr.doc.content.size)))).scrollIntoView());
    view.focus();
    return;
  }
  const add = (at: number) => (axis === "row" ? addRow(tr, rect, at) : addColumn(tr, rect, at));
  let caret = index;
  if (edit === "before") add(index);
  if (edit === "after") add(++caret);
  if (edit === "duplicate") {
    add(++caret);
    const sources = cellsOf(tr, tableStart, axis, index);
    cellsOf(tr, tableStart, axis, caret).forEach((at, i) => tr.replaceWith(at, at + tr.doc.nodeAt(at)!.nodeSize, tr.doc.nodeAt(sources[i])!));
  }
  if (edit === "clear") {
    const empty = new Slice(types.cell.createAndFill()!.content, 0, 0);
    for (const at of cellsOf(tr, tableStart, axis, index)) tr.replace(at + 1, at + tr.doc.nodeAt(at)!.nodeSize - 1, empty);
  }
  if (edit === "delete") {
    if (axis === "row") removeRow(tr, rect, index);
    else removeColumn(tr, rect, index);
    caret = Math.min(index, length - 2);
  }
  if (axis === "row" && table.child(0).firstChild?.type === types.header_cell) keepHeader(tr, tableStart, types);
  view.dispatch(caretIn(tr, tableStart, axis === "row" ? caret : 0, axis === "row" ? 0 : caret).scrollIntoView());
  view.focus();
}
