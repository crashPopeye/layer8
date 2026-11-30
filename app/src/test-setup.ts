import { vi } from "vitest";

Blob.prototype.text ??= function (this: Blob) {
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.readAsText(this);
  });
};

vi.mock("mermaid", () => ({
  default: { initialize: () => {}, render: async (id: string) => ({ svg: `<svg id="${id}"></svg>` }) },
}));
