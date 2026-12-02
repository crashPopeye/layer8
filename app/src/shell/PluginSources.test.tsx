import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ClientProvider } from "@/lib/react";
import type { Client, Node } from "@/lib/types";
import { PluginSources } from "./PluginSources";

const marketplace = {
  sources: [{ source: "acme/plugins", name: "Acme", error: "" }, { source: "broken/repo", name: "", error: "404 Not Found" }],
  plugins: [
    { source: "acme/plugins", name: "linear", description: "Linear issues", version: "1.0.0", installed: false, installedVersion: "" },
    { source: "acme/plugins", name: "open-prs", description: "", version: "2.0.0", installed: true, installedVersion: "1.0.0" },
  ],
};

afterEach(cleanup);

it("lists sources and their plugins, and installs one", async () => {
  const doOps = vi.fn(async (batch: { target: string }[]) => batch.map((op) => ({ ok: true, addr: op.target })));
  const client = {
    mode: "mock",
    label: "test",
    getNode: async (addr: string) => ({ addr, kind: "ui", title: addr, fields: addr === "ui:marketplace" ? marketplace : {}, children: [], actions: [] }) as Node,
    getJSON: async () => ({}),
    raw: async () => new Response(),
    doOps,
    subscribe: () => () => {},
  } as unknown as Client;
  render(
    <ClientProvider client={client}>
      <PluginSources />
    </ClientProvider>,
  );
  await screen.findByText("Acme");
  expect(screen.getByText("404 Not Found")).toBeTruthy();
  expect(screen.getByText("Update")).toBeTruthy();
  expect(screen.getAllByText("Remove")).toHaveLength(1);
  fireEvent.click(screen.getByText("Install"));
  expect(doOps).toHaveBeenCalledWith([{ target: "ui:marketplace", action: "install", args: { source: "acme/plugins", name: "linear" } }]);
});
