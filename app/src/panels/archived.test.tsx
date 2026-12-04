import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoSeed, mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { Op } from "@/lib/types";
import { ArchivedPanel } from "./archived";

afterEach(cleanup);

function renderPanel(seed: Op[]) {
  const client = mockClient(seed);
  render(
    <ClientProvider client={client}>
      <ArchivedPanel />
    </ClientProvider>,
  );
  return client;
}

it("lists an archived task under its project and unarchives it", async () => {
  const client = renderPanel([...demoSeed, { target: "task:eng-470", action: "archive" }]);
  const doOps = vi.spyOn(client, "doOps");
  await screen.findByText("ENG-470 Retry webhooks");
  expect(screen.getByText("api-gateway")).toBeTruthy();

  fireEvent.click(screen.getByText("Unarchive"));
  expect(doOps).toHaveBeenCalledWith([{ target: "task:eng-470", action: "reopen" }]);
  await waitFor(() => expect(screen.queryByText("ENG-470 Retry webhooks")).toBeNull());
});

it("lists the tasks of a removed project under No project, open-only", async () => {
  renderPanel([...demoSeed, { target: "project:web-app", action: "remove" }]);
  await screen.findByText("ENG-501 Upload progress UI");
  expect(screen.getByText("No project")).toBeTruthy();
  expect(screen.getByText("Open")).toBeTruthy();
  expect(screen.queryByText("Unarchive")).toBeNull();
});

it("says when nothing is archived", async () => {
  renderPanel(demoSeed);
  expect(await screen.findByText("No archived tasks.")).toBeTruthy();
});

it("shows Loading, not the empty state, until the tree is read", () => {
  const client = mockClient(demoSeed);
  render(
    <ClientProvider client={{ ...client, getNode: () => new Promise(() => {}) }}>
      <ArchivedPanel />
    </ClientProvider>,
  );
  expect(screen.getByText("Loading…")).toBeTruthy();
  expect(screen.queryByText("No archived tasks.")).toBeNull();
});
