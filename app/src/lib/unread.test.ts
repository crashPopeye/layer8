import { expect, it } from "vitest";
import { nextUnread } from "./unread";

it("marks a session unread when its turn ends idle out of focus, until it is focused or works again", () => {
  const m = (status: string) => new Map([["session:a", status]]);
  const none = new Set<string>();
  const a = new Set(["session:a"]);
  expect(nextUnread(none, m("running"), m("idle"), "task:t")).toEqual(a);
  expect(nextUnread(none, m("running"), m("idle"), "session:a")).toEqual(none);
  expect(nextUnread(none, m("running"), m("waiting"), "task:t")).toEqual(none);
  expect(nextUnread(a, m("idle"), m("idle"), "task:t")).toEqual(a);
  expect(nextUnread(a, m("idle"), m("idle"), "session:a")).toEqual(none);
  expect(nextUnread(a, m("idle"), m("running"), "task:t")).toEqual(none);
  expect(nextUnread(a, m("idle"), new Map(), "task:t")).toEqual(none);
});
