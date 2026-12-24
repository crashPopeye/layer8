import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import * as dock from "@/dock/Dock";
import { setFocus } from "@/lib/focus";
import { demoSeed, mockClient } from "@/lib/mock";
import { tracked } from "@/lib/pending";
import { ClientProvider } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { PRPanel } from "./index";

function open(task: Addr) {
  const client = mockClient(demoSeed);
  const doOps = vi.spyOn(client, "doOps");
  act(() => setFocus(task));
  render(
    <ClientProvider client={tracked(client)}>
      <PRPanel />
    </ClientProvider>,
  );
  return doOps;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  act(() => setFocus("app"));
});

const row = (title: string) => screen.findByText(title, { selector: "[data-nav-item] *" }).then((el) => el.closest<HTMLElement>("[data-nav-item]")!);

it("shows a single pull request without a list", async () => {
  open("task:eng-482/pr2-middleware");
  expect(await screen.findByText(/TestLimit/)).toBeTruthy();
  expect(screen.queryByText("Pull requests")).toBeNull();
  expect(document.querySelector("[data-nav-item]")).toBeNull();
});

it("lists several and shows the picked one below", async () => {
  open("task:eng-482");
  const linked = await row("Fix flaky limiter test");
  expect(linked.getAttribute("aria-current")).toBe("true");
  expect(await screen.findByText(/TestBurst/)).toBeTruthy();

  const sub = document.querySelectorAll<HTMLElement>("[data-nav-item]")[2];
  fireEvent.keyDown(sub, { key: "Enter" });
  expect(await screen.findByText(/TestLimit/)).toBeTruthy();
  expect(screen.queryByText(/TestBurst/)).toBeNull();
  expect(sub.getAttribute("aria-current")).toBe("true");
});

it("starts Fix CI on the task the pull request belongs to, with its URL", async () => {
  const doOps = open("task:eng-482");
  await row("Fix flaky limiter test");
  const fix = async (n: number, target: string) => {
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Fix CI" });
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() =>
      expect(doOps).toHaveBeenLastCalledWith([
        { target, action: "start-session", args: { skill: "fix-ci", prompt: `https://github.com/acme/api-gateway/pull/${n}`, title: `Fix CI #${n}` } },
      ]),
    );
  };
  await fix(44, "task:eng-482");
  fireEvent.click(document.querySelectorAll<HTMLElement>("[data-nav-item]")[2]);
  await fix(42, "task:eng-482/pr2-middleware");
});

it("opens the sub-task of a pull request", async () => {
  const show = vi.spyOn(dock, "show").mockImplementation(() => {});
  open("task:eng-482");
  await row("Fix flaky limiter test");
  expect(screen.queryByRole("button", { name: "Open sub-task" })).toBeNull();
  fireEvent.click(document.querySelectorAll<HTMLElement>("[data-nav-item]")[2]);
  fireEvent.click(await screen.findByRole("button", { name: "Open sub-task" }));
  expect(show).toHaveBeenCalledWith("task:eng-482/pr2-middleware");
});
