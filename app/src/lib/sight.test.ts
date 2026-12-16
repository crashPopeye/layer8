import { afterEach, expect, it, vi } from "vitest";
import { inSight, whenInSight } from "./sight";

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

it("tells an element in sight from one in a hidden tab, a kept view or out of the page", () => {
  const tab = document.createElement("div");
  const el = document.createElement("textarea");
  tab.append(el);
  expect(inSight(el)).toBe(false);
  document.body.append(tab);
  expect(inSight(el)).toBe(true);
  tab.style.visibility = "hidden";
  expect(inSight(el)).toBe(false);
  tab.style.visibility = "";
  tab.setAttribute("inert", "");
  expect(inSight(el)).toBe(false);
});

it("runs once an element comes in sight, a few frames late at most", () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  const tab = document.createElement("div");
  tab.style.visibility = "hidden";
  const el = document.createElement("textarea");
  tab.append(el);
  document.body.append(tab);
  const fn = vi.fn();

  whenInSight(el, fn);
  frames.shift()!(0);
  expect(fn).not.toHaveBeenCalled();
  tab.style.visibility = "";
  frames.shift()!(0);
  expect(fn).toHaveBeenCalledTimes(1);
  expect(frames).toHaveLength(0);
});

it("gives up on an element that stays out of sight", () => {
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => frames.push(cb));
  const tab = document.createElement("div");
  tab.setAttribute("inert", "");
  tab.append(document.createElement("textarea"));
  document.body.append(tab);
  const fn = vi.fn();

  whenInSight(tab.firstElementChild, fn, 3);
  while (frames.length) frames.shift()!(0);

  expect(fn).not.toHaveBeenCalled();
});
