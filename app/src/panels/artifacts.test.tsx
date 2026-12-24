import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { openTaskFolder } from "@/lib/commands";
import { setFocus } from "@/lib/focus";
import { demoSeed, mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { ArtifactFile } from "@/lib/types";
import { ArtifactList } from "./artifacts";

afterEach(() => {
  cleanup();
  act(() => setFocus("app"));
});

it("reveals an artifact in Finder from its right-click menu", async () => {
  const client = mockClient(demoSeed);
  const doOps = vi.spyOn(client, "doOps");
  setFocus("task:eng-482");
  render(
    <ClientProvider client={client}>
      <ArtifactList />
    </ClientProvider>,
  );
  fireEvent.contextMenu(await screen.findByText("05-plan.md"));
  fireEvent.click(screen.getByRole("menuitem", { name: "Reveal in Finder" }));
  expect(doOps).toHaveBeenCalledWith([{ target: "artifact:eng-482/05-plan.md", action: "reveal" }]);
});

it("opens the task folder in the terminal while one of its artifacts is focused", async () => {
  const client = mockClient(demoSeed);
  const doOps = vi.spyOn(client, "doOps");
  setFocus("artifact:eng-482/05-plan.md");
  await openTaskFolder(client);
  expect(doOps).toHaveBeenCalledWith([{ target: "task:eng-482", action: "open-folder", args: { target: "terminal" } }]);
});

function renderFiles(files: [title: string, ...sessions: string[]][]) {
  const client = mockClient(demoSeed);
  const getNode = client.getNode;
  const artifactFiles: ArtifactFile[] = files.map(([title, ...sessions]) => ({ addr: `artifact:eng-482/${title}`, kind: "artifact", title, sessions }));
  vi.spyOn(client, "getNode").mockImplementation(async (addr, depth) => {
    const node = await getNode(addr, depth);
    return addr === "task:eng-482" ? { ...node, fields: { ...node.fields, artifactFiles } } : node;
  });
  render(
    <ClientProvider client={client}>
      <ArtifactList />
    </ClientProvider>,
  );
}

const titlesIn = (el: HTMLElement) => within(el).queryAllByRole("button").map((b) => b.textContent);

it("lists the files of the focused session before the rest of the task, also once one is open", async () => {
  setFocus("session:s1", "task:eng-482");
  renderFiles([["01-plan.md", "session:s2"], ["02-review.md", "session:s2", "session:s1"], ["notes.md"]]);
  const groups = () => ["This session", "Rest of the task"].map((name) => titlesIn(screen.getByRole("region", { name })));
  await screen.findByText("02-review.md");
  expect(groups()).toEqual([["02-review.md"], ["01-plan.md", "notes.md"]]);
  act(() => setFocus("artifact:eng-482/02-review.md"));
  expect(groups()).toEqual([["02-review.md"], ["01-plan.md", "notes.md"]]);
});

it("says when the focused session has no recorded file", async () => {
  setFocus("session:s1", "task:eng-482");
  renderFiles([["01-plan.md", "session:s2"]]);
  expect(await screen.findByText("Nothing recorded for this session yet.")).toBeTruthy();
  expect(titlesIn(screen.getByRole("region", { name: "Rest of the task" }))).toEqual(["01-plan.md"]);
});

it("lists the files flat when a task is focused", async () => {
  setFocus("task:eng-482");
  renderFiles([["01-plan.md", "session:s2"], ["notes.md"]]);
  await screen.findByText("notes.md");
  expect(screen.queryByRole("heading")).toBeNull();
  expect(titlesIn(document.body)).toEqual(["01-plan.md", "notes.md"]);
});
