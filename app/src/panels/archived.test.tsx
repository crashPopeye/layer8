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

it("says when nothing is archived", async () => {
  renderPanel(demoSeed);
  expect(await screen.findByText("No archived tasks.")).toBeTruthy();
});
