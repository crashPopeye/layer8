import { cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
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
const ACME = "6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11";
const issues = (arg = "") => `export default function (sdk) {
  const h = sdk.React.createElement;
  const acme = sdk.connection(${arg});
  function Issues() {
    const c = acme.use();
    const [viewer, setViewer] = sdk.React.useState(null);
    sdk.React.useEffect(() => {
      if (c.state !== "connected") return;
      acme.fetch("/graphql", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: "{ viewer { name issues { id title } } }" }) })
        .then((r) => r.json()).then((j) => setViewer(j.data.viewer));
    }, [c.state]);
    if (c.state !== "connected")
      return h("button", { onClick: acme.connect }, (c.state === "reconnect" ? "Reconnect " : "Connect ") + c.title + " at " + c.host);
    if (!viewer) return null;
    return h("div", null, h("h2", null, c.title + " · " + viewer.name), viewer.issues.map((i) => h("p", { key: i.id }, i.title)));
  }
  sdk.registerPanel({ id: "issues", title: "Issues", component: Issues });
  sdk.registerCommand({ id: "issues.show", title: "Show issues", run: () => sdk.openPanel("issues") });
}`;
const loaded: Loaded[] = [];

afterEach(() => {
  cleanup();
  loaded.splice(0).forEach((l) => l.dispose());
});

async function load(id: string, source: string, client = mockClient()) {
  const l = await loadPlugin(id, id, source, client, importer);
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
      addr === `connection:${ACME}`
        ? ({ addr, kind: "connection", title: "Acme", fields: { state, title: "Acme", host: "acme.test" }, children: [], actions: [] } as Node)
        : base.getNode(addr, depth),
  };
  return { client, fetch };
}

it.each([["no argument", ""], ["a legacy name", `"whatever"`]])(
  "loads a plugin that lists issues through its own connection, asked for with %s",
  async (_, arg) => {
    const { client, fetch } = withConnection(
      "connected",
      vi.fn(async (_path: string, _init?: RequestInit, _actor?: string) =>
        Response.json({ data: { viewer: { name: "Ada", issues: [{ id: "1", title: "Rate-limit uploads" }] } } }),
      ),
    );
    const l = await load(ACME, issues(arg), client);
    expect([l.panels, l.commands, l.connections, l.error]).toEqual([["issues"], ["issues.show"], [ACME], undefined]);
    const def = panel("issues")!;

    render(
      <ClientProvider client={client}>
        <def.component />
      </ClientProvider>,
    );
    expect(await screen.findByText("Rate-limit uploads")).toBeTruthy();
    expect(screen.getByText("Acme · Ada")).toBeTruthy();
    expect(fetch.mock.calls[0]).toEqual([`/api/connections/${ACME}/graphql`, expect.objectContaining({ method: "POST" }), `plugin:${ACME}`]);
  },
);

it("offers to connect, naming the service and its host, when the connection is not signed in", async () => {
  const { client } = withConnection("reconnect");
  const ops: [Op[], string | undefined][] = [];
  const spy = { ...client, doOps: (o: Op[], actor?: string) => (ops.push([o, actor]), Promise.resolve(o.map((x) => ({ ok: true, addr: x.target })))) };
  await load(ACME, issues(), spy);
  const def = panel("issues")!;
  render(
    <ClientProvider client={spy}>
      <def.component />
    </ClientProvider>,
  );
  fireEvent.click(await screen.findByText("Reconnect Acme at acme.test"));
  expect(ops).toEqual([[[{ target: `connection:${ACME}`, action: "connect" }], `plugin:${ACME}`]]);
});

it("rejects a connection call without a daemon", async () => {
  const source = `export default async (sdk) => {
    const err = await sdk.connection().fetch("/graphql").catch((e) => e.message);
    if (err !== "connections need the daemon") throw new Error(String(err));
  }`;
  const l = await load("offline", source);
  expect([l.connections, l.error]).toEqual([["offline"], undefined]);
});

it("loads and reports a plugin by id, under its listing name", async () => {
  const doOps = vi.fn(async (ops: Op[]) => ops.map((o) => ({ ok: true, addr: o.target })));
  const source = `export default (sdk) => {
    sdk.connection(); sdk.connection("other");
    sdk.registerCommand({ id: "who", title: sdk.id + " " + sdk.name, run: () => {} });
  }`;
  const client = { ...mockClient(), raw: async () => new Blob([source]), doOps };
  await syncPlugins(client, [{ id: ACME, name: "acme", url: "/p", stamp: "1", status: "pending" }], false, importer);
  expect(doOps).toHaveBeenCalledWith([
    { target: "ui:plugins", action: "report", args: { plugin: ACME, error: undefined, panels: [], commands: ["who"], connections: [ACME] } },
  ]);
  expect(commands().find((c) => c.id === "who")).toMatchObject({ title: `${ACME} acme`, plugin: "acme" });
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

it("renders a plugin's NativeSelect as the app's Select and reports picks through onChange", async () => {
  const onChange = vi.fn();
  const l = await load(
    "picker",
    `export default function (sdk) {
      sdk.registerPanel({ id: "picker", title: "Picker", component: () => sdk.React.createElement(sdk.ui.NativeSelect,
        { "aria-label": "Project", value: "", onChange: globalThis.__pick },
        sdk.React.createElement("option", { value: "" }, "All projects"),
        [sdk.React.createElement("option", { key: "a", value: "project:api" }, "api")]) });
    }`,
  );
  expect(l.error).toBeUndefined();
  (globalThis as { __pick?: unknown }).__pick = onChange;
  const Picker = panel("picker")!.component;
  render(<Picker />);
  fireEvent.keyDown(screen.getByRole("button", { name: "Project" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "api" }));
  expect(onChange).toHaveBeenCalledWith({ target: { value: "project:api" } });
});
