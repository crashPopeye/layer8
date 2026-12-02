import { fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { panel } from "@/dock/registry";
import { commands } from "@/lib/palette";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { Client, Node, Op } from "@/lib/types";
import { useBadges } from "@/panels/tasks/badges";
import { syncPlugins } from "./host";
import { loadPlugin, type Importer, type Loaded } from "./loader";

const importer: Importer = (source) => import(/* @vite-ignore */ "data:text/javascript," + encodeURIComponent(source));
const sample = `export default function (sdk) {
  const h = sdk.React.createElement;
  function OpenPRs() {
    const app = sdk.useNode("app", 1);
    return h("p", null, app ? "No open pull requests." : "Loading…");
  }
  sdk.registerPanel({ id: "open-prs", title: "Open PRs", icon: "GitPullRequest", component: OpenPRs, defaultPosition: "right" });
  sdk.registerCommand({ id: "open-prs.show", title: "Show open PRs", run: () => sdk.openPanel("open-prs") });
}`;
const linear = `export default function (sdk) {
  const h = sdk.React.createElement;
  const linear = sdk.connection("linear");
  function Issues() {
    const c = linear.use();
    const [viewer, setViewer] = sdk.React.useState(null);
    sdk.React.useEffect(() => {
      if (c.state !== "connected") return;
      linear.fetch("/graphql", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "{ viewer { name assignedIssues(first: 20) { nodes { id title } } } }" }) })
        .then((r) => r.json()).then((j) => setViewer(j.data.viewer));
    }, [c.state]);
    if (c.state !== "connected")
      return h("button", { onClick: linear.connect }, c.state === "reconnect" ? "Reconnect Linear" : "Connect Linear");
    if (!viewer) return null;
    return h("div", null, h("h2", null, "Linear · " + viewer.name), viewer.assignedIssues.nodes.map((i) => h("p", { key: i.id }, i.title)));
  }
  sdk.registerPanel({ id: "linear", title: "Linear", component: Issues });
  sdk.registerCommand({ id: "linear.show", title: "Show Linear", run: () => sdk.openPanel("linear") });
}`;
const loaded: Loaded[] = [];

afterEach(() => loaded.splice(0).forEach((l) => l.dispose()));

async function load(name: string, source: string, client = mockClient()) {
  const l = await loadPlugin(name, source, client, importer);
  loaded.push(l);
  return l;
}

it("loads the sample plugin, whose panel renders through the SDK", async () => {
  const client = mockClient();
  const l = await load("open-prs", sample, client);
  expect([l.panels, l.commands, l.error]).toEqual([["open-prs"], ["open-prs.show"], undefined]);
  const def = panel("open-prs")!;
  expect(def).toMatchObject({ title: "Open PRs", plugin: "open-prs", defaultPosition: "right" });
  expect(commands().find((c) => c.id === "open-prs.show")?.plugin).toBe("open-prs");

  render(
    <ClientProvider client={client}>
      <def.component />
    </ClientProvider>,
  );
  expect(await screen.findByText("No open pull requests.")).toBeTruthy();
});

function withConnection(state: string, fetch = vi.fn(async (_path: string, _init?: RequestInit, _actor?: string) => new Response())) {
  const base = mockClient();
  const client: Client = {
    ...base,
    fetch,
    getNode: async (addr, depth) =>
      addr === "connection:linear"
        ? ({ addr, kind: "connection", title: "Linear", fields: { state, account: "ada@acme.dev" }, children: [], actions: [] } as Node)
        : base.getNode(addr, depth),
  };
  return { client, fetch };
}

it("loads a Linear plugin, which lists your issues through the Linear connection", async () => {
  const issue = { id: "1", identifier: "ENG-482", title: "Rate-limit uploads", url: "https://linear.app/a/issue/ENG-482", state: { name: "Todo" } };
  const { client, fetch } = withConnection(
    "connected",
    vi.fn(async (_path: string, _init?: RequestInit, _actor?: string) => Response.json({ data: { viewer: { name: "Ada", assignedIssues: { nodes: [issue] } } } })),
  );
  const l = await load("linear", linear, client);
  expect([l.panels, l.commands, l.connections, l.error]).toEqual([["linear"], ["linear.show"], ["linear"], undefined]);
  const def = panel("linear")!;

  render(
    <ClientProvider client={client}>
      <def.component />
    </ClientProvider>,
  );
  expect(await screen.findByText("Rate-limit uploads")).toBeTruthy();
  expect(screen.getByText("Linear · Ada")).toBeTruthy();
  expect(fetch.mock.calls[0]).toEqual(["/api/connections/linear/graphql", expect.objectContaining({ method: "POST" }), "plugin:linear"]);
});

it("offers to connect Linear when the connection is not signed in", async () => {
  const { client } = withConnection("reconnect");
  const actors: (string | undefined)[] = [];
  const spy = { ...client, doOps: (ops: Op[], actor?: string) => (actors.push(actor), Promise.resolve(ops.map((o) => ({ ok: true, addr: o.target })))) };
  await load("linear", linear, spy);
  const def = panel("linear")!;
  render(
    <ClientProvider client={spy}>
      <def.component />
    </ClientProvider>,
  );
  fireEvent.click(await screen.findByText("Reconnect Linear"));
  expect(actors).toEqual(["plugin:linear"]);
});

it("rejects a connection call without a daemon", async () => {
  const source = `export default async (sdk) => {
    const err = await sdk.connection("linear").fetch("/graphql").catch((e) => e.message);
    if (err !== "connections need the daemon") throw new Error(String(err));
  }`;
  const l = await load("offline", source);
  expect([l.connections, l.error]).toEqual([["linear"], undefined]);
});

it("reports the connections a plugin declares", async () => {
  const doOps = vi.fn(async (ops: Op[]) => ops.map((o) => ({ ok: true, addr: o.target })));
  const source = `export default (sdk) => { sdk.connection("linear"); sdk.connection("linear") }`;
  const client = { ...mockClient(), raw: async () => new Blob([source]), doOps };
  await syncPlugins(client, [{ name: "uses-linear", url: "/p", stamp: "1", status: "pending" }], false, importer);
  expect(doOps).toHaveBeenCalledWith([
    { target: "ui:plugins", action: "report", args: { plugin: "uses-linear", error: undefined, panels: [], commands: [], connections: ["linear"] } },
  ]);
  await syncPlugins(client, [], false, importer);
});

it("removes what a plugin registered when it is disposed", async () => {
  const l = await load("open-prs", sample);
  l.dispose();
  expect(panel("open-prs")).toBeUndefined();
  expect(commands().some((c) => c.id === "open-prs.show")).toBe(false);
});

it("registers a plugin's sidebar badge under its name, and removes it on dispose", async () => {
  const source = `export default function (sdk) {
    sdk.registerBadge({ id: "eta", title: "ETA", on: "task", component: () => null });
  }`;
  const l = await load("deploys", source);
  const ids = () => renderHook(() => useBadges("task")).result.current.map((b) => b.id);
  expect(ids()).toContain("deploys:eta");
  l.dispose();
  expect(ids()).not.toContain("deploys:eta");
});

it("isolates a failing plugin, undoing what it registered before throwing", async () => {
  const source = `export default function (sdk) {
    sdk.registerPanel({ id: "half", title: "Half", component: () => null });
    throw new Error("boom");
  }`;
  expect(await load("half", source)).toMatchObject({ panels: [], commands: [], error: "boom" });
  expect(panel("half")).toBeUndefined();
  expect((await load("bad", "export default 42")).error).toMatch(/default export must be a function/);
  expect((await load("syntax", "export default (")).error).toBeTruthy();
});

it("acts on the daemon as the plugin", async () => {
  const client = mockClient();
  const actors: (string | undefined)[] = [];
  const spy = { ...client, doOps: (ops: Parameters<typeof client.doOps>[0], actor?: string) => (actors.push(actor), client.doOps(ops)) };
  const source = `export default (sdk) => { sdk.do([{ target: "app", action: "add-project", args: { path: "/src/x" } }]) }`;
  await load("adder", source, spy);
  expect(actors).toEqual(["plugin:adder"]);
});
