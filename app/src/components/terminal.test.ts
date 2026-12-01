import { expect, it } from "vitest";
import { taskOf, setFocus } from "@/lib/focus";
import { terminalFont, terminalTheme } from "./terminal";

const css = (vars: Record<string, string>) => ({ getPropertyValue: (name: string) => ` ${vars[name] ?? ""}` });

it("themes the terminal from the app tokens, with a translucent hex primary as the selection", () => {
  expect(terminalTheme(css({ "--background": "#0b0b0e", "--foreground": "#ececf1", "--primary": "#a78bfa" }))).toEqual({
    background: "#0b0b0e",
    foreground: "#ececf1",
    cursor: "#a78bfa",
    cursorAccent: "#0b0b0e",
    selectionBackground: "#a78bfa55",
  });
  expect(terminalTheme(css({ "--primary": "oklch(0.7 0.1 300 / 40%)" })).selectionBackground).toBe("oklch(0.7 0.1 300 / 40%)");
});

it("keeps the task of a focused terminal", () => {
  setFocus("terminal:3f9a1c2e", "task:eng-482");
  expect(taskOf("terminal:3f9a1c2e")).toBe("task:eng-482");
});

it("puts Nerd Fonts before the app's monospace stack", () => {
  const font = terminalFont("ui-monospace");
  expect(font.startsWith('"MesloLGS NF"')).toBe(true);
  expect(font.endsWith("ui-monospace")).toBe(true);
});
