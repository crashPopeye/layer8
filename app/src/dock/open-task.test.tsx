import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterAll, beforeAll, expect, it } from "vitest";
import { getFocus } from "@/lib/focus";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { Addr, Client } from "@/lib/types";
import "@/panels";
import { closeActive, Dock, openDiff, openSession, openTask } from "./Dock";

let client: Client;

beforeAll(async () => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never;
  client = mockClient([
    { target: "app", action: "add-project", args: { path: "/Users/me/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "One", slug: "one" } },
    { target: "task:one", action: "start-session", args: { prompt: "go", title: "Only" } },
    { target: "project:api", action: "create-task", args: { title: "Two", slug: "two" } },
    { target: "task:two", action: "start-session", args: { prompt: "go", title: "Older" } },
    { target: "task:two", action: "start-session", args: { prompt: "go", title: "Newer" } },
    { target: "project:api", action: "create-task", args: { title: "None", slug: "none" } },
  ]);
  render(
    <ClientProvider client={client}>
      <Dock />
    </ClientProvider>,
  );
  await screen.findAllByText("Artifacts");
});

afterAll(cleanup);

async function sessionsOf(task: Addr) {
  return ((await client.getNode(task, 1)).children ?? []).filter((c) => c.kind === "session").map((c) => c.addr);
}

it("opens a task's only session over its open diff tab", async () => {
  const [only] = await sessionsOf("task:one");
  act(() => openDiff("task:one"));
  await act(() => openTask("task:one"));
  expect(getFocus()).toBe(only);
});

it("opens the session last shown rather than the newest", async () => {
  const [older] = await sessionsOf("task:two");
  act(() => openSession(older, "task:two"));
  act(closeActive);
  act(() => openDiff("task:two"));
  await act(() => openTask("task:two"));
  expect(getFocus()).toBe(older);
});

it("opens a new-session tab for a task without sessions", async () => {
  await act(() => openTask("task:none"));
  await waitFor(() => expect(screen.getByPlaceholderText(/new session/)).toBeTruthy());
  expect(getFocus()).toBe("task:none");
});
