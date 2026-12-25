import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Puzzle } from "lucide-react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getFocus } from "@/lib/focus";
import { mockClient } from "@/lib/mock";
import { inSight } from "@/lib/sight";
import { ClientProvider } from "@/lib/react";
import type { Addr, Client } from "@/lib/types";
import "@/panels";
import { paneOf } from "@/panels/session/terminal-store";
import { SidebarMenu } from "@/panels/tasks/menu";
import { applyPreset, closeActive, closeTab, closeTabsOf, Dock, flushLayout, moveTab, newDraft, newSession, openArtifact, openDiff, openPanel, openSession, openTask, show, Strip } from "./Dock";
import { registerPanel } from "./registry";

let client: Client;

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  Element.prototype.scrollIntoView ??= () => {};
  client = mockClient([
    { target: "app", action: "add-project", args: { path: "/Users/me/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "One", slug: "one" } },
    { target: "task:one", action: "start-session", args: { prompt: "go", title: "Only" } },
    { target: "artifact:one/03-plan.md", action: "write", args: { content: "# Plan" } },
    { target: "project:api", action: "create-task", args: { title: "Two", slug: "two" } },
    { target: "task:two", action: "start-session", args: { prompt: "go", title: "Older" } },
    { target: "task:two", action: "start-session", args: { prompt: "go", title: "Newer" } },
    { target: "project:api", action: "create-task", args: { title: "None", slug: "none" } },
  ]);
  render(
    <ClientProvider client={client}>
      <Strip />
      <Dock />
    </ClientProvider>,
  );
  await screen.findAllByText("Artifacts");
});

afterAll(cleanup);

async function sessionsOf(task: Addr) {
  return ((await client.getNode(task, 1)).children ?? []).filter((c) => c.kind === "session").map((c) => c.addr);
}

const tabs = () => within(screen.getByRole("tablist", { name: "Tabs" })).queryAllByRole("tab");
const labels = () => tabs().map((t) => t.textContent);
const active = () => tabs().find((t) => t.getAttribute("aria-selected") === "true")?.textContent;

it("shows a task's session, artifact and changes in its one tab", async () => {
  const [only] = await sessionsOf("task:one");
  act(() => openSession(only, "task:one"));
  await waitFor(() => expect(labels()).toEqual(["One · Only"]));

  act(() => openArtifact("artifact:one/03-plan.md"));
  await waitFor(() => expect(labels()).toEqual(["One · 03-plan.md"]));
  expect(getFocus()).toBe("artifact:one/03-plan.md");

  act(() => openDiff("task:one", "go.mod"));
  await waitFor(() => expect(labels()).toEqual(["One · Changes"]));
  expect(getFocus()).toBe("task:one");
});

it("keeps what an open task's tab shows when the task is opened again", async () => {
  await act(() => openTask("task:one"));
  expect(labels()).toEqual(["One · Changes"]);
});

it("opens another task in its own tab and goes back to the first on its artifact", async () => {
  await act(() => openTask("task:two"));
  await waitFor(() => expect(labels()).toEqual(["One · Changes", "Two · Newer"]));
  expect(active()).toBe("Two · Newer");

  act(() => openArtifact("artifact:one/03-plan.md"));
  await waitFor(() => expect(active()).toBe("One · 03-plan.md"));
  expect(tabs()).toHaveLength(2);
});

it("marks the active tab and leaves its neighbour hidden for the separators", () => {
  expect(tabs().map((t) => t.dataset.state)).toEqual(["active", "hidden"]);
});

it("reopens a closed task on the session last shown rather than the newest", async () => {
  const [older] = await sessionsOf("task:two");
  act(() => openSession(older, "task:two"));
  act(() => closeTabsOf(["task:two"]));
  expect(labels()).toEqual(["One · 03-plan.md"]);
  await act(() => openTask("task:two"));
  expect(getFocus()).toBe(older);
  await waitFor(() => expect(active()).toBe("Two · Older"));
});

it("opens a task without sessions on a new session", async () => {
  await act(() => openTask("task:none"));
  await waitFor(() => expect(screen.getByPlaceholderText(/new session/)).toBeTruthy());
  expect(getFocus()).toBe("task:none");
  expect(active()).toBe("None · New session");
  act(closeActive);
});

it("replaces a draft tab with its new task's tab in place", async () => {
  act(() => newDraft("project:api"));
  const at = labels().indexOf("New task");
  expect(at).toBeGreaterThanOrEqual(0);
  const [only] = await sessionsOf("task:none");
  act(() => openSession(only ?? "session:x", "task:none", "draft:project:api"));
  await waitFor(() => expect(labels()[at]).toMatch(/^None/));
  expect(labels()).not.toContain("New task");
});

it("falls back to the Default preset for a layout saved before task tabs", async () => {
  act(() => applyPreset("saved", { version: 3, dock: {}, chrome: {}, right: [] }));
  await waitFor(() => expect(tabs()).toHaveLength(1));
});

it("shows a terminal in its task's chat pane instead of a tab", async () => {
  const [only] = await sessionsOf("task:one");
  await act(() => show("terminal:x", "task:one"));
  expect(paneOf("task:one")).toBe("terminal:x");
  expect(getFocus()).toBe(only);
  expect(screen.queryAllByRole("tab").some((t) => t.textContent?.includes("Terminal"))).toBe(false);
});

it("brings a task's chat back as it was left after its tab showed an artifact", async () => {
  const [only] = await sessionsOf("task:one");
  const inSight = () => [...document.querySelectorAll(".transcript")].find((e) => !e.closest("[inert]") && getComputedStyle(e).visibility !== "hidden");
  act(() => openSession(only, "task:one"));
  const chat = await waitFor(() => inSight() ?? Promise.reject(new Error("no chat in sight")));

  act(() => openArtifact("artifact:one/03-plan.md"));
  await waitFor(() => expect(inSight()).toBeUndefined());
  expect(chat.closest("[inert]")).not.toBeNull();

  act(() => openSession(only, "task:one"));
  await waitFor(() => expect(inSight()).toBe(chat));
});

it("focuses the composer of a task opened in a new tab once the tab shows", async () => {
  await act(() => openTask("task:none"));
  await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Message"));
  expect(document.activeElement?.closest("[inert]")).toBeNull();
});

describe("Back to the session", () => {
  const back = () => screen.queryAllByTitle("Back to the session").find(inSight);
  const showOlder = async () => {
    const [older] = await sessionsOf("task:two");
    act(() => openSession(older, "task:two"));
    await waitFor(() => expect(active()).toBe("Two · Older"));
    return older;
  };

  it.each<[string, () => void]>([
    ["a new session", () => newSession()],
    ["the changes", () => openDiff("task:two")],
    ["another task's artifact", () => openArtifact("artifact:one/03-plan.md")],
    ["a draft", () => newDraft("project:api")],
    ["a tool panel", () => moveTab("files", "center")],
  ])("returns from %s to the session it was opened from", async (_, open) => {
    const older = await showOlder();
    expect(back()).toBeUndefined();
    act(open);
    await waitFor(() => expect(back()?.textContent).toBe("Back to Older"));
    fireEvent.click(back()!);
    expect(getFocus()).toBe(older);
    await waitFor(() => expect(active()).toBe("Two · Older"));
  });

  it("returns from the artifacts clicked in the Artifacts panel, which keeps the session's groups", async () => {
    const files = ["01-notes.md", "02-review.md"];
    await act(() => client.doOps(files.map((f) => ({ target: `artifact:two/${f}`, action: "write", args: { content: "# Two" } }))));
    const older = await showOlder();
    act(() => openPanel("artifacts"));
    const rest = () => screen.findByRole("region", { name: "Rest of the task" });
    for (const file of files) {
      fireEvent.click(await within(await rest()).findByRole("button", { name: file }));
      await waitFor(() => expect(getFocus()).toBe(`artifact:two/${file}`));
      await waitFor(() => expect(back()?.textContent).toBe("Back to Older"));
    }
    await rest();
    fireEvent.click(back()!);
    expect(getFocus()).toBe(older);
    await waitFor(() => expect(active()).toBe("Two · Older"));
    await rest();
  });

  it("returns to the same session through every view opened after the first", async () => {
    await showOlder();
    act(() => openArtifact("artifact:one/03-plan.md"));
    act(() => openDiff("task:one"));
    await waitFor(() => expect(back()?.textContent).toBe("Back to Older"));
  });

  it("returns from a task without sessions to the session it was opened from", async () => {
    await act(() => client.doOps([{ target: "project:api", action: "create-task", args: { title: "Bare", slug: "bare" } }]));
    await showOlder();
    await act(() => openTask("task:bare"));
    await waitFor(() => expect(active()).toBe("Bare · New session"));
    expect(back()?.textContent).toBe("Back to Older");
    act(closeActive);
  });

  it.each<[string, () => void]>([
    ["an artifact", () => openArtifact("artifact:two/03-plan.md")],
    ["a draft first opened from another session", () => newDraft("project:api")],
    ["a tool panel", () => moveTab("files", "center")],
  ])("returns from %s to the session on screen after a project was selected in the sidebar", async (_, open) => {
    const [only] = await sessionsOf("task:one");
    act(() => openSession(only, "task:one"));
    act(() => newDraft("project:api"));
    await waitFor(() => expect(back()?.textContent).toBe("Back to Only"));

    await showOlder();
    act(() => void show("project:api"));
    act(open);
    await waitFor(() => expect(back()?.textContent).toBe("Back to Older"));
  });

  it("returns from a pinned panel the sidebar opened in the center, which can be unpinned from its tab", async () => {
    const off = registerPanel({ id: "board", title: "Board", icon: Puzzle, component: () => null, defaultPosition: "center" });
    const menu = render(<SidebarMenu />, { wrapper: ({ children }) => <ClientProvider client={client}>{children}</ClientProvider> });
    await act(() => client.doOps([{ target: "ui:settings", action: "pin-panel", args: { panel: "board", on: true } }]));
    const older = await showOlder();

    fireEvent.click(await within(menu.container).findByText("Board"));
    await waitFor(() => expect(active()).toBe("Board"));
    expect(back()?.textContent).toBe("Back to Older");
    fireEvent.contextMenu(tabs().find((t) => t.textContent === "Board")!);
    fireEvent.click(await screen.findByText("Unpin from sidebar"));
    await waitFor(() => expect(within(menu.container).queryByText("Board")).toBeNull());

    fireEvent.click(back()!);
    expect(getFocus()).toBe(older);
    act(() => closeTab("board"));
    menu.unmount();
    off();
  });

  it("returns to the session a restored layout shows when its right column was the active one", async () => {
    await showOlder();
    act(() => openPanel("changes"));
    const saves = vi.spyOn(client, "doOps");
    const layout = await waitFor(async () => {
      await flushLayout();
      const save = saves.mock.calls.flatMap(([ops]) => ops).find((o) => o.action === "save-layout")!;
      return (save.args as { layout: unknown }).layout;
    });
    saves.mockRestore();
    const [only] = await sessionsOf("task:one");
    act(() => openSession(only, "task:one"));
    act(() => void show("project:api"));

    act(() => applyPreset("saved", layout));
    act(() => newDraft("project:api"));
    await waitFor(() => expect(back()?.textContent).toBe("Back to Older"));
  });

  it("is not shown for a task without sessions opened from none", async () => {
    act(() => closeTabsOf(["task:one", "task:two", "task:none", "project:api"]));
    act(() => void show("project:api"));
    await act(() => openTask("task:bare"));
    await waitFor(() => expect(active()).toBe("Bare · New session"));
    expect(back()).toBeUndefined();
    act(closeActive);
  });
});

describe("Enter outside an input", () => {
  // Every open tab stays in the page, drawn over its pane: the active one's composer is the one in sight.
  const composer = () => screen.getAllByLabelText("Message").find(inSight);
  const enter = (target: Element) => fireEvent.keyDown(target, { key: "Enter" });

  beforeAll(async () => {
    await act(() => openTask("task:two"));
    await waitFor(() => expect(active()).toMatch(/^Two/));
  });

  beforeEach(() => (document.activeElement as HTMLElement | null)?.blur());

  it("focuses the composer of the active task's tab", async () => {
    enter(document.body);
    await waitFor(() => expect(document.activeElement).toBe(composer()));
  });

  it("does nothing when a button has the focus", async () => {
    const button = document.body.appendChild(document.createElement("button"));
    button.focus();
    enter(button);
    await new Promise(requestAnimationFrame);
    expect(document.activeElement).toBe(button);
    button.remove();
  });

  it("does nothing when the focus is in another input", async () => {
    const input = document.body.appendChild(document.createElement("input"));
    input.focus();
    enter(input);
    await new Promise(requestAnimationFrame);
    expect(document.activeElement).toBe(input);
    input.remove();
  });

  it("focuses the composer from a selected list row, and leaves an unselected one to the vim keys", async () => {
    const row = document.body.appendChild(document.createElement("div"));
    row.dataset.navItem = "";
    row.tabIndex = -1;
    row.focus();
    enter(row);
    await new Promise(requestAnimationFrame);
    expect(document.activeElement).toBe(row);

    row.setAttribute("aria-selected", "true");
    enter(row);
    await waitFor(() => expect(document.activeElement).toBe(composer()));
    row.remove();
  });

  it("does nothing while a dialog is open", async () => {
    const dialog = document.body.appendChild(document.createElement("div"));
    dialog.setAttribute("role", "dialog");
    dialog.dataset.state = "open";
    enter(document.body);
    await new Promise(requestAnimationFrame);
    expect(document.activeElement).toBe(document.body);
    dialog.remove();
  });
});

it("focuses the composer of a draft that is already open when it is opened again", async () => {
  act(() => newDraft("project:api"));
  await waitFor(() => expect(active()).toBe("New task"));
  await act(() => openTask("task:two"));
  await waitFor(() => expect(active()).toMatch(/^Two/));
  await new Promise(requestAnimationFrame);
  (document.activeElement as HTMLElement | null)?.blur();

  act(() => newDraft("project:api"));
  await waitFor(() => expect(document.activeElement).toBe(screen.getAllByPlaceholderText(/^Describe the task/).find(inSight)));
});
