import { FileText } from "lucide-react";
import { expect, it } from "vitest";
import { panel, panels, registerPanel } from "./registry";

it("registers panels by id, a second registration replacing the first", () => {
  const component = () => null;
  registerPanel({ id: "pr", title: "PR", icon: FileText, component, defaultPosition: "right" });
  registerPanel({ id: "diff", title: "Diff", icon: FileText, component, defaultPosition: "right-bottom" });
  registerPanel({ id: "pr", title: "Pull request", icon: FileText, component, defaultPosition: "right" });
  expect(panels().map((p) => p.id)).toEqual(["pr", "diff"]);
  expect(panel("pr")?.title).toBe("Pull request");
});

it("unregisters a panel only while it is still the registered one", () => {
  const component = () => null;
  const off = registerPanel({ id: "x", title: "X", icon: FileText, component, defaultPosition: "right" });
  registerPanel({ id: "x", title: "X2", icon: FileText, component, defaultPosition: "right" });
  off();
  expect(panel("x")?.title).toBe("X2");
});
