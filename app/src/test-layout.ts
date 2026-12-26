import { vi } from "vitest";

/**
 * Gives jsdom a layout: an element with data-box="left top width height" has that box, and any other one has the box
 * `rest` gives it, or none. The last element in the document at a point is on top there.
 */
export function layout(rest: (el: Element) => [number, number, number, number] | null = () => null) {
  const box = (el: Element) => {
    const [x, y, w, h] = el.getAttribute("data-box")?.split(" ").map(Number) ?? rest(el) ?? [0, 0, 0, 0];
    return new DOMRect(x, y, w, h);
  };
  const rects = vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    return box(this);
  });
  document.elementFromPoint = (x, y) =>
    [...document.querySelectorAll("*")].reverse().find((el) => {
      const r = box(el);
      return !el.closest("[data-label-layer]") && x >= r.left && x < r.right && y >= r.top && y < r.bottom;
    }) ?? null;
  return () => {
    rects.mockRestore();
    delete (document as Partial<Document>).elementFromPoint;
  };
}
