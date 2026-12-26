import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { layout } from "@/test-layout";
import { copyable, copyText, find, press, spot, type Spot } from "./label-targets";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

let restore = () => {};
beforeEach(() => {
  restore = layout();
});
afterEach(() => {
  cleanup();
  restore();
  document.body.innerHTML = "";
});

function html(markup: string) {
  document.body.innerHTML = markup;
  return (selector: string) => document.querySelector<HTMLElement>(selector)!;
}

const found = () => find("press").map((t) => t.el.id);

describe("find", () => {
  it("finds controls, rows and fields in document order, and nothing else", () => {
    html(`<button id="button" data-box="0 0 50 20"></button>
      <p id="text" data-box="0 20 50 20"></p>
      <a id="link" href="#" data-box="0 40 50 20"></a>
      <div id="row" data-nav-item data-box="0 60 50 20"><button id="chevron" data-box="0 60 10 20"></button></div>
      <details><summary id="summary" data-box="0 80 50 20"></summary></details>
      <textarea id="field" data-box="0 100 50 20"></textarea>
      <div id="radio-item" role="menuitemradio" data-box="0 120 50 20"></div>`);
    expect(found()).toEqual(["button", "link", "row", "chevron", "summary", "field", "radio-item"]);
  });

  it("leaves out what is covered, off screen, tiny, inert, invisible or disabled", () => {
    html(`<button id="ok" data-box="0 0 50 20"></button>
      <button id="covered" data-box="100 0 50 20"></button><div data-box="100 0 50 20"></div>
      <button id="off" data-box="0 5000 50 20"></button>
      <input id="tiny" data-box="0 40 1 1" />
      <div inert><button id="inert" data-box="0 60 50 20"></button></div>
      <button id="invisible" style="visibility:hidden" data-box="0 80 50 20"></button>
      <button id="disabled" disabled data-box="0 100 50 20"></button>
      <div id="aria" role="button" aria-disabled="true" data-box="0 120 50 20"></div>`);
    expect(found()).toEqual(["ok"]);
  });

  it("keeps a target of which only a corner shows, and gives that corner", () => {
    html(`<button id="b" data-box="0 0 100 100"></button><div data-box="0 0 90 100"></div><div data-box="0 10 100 90"></div>`);
    expect(find("press").map(spot)).toEqual([{ left: 0, top: 0, x: 98, y: 2 }]);
  });

  it("cuts a target at the ancestors that clip it", () => {
    html(`<div style="overflow:auto;position:static" data-box="0 100 200 100">
      <button id="above" data-box="0 50 50 20"></button>
      <button id="partly" data-box="0 60 50 100"></button>
      <button id="fixed" style="position:fixed" data-box="0 10 50 20"></button>
      <button id="absolute" style="position:absolute" data-box="0 30 50 10"></button>
    </div>`);
    expect(found()).toEqual(["partly", "fixed", "absolute"]);
    expect(spot(find("press")[0])).toEqual({ left: 0, top: 100, x: 25, y: 130 });
  });

  it("looks only in the open dialog or menu that is last", () => {
    html(`<button id="page" data-box="0 0 50 20"></button>
      <div role="dialog" data-state="open"><button id="dialog" data-box="0 20 50 20"></button></div>
      <div role="menu" data-state="open"><button id="menu" data-box="0 40 50 20"></button></div>
      <div role="menu" data-state="closed"><button id="closed" data-box="0 60 50 20"></button></div>`);
    expect(found()).toEqual(["menu"]);
  });

  it("gives a dockview tab one target, and a terminal none", () => {
    html(`<div class="dv-tab" role="tab" id="outer" data-box="0 0 50 20"><div role="tab" id="inner" data-box="0 0 50 20"></div></div>
      <div class="xterm"><textarea id="terminal" data-box="0 40 50 20"></textarea></div>`);
    expect(found()).toEqual(["inner"]);
  });
});

it("has no spot once the target is gone", () => {
  const $ = html(`<button id="b" data-box="0 0 50 20"></button>`);
  const [t] = find("press");
  $("#b").remove();
  expect(spot(t)).toBeNull();
});

describe("press", () => {
  const at: Spot = { left: 0, top: 0, x: 5, y: 6 };
  const types = ["pointerdown", "mousedown", "focusin", "pointerup", "mouseup", "click"];
  let seen: string[] = [];
  const log = (e: Event) => seen.push(e.type);
  beforeEach(() => {
    seen = [];
    types.forEach((t) => document.addEventListener(t, log));
  });
  afterEach(() => types.forEach((t) => document.removeEventListener(t, log)));

  it("does what a mouse does, in its order and at the spot", () => {
    const $ = html(`<button id="b"></button>`);
    const down = vi.fn();
    $("#b").addEventListener("pointerdown", (e) => down(e.button, e.pointerType, e.clientX, e.clientY));
    press($("#b"), at);
    expect(seen).toEqual(types);
    expect(down).toHaveBeenCalledWith(0, "mouse", 5, 6);
    expect(document.activeElement).toBe($("#b"));
  });

  it("sends no mouse press and keeps the focus after a prevented pointerdown", () => {
    const $ = html(`<input id="i" /><button id="b"></button>`);
    $("#i").focus();
    seen = [];
    $("#b").addEventListener("pointerdown", (e) => e.preventDefault());
    press($("#b"), at);
    expect(seen).toEqual(["pointerdown", "pointerup", "click"]);
    expect(document.activeElement).toBe($("#i"));
  });

  it("keeps the focus after a prevented mousedown, as a completion of the message box wants", () => {
    const $ = html(`<textarea id="t"></textarea><div id="o" role="option"></div>`);
    $("#t").focus();
    $("#o").addEventListener("mousedown", (e) => e.preventDefault());
    press($("#o"), at);
    expect(document.activeElement).toBe($("#t"));
  });

  it("focuses a field, else the nearest ancestor that takes the focus, else nothing", () => {
    const $ = html(`<textarea id="t"></textarea><div id="pane" tabindex="-1"><div id="in" role="tab"></div></div><div id="out" role="tab"></div>`);
    press($("#t"), at);
    expect(document.activeElement).toBe($("#t"));
    press($("#in"), at);
    expect(document.activeElement).toBe($("#pane"));
    press($("#out"), at);
    expect(document.activeElement).toBe(document.body);
  });

  it("still releases the pointer on the document when the press takes the target away", () => {
    const $ = html(`<button id="b"></button>`);
    const b = $("#b");
    b.addEventListener("pointerdown", () => b.remove());
    press(b, at);
    // The pointerdown bubbles on along its path, as in a browser.
    expect(seen).toEqual(["pointerdown", "pointerup", "mouseup"]);
  });

  it("opens a real menu, and runs its item once", async () => {
    const run = vi.fn();
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>Menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={run}>Rename</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>,
    );
    press(screen.getByText("Menu"), at);
    const item = await screen.findByRole("menuitem", { name: "Rename" });
    press(item, at);
    expect(run).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("menuitem")).toBeNull());
  });
});

describe("copy", () => {
  it("finds only the marks of the chat, an answer and its code block apart", () => {
    html(`<div data-copy id="artifact" data-box="0 0 50 20"></div>
      <div class="transcript"><button data-box="0 20 50 20"></button>
        <div data-copy id="answer" data-box="0 40 200 100"><div data-copy id="block" data-box="0 60 200 20"></div></div>
      </div>`);
    expect(find("copy").map((t) => t.el.id)).toEqual(["answer", "block"]);
  });

  it("puts the label of an answer whose start is scrolled away where the chat starts", () => {
    html(`<div class="transcript" style="overflow:auto" data-box="0 100 200 300"><div data-copy data-box="0 -500 200 700"></div></div>`);
    expect(find("copy").map(spot)).toMatchObject([{ left: 0, top: 100 }]);
  });

  it("gives the text of the last render", () => {
    const view = render(<p {...copyable("old")}>x</p>);
    const el = screen.getByText("x");
    expect(copyText(el)).toBe("old");
    view.rerender(<p {...copyable("new")}>x</p>);
    expect(screen.getByText("x")).toBe(el);
    expect(copyText(el)).toBe("new");
  });
});
