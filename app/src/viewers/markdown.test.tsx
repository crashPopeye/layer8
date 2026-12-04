import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { MarkdownView } from "./markdown";

afterEach(cleanup);

it("copies a code block's raw text and shows it was copied", async () => {
  const writeText = vi.fn(() => Promise.resolve());
  Object.assign(navigator, { clipboard: { writeText } });
  render(<MarkdownView text={"Run:\n\n```sh\nmake test\ngo vet ./...\n```\n"} />);

  await act(async () => fireEvent.click(screen.getByTitle("Copy code")));

  expect(writeText).toHaveBeenCalledWith("make test\ngo vet ./...");
  expect(screen.getByText("Copied")).toBeTruthy();
});
