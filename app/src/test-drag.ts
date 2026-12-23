import { fireEvent } from "@testing-library/react";

/** Drags from with the pointer onto to, above its middle when clientY is negative, below it otherwise. */
export function drag(from: Element, to: Element, clientY: number) {
  const elementFromPoint = document.elementFromPoint;
  const box = Element.prototype.getBoundingClientRect;
  document.elementFromPoint = () => to;
  Element.prototype.getBoundingClientRect = () => ({ left: 0, right: 100, top: -10, bottom: 10, width: 100, height: 20, x: 0, y: -10, toJSON: () => ({}) });
  try {
    fireEvent.pointerDown(from, { button: 0, clientX: 0, clientY: 100, pointerId: 1 });
    fireEvent.pointerMove(document, { clientX: 10, clientY, pointerId: 1 });
    fireEvent.pointerUp(document, { clientX: 10, clientY, pointerId: 1 });
  } finally {
    document.elementFromPoint = elementFromPoint;
    Element.prototype.getBoundingClientRect = box;
  }
}
