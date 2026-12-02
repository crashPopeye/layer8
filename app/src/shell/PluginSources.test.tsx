import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { ClientProvider } from "@/lib/react";
import type { Client, Node } from "@/lib/types";
import { PluginSources } from "./PluginSources";

const marketplace = {
  sources: [{ source: "acme/plugins", name: "Acme", error: "" }, { source: "broken/repo", name: "", error: "404 Not Found" }],
  plugins: [
    { source: "acme/plugins", id: "6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11", name: "issues", description: "Acme issues", version: "1.0.0", installed: false, installedVersion: "" },
    { source: "acme/plugins", id: "0b9d4e2c-7a15-4f3e-8c61-5d2a9e7f4b30", name: "open-prs", description: "", version: "2.0.0", installed: true, installedVersion: "1.0.0" },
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
  expect(doOps).toHaveBeenCalledWith([{ target: "ui:marketplace", action: "install", args: { source: "acme/plugins", id: "6f1c2a9e-3b7d-4c55-9a40-2d8e7b1f0c11" } }]);
  await vi.waitFor(() => expect((screen.getByText("Remove") as HTMLButtonElement).disabled).toBe(false));
  fireEvent.click(screen.getByText("Remove"));
  expect(doOps).toHaveBeenLastCalledWith([{ target: "ui:marketplace", action: "uninstall", args: { id: "0b9d4e2c-7a15-4f3e-8c61-5d2a9e7f4b30" } }]);
});
