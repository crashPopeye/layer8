import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { App } from "./App";
import { mockClient } from "./lib/mock";
import { ClientProvider } from "./lib/react";

globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
Element.prototype.scrollIntoView ??= () => {};
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) as unknown as MediaQueryList;

afterEach(cleanup);

it("leaves the labels key alone while labels are off, and keeps it out of the palette", async () => {
  render(
    <ClientProvider client={mockClient()}>
      <App />
    </ClientProvider>,
  );
  const onError = vi.fn((e: ErrorEvent) => e.preventDefault());
  window.addEventListener("error", onError);
  expect(fireEvent.keyDown(document.body, { key: ";", metaKey: true })).toBe(true);
  window.removeEventListener("error", onError);
  expect(onError).not.toHaveBeenCalled();

  fireEvent.keyDown(document.body, { key: "k", metaKey: true });
  await screen.findByText("Close tab");
  expect(screen.queryByText("Show labels")).toBeNull();
});
