import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ClientProvider } from "@/lib/react";
import type { Client, Node, Op } from "@/lib/types";
import { Connections } from "./Connections";
import { toast } from "./Toasts";

vi.mock("./Toasts", () => ({ toast: vi.fn() }));

const rows: Record<string, Record<string, unknown>> = {
  "connection:6f1c2a9e": { title: "Acme", host: "acme.test", state: "connected", account: "ada@acme.dev", usedBy: ["acme", "triage"] },
  "connection:jira": { title: "Jira", state: "disconnected" },
  "connection:notion": { title: "Notion", state: "connecting" },
  "connection:slack": { title: "Slack", state: "reconnect" },
  "connection:github": { title: "GitHub", state: "connected", account: "ada", via: "gh" },
  "connection:gitlab": { title: "GitLab", state: "disconnected", via: "glab", hint: "run glab auth login" },
};

afterEach(cleanup);

function setup(ok = true) {
  const doOps = vi.fn(async (ops: Op[]) => ops.map((o) => ({ ok, addr: o.target, message: ok ? "" : "acme: no client id configured" })));
  const client = {
    mode: "daemon",
    label: "test",
    getNode: async (addr: string) =>
      ({
        addr,
        kind: "connection",
        title: addr,
        fields: rows[addr] ?? {},
        children: addr === "connections" ? Object.keys(rows).map((a) => ({ addr: a, kind: "connection", title: a })) : [],
        actions: [],
      }) as Node,
    getJSON: async () => ({}),
    raw: async () => new Blob(),
    doOps,
    subscribe: () => () => {},
  } as unknown as Client;
  render(
    <ClientProvider client={client}>
      <Connections />
    </ClientProvider>,
  );
  return doOps;
}

it("shows each connection's state with the action it allows", async () => {
  const doOps = setup();
  expect(await screen.findByText("Connected as ada@acme.dev")).toBeTruthy();
  expect(screen.getByText("Used by acme, triage")).toBeTruthy();
  expect(screen.getByText("· acme.test")).toBeTruthy();
  expect(screen.getByText("Not connected")).toBeTruthy();
  expect(screen.getByText("Finish in your browser")).toBeTruthy();
  expect(screen.getByText("Sign in again")).toBeTruthy();
  expect(screen.getByText("Connected via gh as ada")).toBeTruthy();
  expect(screen.getByText("run glab auth login")).toBeTruthy();

  for (const label of ["Connect", "Cancel", "Reconnect"]) fireEvent.click(screen.getByText(label));
  fireEvent.click(screen.getAllByText("Disconnect")[0]);
  expect(doOps.mock.calls.map(([[op]]) => `${op.target} ${op.action}`)).toEqual([
    "connection:jira connect",
    "connection:notion cancel",
    "connection:slack connect",
    "connection:6f1c2a9e disconnect",
  ]);
});

it("toasts a failed action", async () => {
  setup(false);
  fireEvent.click(await screen.findByText("Connect"));
  await vi.waitFor(() => expect(toast).toHaveBeenCalledWith("error", "acme: no client id configured"));
});
