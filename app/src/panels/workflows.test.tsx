import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { toYaml, WorkflowsPanel } from "./workflows";

afterEach(cleanup);

it("saves an edited built-in under its name with an action step", async () => {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Fix login", slug: "fix" } },
  ]);
  const doOps = vi.spyOn(client, "doOps").mockResolvedValue([{ ok: true, addr: "workflow:quick-fix", message: "saved" }]);
  render(
    <ClientProvider client={client}>
      <WorkflowsPanel />
    </ClientProvider>,
  );
  fireEvent.click(await screen.findByText("quick-fix"));
  const first = await screen.findByRole("group", { name: "Step 1" });
  fireEvent.change(within(first).getByLabelText("Step name"), { target: { value: "build" } });
  fireEvent.click(screen.getByText("Add step"));
  const third = screen.getByRole("group", { name: "Step 3" });
  fireEvent.change(within(third).getByLabelText("Step name"), { target: { value: "close" } });
  fireEvent.keyDown(within(third).getByRole("button", { name: "Step kind" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "action" }));
  fireEvent.keyDown(await within(third).findByRole("button", { name: "Action" }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: "done" }));
  fireEvent.click(screen.getByText("Save"));

  await waitFor(() =>
    expect(doOps).toHaveBeenCalledWith([
      {
        target: "app",
        action: "save-workflow",
        args: {
          name: "quick-fix",
          description: "",
          steps: [
            { name: "build", skill: "layer8:implement" },
            { name: "describe-pr", skill: "layer8:describe-pr" },
            { name: "close", action: "done" },
          ],
        },
      },
    ]),
  );
});

it("previews the steps as the YAML file", () => {
  expect(toYaml("Ship it", [{ name: "a", skill: "layer8:plan" }, { name: "close", action: "set-link", args: { url: "https://x" } }])).toBe(
    'description: "Ship it"\nsteps:\n  - name: a\n    skill: layer8:plan\n  - name: close\n    action: set-link\n    args: {"url":"https://x"}\n',
  );
});

it("shows the read error of a picked workflow instead of loading forever", async () => {
  const client = mockClient([]);
  const getNode = client.getNode;
  vi.spyOn(client, "getNode").mockImplementation((addr, depth) =>
    addr === "workflow:quick-fix" ? Promise.reject(new Error("workflow:quick-fix not found")) : getNode(addr, depth),
  );
  render(
    <ClientProvider client={client}>
      <WorkflowsPanel />
    </ClientProvider>,
  );
  fireEvent.click(await screen.findByText("quick-fix"));
  expect(await screen.findByText("workflow:quick-fix not found")).toBeTruthy();
  expect(screen.queryByText("Loading…")).toBeNull();
});
