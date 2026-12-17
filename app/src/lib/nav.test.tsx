import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { mockClient } from "./mock";
import { scrollerOf, scrollPane, step, useVimKeys, vimTarget } from "./nav";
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

  it("says when the pane has nothing to scroll", () => {
    const $ = html(`<div id="pane"></div>`);
    expect(scrollPane($("#pane"), "down")).toBe(false);
  });
});

describe("useVimKeys", () => {
  function Pane() {
    useVimKeys();
    const loaded = !!useNode("ui:settings", 0).node;
    return (
      <div data-nav-pane data-testid={loaded ? "loaded" : undefined}>
        <div data-testid="scroller" data-nav-scroll tabIndex={-1} />
        <textarea data-testid="box" />
      </div>
    );
  }

  async function setup(client: Client) {
    const r = render(
      <ClientProvider client={client}>
        <Pane />
      </ClientProvider>,
    );
    await r.findByTestId("loaded");
    const scroller = scrollable(r.getByTestId("scroller"));
    return { ...r, scroller, box: r.getByTestId("box") };
  }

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
  });
});
