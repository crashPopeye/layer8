import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MarkdownView } from "./markdown";

vi.unmock("mermaid");
afterEach(cleanup);

it("leaves nothing in the page body when a diagram does not parse", async () => {
  const { container } = render(<MarkdownView text={"```mermaid\nflowchart LR\n  A[foo (bar)] --> B{\n```\n"} />);

  await screen.findByText(/Parse error/, {}, { timeout: 10_000 });

  expect([...document.body.children]).toEqual([container]);
}, 15_000);
