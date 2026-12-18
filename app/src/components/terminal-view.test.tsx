import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NotFound, Unreachable } from "@/lib/client";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { Client } from "@/lib/types";
import { TerminalView } from "./terminal";

const addr = "terminal:abc";

afterEach(cleanup);

function client(getNode: Client["getNode"], socket = true): Client {
  const c: Client = { ...mockClient(), getNode };
  if (socket) c.socket = vi.fn(() => new WebSocket("ws://127.0.0.1:1/never"));
  else delete c.socket;
  return c;
}

function view(c: Client, onClosed: () => void) {
  return (
    <ClientProvider client={c}>
      <TerminalView addr={addr} onClosed={onClosed} />
    </ClientProvider>
  );
}

it("closes its host once when the terminal is gone", async () => {
  const c = client(() => Promise.reject(new NotFound(`not found: ${addr}`)));
  const onClosed = vi.fn();
  const { rerender } = render(view(c, onClosed));
  await waitFor(() => expect(onClosed).toHaveBeenCalledTimes(1));
  rerender(view(c, onClosed));
  await new Promise((r) => setTimeout(r, 10));
  expect(onClosed).toHaveBeenCalledTimes(1);
  expect(c.socket).not.toHaveBeenCalled();
});

it("keeps its host open when the daemon can't be reached", async () => {
  const getNode = vi.fn(() => Promise.reject(new Unreachable()));
  const onClosed = vi.fn();
  render(view(client(getNode), onClosed));
  await waitFor(() => expect(getNode).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 10));
  expect(onClosed).not.toHaveBeenCalled();
});

it("says terminals need the daemon and closes nothing without one", async () => {
  const getNode = vi.fn(() => Promise.reject(new NotFound(`not found: ${addr}`)));
  const onClosed = vi.fn();
  render(view(client(getNode, false), onClosed));
  expect(screen.getByText("Terminals need the layer8 daemon.")).toBeTruthy();
  await waitFor(() => expect(getNode).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 10));
  expect(onClosed).not.toHaveBeenCalled();
});

it("runs close from its close button and leaves the host to the node event", async () => {
  const c = client(() => new Promise(() => {}));
  const doOps = vi.spyOn(c, "doOps").mockResolvedValue([{ ok: true, addr }]);
  const onClosed = vi.fn();
  render(view(c, onClosed));
  fireEvent.click(screen.getByTitle("Close terminal"));
  await waitFor(() => expect(doOps).toHaveBeenCalledWith([{ target: addr, action: "close", args: undefined }]));
  await new Promise((r) => setTimeout(r, 10));
  expect(onClosed).not.toHaveBeenCalled();
});
