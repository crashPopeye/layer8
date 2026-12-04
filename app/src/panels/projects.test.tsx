import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { demoSeed, mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import type { Op } from "@/lib/types";
import { toast } from "@/shell/Toasts";
import { ProjectsPanel } from "./projects";

vi.mock("@/shell/Toasts", () => ({ toast: vi.fn() }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function renderPanel(seed: Op[] = demoSeed) {
  render(
    <ClientProvider client={mockClient(seed)}>
      <ProjectsPanel />
    </ClientProvider>,
  );
}

const row = async (name: string) => (await screen.findByText(name)).parentElement!;

it("lists the projects with their folders, without the quick project", async () => {
  renderPanel([...demoSeed, { target: "app", action: "add-project", args: { path: "/tmp/quick" } }]);
  expect(await screen.findByText("/Users/me/src/api-gateway")).toBeTruthy();
  expect(screen.getByText("web-app")).toBeTruthy();
  expect(screen.queryByText("quick")).toBeNull();
});

it("renames a project in place", async () => {
  renderPanel();
  fireEvent.click(within(await row("web-app")).getByText("Rename"));
  const input = screen.getByLabelText("Project name");
  fireEvent.change(input, { target: { value: "frontend" } });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(await screen.findByText("frontend")).toBeTruthy();
  expect(screen.queryByText("web-app")).toBeNull();
});

it("asks before removing a project, saying its live tasks will be archived", async () => {
  renderPanel();
  fireEvent.click(within(await row("api-gateway")).getByText("Remove"));
  const confirm = screen.getByText("Remove api-gateway? Its 5 live tasks will be archived.").parentElement!;
  fireEvent.click(within(confirm).getByText("Cancel"));
  expect(screen.getByText("api-gateway")).toBeTruthy();

  fireEvent.click(within(await row("api-gateway")).getByText("Remove"));
  fireEvent.click(within(screen.getByText(/^Remove api-gateway\?/).parentElement!).getByText("Remove"));
  await waitFor(() => expect(screen.queryByText("api-gateway")).toBeNull());
  expect(toast).not.toHaveBeenCalled();
});

it("removes an empty project", async () => {
  renderPanel([...demoSeed, { target: "app", action: "add-project", args: { path: "/code/empty" } }]);
  fireEvent.click(within(await row("empty")).getByText("Remove"));
  fireEvent.click(within(screen.getByText("Remove empty?").parentElement!).getByText("Remove"));
  await waitFor(() => expect(screen.queryByText("empty")).toBeNull());
  expect(toast).not.toHaveBeenCalled();
});
