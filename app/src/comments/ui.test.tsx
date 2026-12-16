import { cleanup, fireEvent, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useCShortcut } from "./ui";

afterEach(cleanup);

it("leaves C to a view in sight: hidden tabs and kept views stay mounted", () => {
  const view = document.createElement("div");
  document.body.append(view);
  const onC = vi.fn();
  renderHook(() => useCShortcut(true, onC, { current: view }));

  view.style.visibility = "hidden";
  fireEvent.keyDown(document, { key: "c" });
  expect(onC).not.toHaveBeenCalled();

  view.style.visibility = "";
  view.setAttribute("inert", "");
  fireEvent.keyDown(document, { key: "c" });
  expect(onC).not.toHaveBeenCalled();

  view.removeAttribute("inert");
  fireEvent.keyDown(document, { key: "c" });
  expect(onC).toHaveBeenCalledTimes(1);
  view.remove();
});
