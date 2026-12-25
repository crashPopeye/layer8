import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockClient } from "./mock";
import { enterPane, items, movePane, moveItem, openItem, order, scrollerOf, scrollPane, step, useVimKeys, vimTarget } from "./nav";
import { ClientProvider, useNode } from "./react";
import type { Client } from "./types";

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

/** Gives el a scroll height of 1000 px in a box of 200 px. */
function scrollable(el: HTMLElement) {
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: 1000 });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: 200 });
  return el;
}

function html(markup: string) {
  document.body.innerHTML = markup;
  return (selector: string) => document.querySelector<HTMLElement>(selector)!;
}

const keydown = (init: KeyboardEventInit = {}) => new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true, ...init });

describe("vimTarget", () => {
  const event = (target: HTMLElement, init: KeyboardEventInit = {}) => {
    const e = new KeyboardEvent("keydown", { key: "j", bubbles: true, cancelable: true, ...init });
    let seen = false;
    target.addEventListener("keydown", (ev) => (seen = vimTarget(ev)), { once: true });
    target.dispatchEvent(e);
    return seen;
  };

  it("is true on a plain element", () => {
    const $ = html(`<div id="pane" tabindex="-1"></div>`);
    expect(event($("#pane"))).toBe(true);
  });

  it("is false in a text field", () => {
    const $ = html(`<textarea id="t"></textarea><input id="i" />`);
    expect(event($("#t"))).toBe(false);
    expect(event($("#i"))).toBe(false);
  });

  it("is false while a dialog is open", () => {
    const $ = html(`<div id="pane"></div><div role="dialog" data-state="open"></div>`);
    expect(event($("#pane"))).toBe(false);
  });

  it("is false while composing and once handled", () => {
    const $ = html(`<div id="pane"></div>`);
    expect(event($("#pane"), { isComposing: true })).toBe(false);
    $("#pane").addEventListener("keydown", (e) => e.preventDefault(), { once: true });
    expect(event($("#pane"))).toBe(false);
  });
});

describe("scrollerOf", () => {
  it("picks the marked scroller in sight and skips one under inert", () => {
    const $ = html(`<div id="pane">
      <div inert><div id="kept" data-nav-scroll></div></div>
      <div id="shown" data-nav-scroll></div>
    </div>`);
    expect(scrollerOf($("#pane"))).toBe($("#shown"));
  });

  it("falls back on the first element in sight that scrolls", () => {
    const $ = html(`<div id="pane"><div id="short" style="overflow-y:auto"></div><div id="long" style="overflow-y:auto"></div></div>`);
    scrollable($("#long"));
    expect(scrollerOf($("#pane"))).toBe($("#long"));
  });

  it("finds none in a pane with nothing to scroll", () => {
    const $ = html(`<div id="pane"><p>text</p></div>`);
    expect(scrollerOf($("#pane"))).toBeNull();
  });
});

describe("scrollPane", () => {
  it("scrolls by a step, and to the top and the bottom", () => {
    const $ = html(`<div id="pane"><div id="s" data-nav-scroll></div></div>`);
    const s = scrollable($("#s"));
    expect(scrollPane($("#pane"), "down")).toBe(true);
    expect(s.scrollTop).toBe(step);
    scrollPane($("#pane"), "down");
    scrollPane($("#pane"), "up");
    expect(s.scrollTop).toBe(step);
    scrollPane($("#pane"), "bottom");
    expect(s.scrollTop).toBe(1000);
    scrollPane($("#pane"), "top");
    expect(s.scrollTop).toBe(0);
  });

  it("scrolls by half of the scroller's height", () => {
    const $ = html(`<div id="pane"><div id="s" data-nav-scroll></div></div>`);
    const s = scrollable($("#s"));
    expect(scrollPane($("#pane"), "half-down")).toBe(true);
    scrollPane($("#pane"), "half-down");
    expect(s.scrollTop).toBe(200);
    scrollPane($("#pane"), "half-up");
    expect(s.scrollTop).toBe(100);
  });

  it("says when the pane has nothing to scroll", () => {
    const $ = html(`<div id="pane"></div>`);
    expect(scrollPane($("#pane"), "down")).toBe(false);
  });
});

describe("useVimKeys", () => {
  function Pane({ rows }: { rows?: boolean }) {
    useVimKeys();
    const loaded = !!useNode("ui:settings", 0).node;
    return (
      <div data-nav-pane data-testid={loaded ? "loaded" : undefined}>
        <div data-testid="scroller" data-nav-scroll tabIndex={-1} />
        {rows && <div data-testid="row" data-nav-item tabIndex={-1} />}
        <textarea data-testid="box" />
      </div>
    );
  }

  async function setup(client: Client, rows = false) {
    const r = render(
      <ClientProvider client={client}>
        <Pane rows={rows} />
      </ClientProvider>,
    );
    await r.findByTestId("loaded");
    const scroller = scrollable(r.getByTestId("scroller"));
    return { ...r, scroller, box: r.getByTestId("box") };
  }

  const ctrl = (key: string) => keydown({ key, ctrlKey: true });

  it("scrolls the pane that holds the focus", async () => {
    const { scroller } = await setup(mockClient([], {}));
    scroller.focus();
    const e = keydown();
    scroller.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(scroller.scrollTop).toBe(step);
    scroller.dispatchEvent(keydown({ key: "G" }));
    expect(scroller.scrollTop).toBe(1000);
    scroller.dispatchEvent(keydown({ key: "g" }));
    scroller.dispatchEvent(keydown({ key: "g" }));
    expect(scroller.scrollTop).toBe(0);
  });

  it("leaves j to a text field", async () => {
    const { scroller, box } = await setup(mockClient([], {}));
    box.focus();
    const e = keydown();
    box.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(scroller.scrollTop).toBe(0);
  });

  it("does nothing when the setting is off", async () => {
    const { scroller } = await setup(mockClient([], { vimKeys: false }));
    scroller.focus();
    const e = keydown();
    scroller.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(scroller.scrollTop).toBe(0);
    const half = ctrl("d");
    scroller.dispatchEvent(half);
    expect(half.defaultPrevented).toBe(false);
    expect(scroller.scrollTop).toBe(0);
  });

  it("scrolls half a page with ⌃d and ⌃u", async () => {
    const { scroller } = await setup(mockClient([], {}));
    scroller.focus();
    const e = ctrl("d");
    scroller.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(true);
    expect(scroller.scrollTop).toBe(100);
    scroller.dispatchEvent(ctrl("u"));
    expect(scroller.scrollTop).toBe(0);
  });

  it("leaves ⌃d to a text field", async () => {
    const { scroller, box } = await setup(mockClient([], {}));
    box.focus();
    const e = ctrl("d");
    box.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
    expect(scroller.scrollTop).toBe(0);
  });

  it("leaves ⌃d to a window shortcut on the same key", async () => {
    const { scroller } = await setup(mockClient([], { keys: { "new-task": "⌃D" } }));
    scroller.focus();
    scroller.dispatchEvent(ctrl("d"));
    expect(scroller.scrollTop).toBe(0);
    scroller.dispatchEvent(keydown());
    expect(scroller.scrollTop).toBe(step);
  });

  it("scrolls a pane with rows and keeps the focused row", async () => {
    const { scroller, getByTestId } = await setup(mockClient([], {}), true);
    const row = getByTestId("row");
    row.focus();
    row.dispatchEvent(ctrl("d"));
    expect(scroller.scrollTop).toBe(100);
    expect(document.activeElement).toBe(row);
  });
});

describe("order", () => {
  it("goes left to right, then top to bottom", () => {
    expect(order([{ left: 500, top: 0 }, { left: 0, top: 0 }])).toEqual([1, 0]);
    // A column split in two: same left, two tops.
    expect(order([{ left: 500, top: 300 }, { left: 0, top: 0 }, { left: 500, top: 0 }])).toEqual([1, 2, 0]);
  });

  it("counts lefts 2 px apart as one column", () => {
    expect(order([{ left: 502, top: 300 }, { left: 500, top: 0 }])).toEqual([1, 0]);
  });
});

describe("items", () => {
  it("skips rows under inert", () => {
    const $ = html(`<div id="pane"><div inert><div data-nav-item></div></div><div id="a" data-nav-item></div></div>`);
    expect(items($("#pane"))).toEqual([$("#a")]);
  });
});

describe("moveItem", () => {
  const list = () =>
    html(`<div id="pane">
      <div id="a" data-nav-item tabindex="-1"></div>
      <div id="b" data-nav-item tabindex="-1" aria-selected="true"></div>
      <div id="c" data-nav-item tabindex="-1"></div>
    </div>`);

  it("starts at the selected row when no row has the focus", () => {
    const $ = list();
    expect(moveItem($("#pane"), "down")).toBe(true);
    expect(document.activeElement).toBe($("#b"));
    moveItem($("#pane"), "down");
    expect(document.activeElement).toBe($("#c"));
  });

  it("stays at the last row", () => {
    const $ = list();
    $("#c").focus();
    expect(moveItem($("#pane"), "down")).toBe(false);
    expect(document.activeElement).toBe($("#c"));
  });

  it("goes to the first and the last row", () => {
    const $ = list();
    $("#b").focus();
    moveItem($("#pane"), "top");
    expect(document.activeElement).toBe($("#a"));
    moveItem($("#pane"), "up");
    expect(document.activeElement).toBe($("#a"));
    moveItem($("#pane"), "bottom");
    expect(document.activeElement).toBe($("#c"));
  });
});

describe("openItem", () => {
  const clicks = (el: HTMLElement) => {
    let n = 0;
    el.addEventListener("click", () => n++);
    return () => n;
  };

  it("clicks a row that is not selected", () => {
    const $ = html(`<div id="row" data-nav-item tabindex="-1"></div>`);
    const n = clicks($("#row"));
    expect(openItem($("#row"))).toBe(true);
    expect(n()).toBe(1);
  });

  it("leaves a selected row, and a button that ⏎ already clicks", () => {
    const $ = html(`<div id="sel" data-nav-item aria-selected="true"></div><button id="btn" data-nav-item></button>
      <div id="row" data-nav-item><button id="inner"></button></div>`);
    const counts = [clicks($("#sel")), clicks($("#btn")), clicks($("#row"))];
    expect(openItem($("#sel"))).toBe(false);
    expect(openItem($("#btn"))).toBe(false);
    expect(openItem($("#inner"))).toBe(false);
    expect(counts.map((n) => n())).toEqual([0, 0, 0]);
  });
});

describe("movePane", () => {
  /** Gives el a box of 200 × 400 px at left. */
  const at = (el: HTMLElement, left: number) => {
    el.getBoundingClientRect = () => ({ left, top: 0, width: 200, height: 400, right: left + 200, bottom: 400, x: left, y: 0, toJSON() {} });
    return el;
  };

  it("moves the focus to the pane on the right and back, and stops at the first pane", () => {
    // In document order the right pane comes first: the order is the screen's.
    const $ = html(`<div id="right" data-nav-pane><div id="s" data-nav-scroll tabindex="-1"></div></div>
      <div id="left" data-nav-pane>
        <div id="a" data-nav-item tabindex="-1"></div><div id="b" data-nav-item tabindex="-1"></div>
      </div>`);
    at($("#right"), 300);
    at($("#left"), 0);
    $("#b").focus();
    expect(movePane("right")).toBe(true);
    expect(document.activeElement).toBe($("#s"));
    expect(movePane("right")).toBe(false);
    expect(movePane("left")).toBe(true);
    // Back on the row it left.
    expect(document.activeElement).toBe($("#b"));
    expect(movePane("left")).toBe(false);
    expect(document.activeElement).toBe($("#b"));
  });

  it("skips a pane with no size, and focuses a pane with nothing in it", () => {
    const $ = html(`<div id="left" data-nav-pane><div id="a" data-nav-item tabindex="-1"></div></div>
      <div id="hidden" data-nav-pane></div><div id="right" data-nav-pane></div>`);
    at($("#left"), 0);
    at($("#right"), 300);
    $("#a").focus();
    expect(movePane("right")).toBe(true);
    expect(document.activeElement).toBe($("#right"));
  });
});

describe("enterPane", () => {
  it("focuses the selected row before the first one", () => {
    const $ = html(`<div id="pane"><div id="a" data-nav-item></div><div id="b" data-nav-item aria-selected="true"></div></div>`);
    enterPane($("#pane"));
    expect(document.activeElement).toBe($("#b"));
  });

  it("does not focus a text field that scrolls", () => {
    const $ = html(`<div id="pane"><textarea id="t" style="overflow-y:auto"></textarea></div>`);
    scrollable($("#t"));
    enterPane($("#pane"));
    expect(document.activeElement).toBe($("#pane"));
  });
});
