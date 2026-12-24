import { fileId, placeOf, type DiffFile, type Place } from "./model";

const columnOf = (node: Node | null) => (node instanceof Element ? node : node?.parentElement)?.closest<HTMLElement>("[data-col]")?.dataset.col;

/** The part of an element inside a range that crosses it. */
function clip(range: Range, el: Element): Range {
  const part = document.createRange();
  part.selectNodeContents(el);
  if (el.contains(range.startContainer)) part.setStart(range.startContainer, range.startOffset);
  if (el.contains(range.endContainer)) part.setEnd(range.endContainer, range.endOffset);
  return part;
}

/** How many characters of an element come before a point in it. */
function offsetIn(el: Element, node: Node, offset: number): number {
  const before = document.createRange();
  before.selectNodeContents(el);
  before.setEnd(node, offset);
  return before.toString().length;
}

/** What the selection covers in the diff under root and where its last line is, or null when it is empty or spans several files. */
export function readSelection(root: HTMLElement, files: DiffFile[]): { place: Place; rect: DOMRect } | null {
  const selection = getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const touched = [...root.querySelectorAll<HTMLElement>("[data-code]")].filter((el) => range.intersectsNode(el));
  if (!touched.length) return null;

  const column = columnOf(selection.anchorNode) ?? columnOf(touched[0]);
  const code = touched.filter((el) => columnOf(el) === column);
  while (code.length && !clip(range, code[0]).toString()) code.shift();
  while (code.length && !clip(range, code[code.length - 1]).toString()) code.pop();
  const sections = new Set(code.map((el) => el.closest("section")?.id));
  const file = files.find((f) => sections.has(fileId(f.path)));
  if (sections.size !== 1 || !file) return null;

  const [first, last] = [code[0], code[code.length - 1]];
  const [start, end] = [clip(range, first), clip(range, last)];
  const lines = file.hunks.flatMap((h) => h.lines);
  const place = placeOf(
    file.path,
    code.map((el) => lines[Number(el.dataset.code)]),
    offsetIn(first, start.startContainer, start.startOffset),
    offsetIn(last, end.endContainer, end.endOffset),
  );
  return { place, rect: end.getBoundingClientRect() };
}
