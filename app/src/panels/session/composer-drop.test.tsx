import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mockClient } from "@/lib/mock";
import { ClientProvider } from "@/lib/react";
import { Composer } from "./composer";

type Drop = (e: { payload: { type: "drop"; paths: string[] } }) => void;

const tauri = vi.hoisted(() => ({ invoke: vi.fn(), drop: null as unknown }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true, invoke: tauri.invoke }));
vi.mock("@tauri-apps/api/webview", () => ({
  getCurrentWebview: () => ({
    onDragDropEvent: async (fn: Drop) => {
      tauri.drop = fn;
      return () => {};
    },
  }),
}));

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};

const shots = "/var/folders/x/T/TemporaryItems";

beforeEach(() => {
  tauri.drop = null;
  // What the app does: screenshots come back as bytes, broken ones fail, and any other file is left to its path.
  tauri.invoke.mockReset().mockImplementation(async (_command: string, { path }: { path: string }) => {
    const name = path.split("/").pop()!;
    if (name.startsWith("broken")) throw `read ${name}: Operation not permitted`;
    return path.startsWith(shots) ? { name, mediaType: "image/png", data: btoa(name) } : null;
  });
});
afterEach(cleanup);

async function composer({ inert = false } = {}) {
  const client = mockClient([
    { target: "app", action: "add-project", args: { path: "/src/api" } },
    { target: "project:api", action: "create-task", args: { title: "Uploads", slug: "uploads" } },
    { target: "task:uploads", action: "start-session", args: { prompt: "Add rate limiting" } },
  ]);
  const session = (await client.getNode("task:uploads", 1)).children.find((c) => c.kind === "session")!.addr;
  const doOps = vi.spyOn(client, "doOps");
  render(
    <ClientProvider client={client}>
      <div inert={inert}>
        <Composer task="task:uploads" session={session} sessions={[]} />
      </div>
    </ClientProvider>,
  );
  await waitFor(() => expect(tauri.drop).toBeTruthy());
  const drop = (...paths: string[]) => act(async () => (tauri.drop as Drop)({ payload: { type: "drop", paths } }));
  const sent = async () => {
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Look" } });
    fireEvent.keyDown(screen.getByLabelText("Message"), { key: "Enter" });
    await waitFor(() => expect(doOps).toHaveBeenCalled());
    return doOps.mock.calls[0][0][0].args;
  };
  return { drop, sent };
}

it("attaches a dropped screenshot as an image", async () => {
  const { drop, sent } = await composer();
  await drop(`${shots}/shot.png`);
  expect(await screen.findByAltText("shot.png")).toBeTruthy();
  expect(tauri.invoke).toHaveBeenCalledWith("read_dropped", { path: `${shots}/shot.png` });
  expect(await sent()).toEqual({ text: "Look", images: [{ mediaType: "image/png", data: btoa("shot.png") }] });
});

it("attaches any other dropped file once, by its path", async () => {
  const { drop, sent } = await composer();
  await drop("/Users/me/logo.png");
  await drop("/Users/me/logo.png", "/Users/me/notes.txt");
  expect(await sent()).toEqual({ text: "Look", files: ["/Users/me/logo.png", "/Users/me/notes.txt"] });
});

it("says which file it could not read and attaches the others", async () => {
  const { drop, sent } = await composer();
  await drop(`${shots}/broken.png`, `${shots}/shot.png`);
  expect(await screen.findByText(/^Could not attach broken\.png: .*Operation not permitted\. Paste the image instead\.$/)).toBeTruthy();
  expect(await sent()).toEqual({ text: "Look", images: [{ mediaType: "image/png", data: btoa("shot.png") }] });
});

it("keeps the images of two drops", async () => {
  const { drop } = await composer();
  await drop(`${shots}/one.png`);
  await drop(`${shots}/two.png`);
  expect(screen.getAllByRole("img").map((i) => i.getAttribute("alt"))).toEqual(["one.png", "two.png"]);
});

it("ignores a drop while out of sight", async () => {
  const { drop } = await composer({ inert: true });
  await drop(`${shots}/shot.png`, "/Users/me/notes.txt");
  expect(screen.queryByAltText("shot.png")).toBeNull();
  expect(screen.queryByTitle("/Users/me/notes.txt")).toBeNull();
});
