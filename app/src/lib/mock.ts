import { NotFound } from "./client";
import type { UiSettings } from "./keymap";
import { mockSessions, startSession } from "./mock-sessions";
import type { Action, Addr, Client, L8Event, Node, Op, Result, Summary } from "./types";
import type { PR } from "@/panels/pr/model";

const schema = (required: string[], properties: Record<string, unknown>) => ({ type: "object", required, properties });

const actions: Record<string, Action> = {
  "add-project": {
    name: "add-project",
    help: "Add a local git repository as a project",
    args: schema(["path"], { path: { type: "string" }, name: { type: "string" } }),
  },
  "create-task": {
    name: "create-task",
    help: "Create a task with its own branch, worktree and artifacts folder",
    args: schema([], {
      title: { type: "string" },
      prompt: { type: "string", description: "First message of the task; a short title and the branch name are generated from it unless given" },
      slug: { type: "string", description: "Short id for the address, branch and folders, by default the title's words and four random characters" },
      base: { type: "string", description: "Branch to start from, defaults to the project's default branch" },
      branch: { type: "string", description: "Branch name, such as fix/invoice-rounding; defaults to the slug, behind the kind of work (feature/, fix/, refactor/, doc/, test/ or chore/) when both are generated from prompt" },
    }),
  },
  "create-subtask": {
    name: "create-subtask",
    help: "Create a child task stacked on this one",
    args: schema(["name"], {
      name: { type: "string", description: "Short name, becomes the last part of the address" },
      base: { type: "string", description: "Sibling sub-task name or branch to stack on, defaults to this task's branch" },
    }),
  },
  "rename-project": { name: "rename", help: "Rename the project", args: schema(["name"], { name: { type: "string" } }) },
  move: {
    name: "move",
    help: "Move the item in front of a sibling, or to the end",
    args: { type: "object", properties: { before: { type: "string", description: "Address of the sibling to move in front of; empty moves it to the end" } } },
  },
  "remove-project": { name: "remove", help: "Remove the project from layer8, archiving its live tasks; the repository, branches and artifacts stay" },
  done: { name: "done", help: "Mark the task done; its worktree stays" },
  "refresh-pr": { name: "refresh-pr", help: "Find the branch's pull request on GitHub and read its state, checks and review threads now" },
  "set-stages": {
    name: "set-stages",
    help: "Set the ordered list of task statuses; omit stages to restore the default",
    args: { type: "object", properties: { stages: { type: "array", items: { type: "string" } } } },
  },
  "set-vim-keys": {
    name: "set-vim-keys",
    help: "Turn the vim-style keys (j, k, h, l, gg, G, ⌃d, ⌃u, ⏎ outside text fields) on or off",
    args: { type: "object", required: ["on"], properties: { on: { type: "boolean" } } },
  },
  "set-vim-editor": {
    name: "set-vim-editor",
    help: "Turn vim mode in the message box on or off",
    args: { type: "object", required: ["on"], properties: { on: { type: "boolean" } } },
  },
  "set-label-mode": {
    name: "set-label-mode",
    help: "Turn the keyboard labels (⌘;, and f or y outside text fields) that press things and copy from the chat on or off",
    args: { type: "object", required: ["on"], properties: { on: { type: "boolean" } } },
  },
  "pin-panel": {
    name: "pin-panel",
    help: "Pin a panel to the menu at the top of the sidebar, or unpin it",
    args: schema(["panel", "on"], { panel: { type: "string", minLength: 1, description: "Panel id, such as pr" }, on: { type: "boolean" } }),
  },
  reopen: { name: "reopen", help: "Make the task active again, restoring its worktree" },
  archive: {
    name: "archive",
    help: "Archive the task and its sub-tasks, removing their worktrees and keeping branches and artifacts",
  },
  "remove-task": {
    name: "remove",
    help: "Delete the task and its sub-tasks from layer8 for good, stopping their sessions and removing their worktrees; branches and artifacts stay",
  },
  rename: {
    name: "rename",
    help: "Change the task's title; its slug, branch and worktree stay",
    args: schema(["title"], { title: { type: "string", minLength: 1 } }),
  },
  open: {
    name: "open",
    help: "Open the worktree in the terminal, the editor or Finder",
    args: schema(["target"], { target: { enum: ["terminal", "editor", "finder"] } }),
  },
  "open-folder": {
    name: "open-folder",
    help: "Open the task folder, where artifacts are stored, in the terminal, the editor or Finder",
    args: schema(["target"], { target: { enum: ["terminal", "editor", "finder"] } }),
  },
  write: {
    name: "write",
    help: "Replace the artifact's content, creating it if needed",
    args: schema(["content"], { content: { type: "string" } }),
  },
  delete: { name: "delete", help: "Delete the artifact" },
  reveal: { name: "reveal", help: "Show the artifact in Finder" },
  "run-workflow": {
    name: "run-workflow",
    help: "Run a workflow on this task, starting its first step",
    args: schema(["workflow"], { workflow: { type: "string" }, autopilot: { type: "boolean" }, prompt: { type: "string" } }),
  },
  "set-autopilot": {
    name: "set-autopilot",
    help: "Turn autopilot on or off for the running workflow",
    args: schema(["autopilot"], { autopilot: { type: "boolean" } }),
  },
  advance: { name: "advance", help: "Mark the current workflow step finished here" },
  "next-step": { name: "next-step", help: "Start the next workflow step" },
  "stop-workflow": { name: "stop-workflow", help: "Stop the workflow; its sessions keep running" },
};

const workflows: Record<string, { name: string; skill: string; model?: string; fanout?: "subtasks" }[]> = {
  feature: [
    { name: "plan", skill: "layer8:plan", model: "opus" },
    { name: "implement", skill: "layer8:implement", fanout: "subtasks" },
    { name: "describe-pr", skill: "layer8:describe-pr", fanout: "subtasks" },
  ],
  "quick-fix": [
    { name: "implement", skill: "layer8:implement" },
    { name: "describe-pr", skill: "layer8:describe-pr" },
  ],
};

const mockPR = (number: number, p: Partial<PR>): PR => ({
  number,
  url: `https://github.com/acme/api-gateway/pull/${number}`,
  state: "open",
  draft: false,
  base: "main",
  mergeable: "mergeable",
  reviewDecision: "review_required",
  checksState: "success",
  checks: [],
  unresolvedThreads: 0,
  threads: [],
  ...p,
});

/** The pull request of each demo task, keyed by slug. */
const mockPRs: Record<string, PR> = {
  "eng-482--pr1-store": mockPR(41, { state: "merged", reviewDecision: "approved", checks: [{ name: "test", state: "success", url: "" }] }),
  "eng-482--pr2-middleware": mockPR(42, {
    base: "eng-482-pr1-store",
    checksState: "failure",
    checks: [
      { name: "test", state: "failure", url: "", logTail: "--- FAIL: TestLimit (0.01s)\n    ratelimit_test.go:31: got 200, want 429" },
      { name: "lint", state: "success", url: "" },
    ],
  }),
  "eng-482--pr3-docs": mockPR(43, { draft: true, base: "eng-482-pr2-middleware", checksState: "pending", checks: [{ name: "test", state: "pending", url: "" }] }),
};

/** The other pull requests of each demo task, keyed by slug. */
const mockLinkedPRs: Record<string, PR[]> = {
  "eng-482": [
    mockPR(44, {
      title: "Fix flaky limiter test",
      head: "fix-flaky",
      checksState: "failure",
      checks: [{ name: "test", state: "failure", url: "", logTail: "--- FAIL: TestBurst (2.00s)\n    burst_test.go:18: timed out" }],
    }),
  ],
};

interface Run {
  workflow: string;
  autopilot: boolean;
  step: number;
  status: "running" | "waiting" | "done" | "stopped";
  sessions: string[];
}

const runActions: Record<Run["status"], string[]> = {
  running: ["advance", "set-autopilot", "stop-workflow"],
  waiting: ["next-step", "set-autopilot", "stop-workflow"],
  done: ["run-workflow"],
  stopped: ["run-workflow"],
};

const defaultStages = ["Todo", "In progress", "In review", "Done"];

const setStage = (stages: string[]): Action => ({
  name: "set-stage",
  help: "Set the task's status from the user's list; an empty stage clears it",
  args: schema(["stage"], { stage: { enum: [...stages, ""], description: "Status name; empty clears it" } }),
});

const taskActions: Record<string, string[]> = {
  active: ["create-subtask", "done", "archive", "remove-task", "open", "open-folder", "rename", "move", "set-stage", "refresh-pr"],
  done: ["reopen", "archive", "remove-task", "open", "open-folder", "rename", "move", "set-stage"],
  archived: ["reopen", "remove-task"],
};

const mediaTypes: Record<string, string> = {
  md: "text/markdown",
  html: "text/html",
  svg: "image/svg+xml",
  png: "image/png",
  json: "application/json",
  go: "text/plain",
};

const mediaType = (name: string) => mediaTypes[name.split(".").pop()!.toLowerCase()] ?? "text/plain";

interface Task {
  slug: string;
  title: string;
  project: string;
  branch: string;
  base: string;
  status: string;
  stage: string;
}

const demoFiles: Record<string, string> = {
  "README.md": "# api-gateway\n\nThe public HTTP entry point.\n\n```sh\ngo run ./cmd/gateway\n```\n",
  "go.mod": "module example.com/api-gateway\n\ngo 1.26\n",
  "cmd/gateway/main.go":
    'package main\n\nimport "example.com/api-gateway/internal/http"\n\nfunc main() {\n\thttp.Serve(":8080")\n}\n',
  "internal/http/ratelimit.go":
    'package http\n\n// Limit wraps next with a token bucket per API key.\nfunc Limit(next Handler) Handler {\n\treturn func(w ResponseWriter, r *Request) {\n\t\tif !bucket(r).Allow() {\n\t\t\tw.Header().Set("Retry-After", "1")\n\t\t\tError(w, "slow down", 429)\n\t\t\treturn\n\t\t}\n\t\tnext(w, r)\n\t}\n}\n',
};

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "task";

const randomSlug = (title: string) => {
  const words = slugify(title);
  const prefix = words.length > 40 ? words.slice(0, 41).replace(/-[^-]*$/, "").slice(0, 40) : words;
  const suffix = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
  return `${prefix}-${suffix}`;
};

const addrOf = (slug: string): Addr => `task:${slug.replaceAll("--", "/")}`;
const slugOf = (addr: Addr) => addr.slice("task:".length).replaceAll("/", "--");
const rootOf = (slug: string) => slug.split("--")[0];
const projectOf = (t: Task): Addr => (t.project ? `project:${t.project}` : "app");
/** Puts key in front of before in map, or last when before is empty; false when before is not a key that same accepts. */
function moveKey<V>(map: Map<string, V>, key: string, before: string, same: (k: string) => boolean): boolean {
  if (before && (!map.has(before) || !same(before))) return false;
  const entries = [...map].filter(([k]) => k !== key);
  const at = before ? entries.findIndex(([k]) => k === before) : entries.length;
  entries.splice(at, 0, [key, map.get(key)!]);
  map.clear();
  entries.forEach(([k, v]) => map.set(k, v));
  return true;
}

const parentOf = (t: Task): Addr => (t.slug.includes("--") ? addrOf(t.slug.slice(0, t.slug.lastIndexOf("--"))) : projectOf(t));

/** Returns an in-memory Client serving the app, project, task and artifact kinds the way layer8d does, after applying seed; ui adds fields to ui:settings, delay slows every call. */
export function mockClient(seed: Op[] = [], ui: Omit<UiSettings, "stages"> = {}, { delay = 0 } = {}): Client {
  const projects = new Map<string, string>();
  const tasks = new Map<string, Task>();
  const artifacts = new Map<string, { content: string; modified: string }>();
  const listeners = new Set<(e: L8Event) => void>();
  const emit = (addrs: Addr[]) => listeners.forEach((l) => l({ type: "node", data: { addrs: [...new Set(addrs)] } }));
  const sessions = mockSessions((e) => listeners.forEach((l) => l(e)));
  const runs = new Map<string, Run>();
  let stages = defaultStages;
  let vimKeys = ui.vimKeys ?? true;
  let vimEditor = ui.vimEditor ?? false;
  let labelMode = ui.labelMode ?? false;
  let pinnedPanels = ui.pinnedPanels ?? [];

  function subProgress(sub: Summary, done: boolean) {
    const session = sessions.children(sub.addr).at(-1)?.addr.slice("session:".length) ?? "";
    const state = done || sub.status === "done" ? "done" : session ? "running" : "pending";
    return [sub.addr, { state, session, error: "" }] as const;
  }

  function workflowField(addr: Addr, r: Run, subs: Summary[]) {
    const steps = workflows[r.workflow].map((st, i) => {
      const state = i < r.step || r.status === "done" ? "done" : i > r.step ? "" : r.status === "waiting" ? "done" : r.status;
      if (st.fanout && subs.length > 0)
        return { ...st, progress: state ? Object.fromEntries(subs.map((sub) => subProgress(sub, state === "done"))) : {} };
      return { ...st, progress: state ? { [addr]: { state, session: r.sessions[i], error: "" } } : {} };
    });
    const next = r.status === "waiting" ? workflows[r.workflow][r.step + 1].name : "";
    return { name: r.workflow, task: addr, step: steps[r.step].name, status: r.status, autopilot: r.autopilot, next, progress: steps[r.step].progress, steps };
  }

  function startStep(n: Node, r: Run, prompt = ""): Result {
    const st = workflows[r.workflow][r.step];
    const started = sessions.run(n, "start-session", { skill: st.skill, title: st.name, model: st.model, prompt })!;
    r.sessions[r.step] = started.addr.slice("session:".length);
    r.status = "running";
    return started;
  }

  const taskList = (where: (t: Task) => boolean): Summary[] =>
    [...tasks.values()].filter(where).map((t) => ({ addr: addrOf(t.slug), kind: "task", title: t.title, status: t.status, ...(t.stage && { stage: t.stage }) }));
  const artifactList = (root: string): Summary[] =>
    [...artifacts.keys()]
      .filter((k) => k.startsWith(root + "/"))
      .sort()
      .map((k) => ({ addr: `artifact:${k}`, kind: "artifact", title: k.slice(root.length + 1) }));

  function get(addr: Addr): Node {
    const [kind, path = ""] = addr.split(/:(.*)/s);
    if (addr === "app") {
      const children = [
        ...[...projects.keys()].map((name) => ({ addr: `project:${name}`, kind: "project", title: name })),
        ...Object.keys(workflows).map((name) => ({ addr: `workflow:${name}`, kind: "workflow", title: name })),
        ...taskList((t) => !t.project && !t.slug.includes("--")),
      ];
      return { addr, kind: "app", title: "layer8", fields: { version: "mock" }, children, actions: [actions["add-project"]] };
    }
    if (kind === "project" && projects.has(path)) {
      const children = taskList((t) => t.project === path && !t.slug.includes("--"));
      return {
        addr,
        kind,
        title: path,
        fields: { path: projects.get(path), defaultBranch: "main" },
        children,
        actions: [actions["create-task"], actions["rename-project"], actions.move, actions["remove-project"]],
      };
    }
    if (kind === "workflow" && workflows[path]) return { addr, kind, title: path, fields: { steps: workflows[path] }, children: [], actions: [] };
    if (addr === "ui:settings")
      return { addr, kind: "ui", title: "settings", fields: { ...ui, vimKeys, vimEditor, labelMode, stages, pinnedPanels }, children: [], actions: [actions["set-stages"], actions["set-vim-keys"], actions["set-vim-editor"], actions["set-label-mode"], actions["pin-panel"]] };
    if (addr === "usage") return { addr, kind: "usage", title: "usage", fields: mockUsage(), children: [], actions: [] };
    const session = kind === "session" ? sessions.get(addr) : undefined;
    if (session) return session;
    const t = kind === "task" ? tasks.get(slugOf(addr)) : undefined;
    if (t) {
      const root = rootOf(t.slug);
      const r = runs.get(t.slug);
      const subs = taskList((s) => s.slug.startsWith(t.slug + "--") && !s.slug.slice(t.slug.length + 2).includes("--"));
      return {
        addr,
        kind,
        title: t.title,
        fields: {
          slug: t.slug,
          branch: t.branch,
          base: t.base,
          status: t.status,
          worktree: `/mock/worktrees/${t.project}/${t.slug}`,
          artifacts: `/mock/tasks/${root}`,
          artifactFiles: artifactList(root),
          project: projectOf(t),
          parent: parentOf(t),
          createdBy: "user",
          pr: mockPRs[t.slug] ?? null,
          prs: [...tasks.values()]
            .filter((s) => s.slug.startsWith(t.slug + "--") && mockPRs[s.slug])
            .sort((a, b) => a.slug.localeCompare(b.slug))
            .map((s) => ({ addr: addrOf(s.slug), title: s.title, pr: mockPRs[s.slug] })),
          linkedPrs: [...tasks.values()]
            .filter((s) => s.slug === t.slug || s.slug.startsWith(t.slug + "--"))
            .flatMap((s) => (mockLinkedPRs[s.slug] ?? []).map((pr) => ({ addr: addrOf(s.slug), title: pr.title ?? s.title, pr }))),
          ...(r && { workflow: workflowField(addr, r, subs) }),
        },
        children: [...subs, ...sessions.children(addr), ...(t.slug === root ? artifactList(root) : [])],
        actions: [
          ...taskActions[t.status].filter((a) => t.project || a !== "reopen").map((a) => (a === "set-stage" ? setStage(stages) : actions[a])),
          ...(t.status === "active" ? [startSession, ...(r ? runActions[r.status] : ["run-workflow"]).map((a) => actions[a])] : []),
        ],
      };
    }
    if (kind === "artifact" && tasks.has(path.split("/")[0])) {
      const a = artifacts.get(path);
      const rel = path.slice(path.indexOf("/") + 1);
      const fields: Record<string, unknown> = { task: addrOf(path.split("/")[0]), path: `/mock/tasks/${path}`, exists: !!a };
      if (a)
        Object.assign(fields, {
          size: a.content.length,
          modified: a.modified,
          type: mediaType(rel),
          url: `/api/artifact?addr=${encodeURIComponent(addr)}`,
        });
      return { addr, kind, title: rel, fields, children: [], actions: a ? [actions.write, actions.delete, actions.reveal] : [actions.write] };
    }
    throw new NotFound(`not found: ${addr}`);
  }

  function summaries(addr: Addr, depth: number): Summary[] {
    if (depth <= 0) return [];
    return get(addr).children.map((c) => {
      const children = summaries(c.addr, depth - 1);
      return children.length ? { ...c, children } : c;
    });
  }

  function create(t: Task): Result {
    if (tasks.has(t.slug)) return { ok: false, addr: addrOf(t.slug), message: `task ${addrOf(t.slug)} already exists` };
    tasks.set(t.slug, t);
    return { ok: true, addr: addrOf(t.slug), message: `created ${addrOf(t.slug)} on branch ${t.branch} from ${t.base}` };
  }

  function applyProject(n: Node, action: string, args: Record<string, any>): Result {
    const name = n.title;
    const owned = [...tasks.values()].filter((t) => t.project === name);
    if (action === "remove") {
      owned.forEach((t) => ((t.status = "archived"), (t.project = "")));
      projects.delete(name);
      return { ok: true, addr: "app", message: `removed project ${name}` };
    }
    const next = String(args.name ?? "");
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(next))
      return { ok: false, addr: n.addr, message: `invalid project name "${next}": use letters, digits, '.', '_' and '-'` };
    if (projects.has(next)) return { ok: false, addr: n.addr, message: `project "${next}" already exists` };
    const renamed = [...projects].map(([k, v]): [string, string] => [k === name ? next : k, v]);
    projects.clear();
    renamed.forEach(([k, v]) => projects.set(k, v));
    owned.forEach((t) => (t.project = next));
    return { ok: true, addr: `project:${next}`, message: `renamed ${name} to ${next}` };
  }

  function apply(n: Node, action: string, args: Record<string, any>): Result {
    if (n.kind === "project" && (action === "rename" || action === "remove")) return applyProject(n, action, args);
    if (action === "move") {
      const before = String(args.before ?? "");
      const moved =
        n.kind === "project"
          ? moveKey(projects, n.title, before.startsWith("project:") ? before.slice("project:".length) : before, () => true)
          : moveKey(tasks, slugOf(n.addr), before && slugOf(before), (k) => parentOf(tasks.get(k)!) === parentOf(tasks.get(slugOf(n.addr))!));
      if (!moved) return { ok: false, addr: n.addr, message: "can only move in front of a sibling" };
      return { ok: true, addr: n.addr, message: before ? `moved ${n.addr} in front of ${before}` : `moved ${n.addr} to the end` };
    }
    const ok = (message: string, addr = n.addr) => ({ ok: true, addr, message });
    const t = tasks.get(slugOf(n.addr));
    switch (action) {
      case "add-project": {
        const path = String(args.path ?? "").replace(/\/+$/, "");
        if (!path.startsWith("/")) return { ok: false, addr: n.addr, message: `path must be absolute: "${path}"` };
        const name = args.name || path.split("/").pop()!;
        if (projects.has(name)) return { ok: false, addr: n.addr, message: `project "${name}" already exists` };
        projects.set(name, path);
        return ok(`added project ${name}`, `project:${name}`);
      }
      case "create-task": {
        const title = args.title?.trim() || String(args.prompt ?? "").trim().split("\n")[0].slice(0, 60) || "Task";
        let slug = args.slug ? slugify(args.slug) : randomSlug(title);
        while (!args.slug && tasks.has(slug)) slug = randomSlug(title);
        return create({
          slug,
          title,
          project: n.title,
          branch: args.branch || slug,
          base: args.base || "main",
          status: "active",
          stage: stages[0],
        });
      }
      case "create-subtask": {
        const slug = `${t!.slug}--${slugify(args.name)}`;
        const sibling = args.base && tasks.get(`${t!.slug}--${slugify(args.base)}`);
        const base = sibling ? sibling.branch : args.base || t!.branch;
        return create({
          slug,
          title: args.name,
          project: t!.project,
          branch: `${t!.branch}-${slugify(args.name)}`,
          base,
          status: "active",
          stage: stages[0],
        });
      }
      case "done":
      case "reopen":
        t!.status = action === "done" ? "done" : "active";
        return ok(`${n.addr} is ${t!.status}`);
      case "archive": {
        const subtree = [...tasks.values()].filter((s) => s.status !== "archived" && (s.slug === t!.slug || s.slug.startsWith(t!.slug + "--")));
        const archived = subtree.map((s) => ({ addr: addrOf(s.slug), status: s.status }));
        subtree.forEach((s) => (s.status = "archived"));
        return { ...ok(`archived ${subtree.length} task(s); branches and artifacts kept`), data: { archived } };
      }
      case "remove": {
        const removed = [...tasks.keys()].filter((slug) => slug === t!.slug || slug.startsWith(t!.slug + "--"));
        removed.forEach((slug) => tasks.delete(slug));
        return { ...ok(`removed ${removed.length} task(s); branches and artifacts kept`), data: { removed: removed.map(addrOf) } };
      }
      case "rename": {
        const title = String(args.title ?? "").trim();
        if (!title) return { ok: false, addr: n.addr, message: "title is empty" };
        t!.title = title;
        return ok(`${n.addr} renamed to "${title}"`);
      }
      case "set-stage":
        if (![...stages, ""].includes(args.stage))
          return { ok: false, addr: n.addr, message: `${n.addr} set-stage: args.stage must be one of ${[...stages, ""].map((v) => `"${v}"`).join(", ")}` };
        t!.stage = args.stage;
        return ok(t!.stage ? `${n.addr} status set to "${t!.stage}"` : `${n.addr} has no status`);
      case "set-stages": {
        const next = ((args.stages as string[] | undefined) ?? defaultStages).map((v) => v.trim());
        if (next.length === 0) return { ok: false, addr: n.addr, message: "the status list is empty" };
        const blank = next.indexOf("");
        if (blank >= 0) return { ok: false, addr: n.addr, message: `status ${blank + 1} is blank` };
        const twice = next.find((v, i) => next.indexOf(v) !== i);
        if (twice) return { ok: false, addr: n.addr, message: `status "${twice}" is listed twice` };
        stages = next;
        return ok("task statuses saved");
      }
      case "set-vim-keys":
        if (typeof args.on !== "boolean") return { ok: false, addr: n.addr, message: "set-vim-keys: args.on is required" };
        vimKeys = args.on;
        return ok(vimKeys ? "vim keys turned on" : "vim keys turned off");
      case "set-vim-editor":
        if (typeof args.on !== "boolean") return { ok: false, addr: n.addr, message: "set-vim-editor: args.on is required" };
        vimEditor = args.on;
        return ok(vimEditor ? "vim mode in the message box turned on" : "vim mode in the message box turned off");
      case "set-label-mode":
        if (typeof args.on !== "boolean") return { ok: false, addr: n.addr, message: "set-label-mode: args.on is required" };
        labelMode = args.on;
        return ok(labelMode ? "keyboard labels turned on" : "keyboard labels turned off");
      case "pin-panel":
        if (!args.panel || typeof args.on !== "boolean") return { ok: false, addr: n.addr, message: "pin-panel: args.panel and args.on are required" };
        if (!args.on) pinnedPanels = pinnedPanels.filter((id) => id !== args.panel);
        else if (!pinnedPanels.includes(args.panel)) pinnedPanels = [...pinnedPanels, args.panel];
        return ok(`${args.on ? "pinned" : "unpinned"} ${args.panel}`);
      case "refresh-pr":
        return mockPRs[t!.slug] ? ok(`refreshed PR #${mockPRs[t!.slug].number}`) : ok(`no pull request from ${t!.branch}`);
      case "open":
        return ok(`opened ${n.fields!.worktree} in ${args.target}`);
      case "open-folder":
        return ok(`opened ${n.fields!.artifacts} in ${args.target}`);
      case "reveal":
        return ok(`revealed ${n.fields!.path} in Finder`);
      case "write":
        artifacts.set(n.addr.slice("artifact:".length), { content: args.content, modified: new Date().toISOString() });
        return ok(`wrote ${args.content.length} bytes to ${n.addr}`);
      case "run-workflow": {
        if (!workflows[args.workflow]) return { ok: false, addr: n.addr, message: `no workflow "${args.workflow}"` };
        const r: Run = { workflow: args.workflow, autopilot: !!args.autopilot, step: 0, status: "running", sessions: [] };
        runs.set(t!.slug, r);
        return startStep(n, r, args.prompt);
      }
      case "set-autopilot":
        runs.get(t!.slug)!.autopilot = !!args.autopilot;
        return ok(`autopilot ${args.autopilot ? "on" : "off"}`);
      case "stop-workflow":
        runs.get(t!.slug)!.status = "stopped";
        return ok("workflow stopped");
      case "next-step": {
        const r = runs.get(t!.slug)!;
        r.step++;
        return startStep(n, r);
      }
      case "advance": {
        const r = runs.get(t!.slug)!;
        if (r.step === workflows[r.workflow].length - 1) r.status = "done";
        else if (r.autopilot) {
          r.step++;
          return startStep(n, r);
        } else r.status = "waiting";
        return ok(`workflow ${r.status}`);
      }
      case "delete":
        artifacts.delete(n.addr.slice("artifact:".length));
        return ok(`deleted ${n.addr}`);
    }
    return sessions.run(n, action, args) ?? { ok: false, addr: n.addr, message: `${n.addr} has no action "${action}"` };
  }

  function run(op: Op): Result {
    let n: Node;
    try {
      n = get(op.target);
    } catch (e) {
      return { ok: false, addr: op.target, message: (e as Error).message };
    }
    if (!n.actions.some((a) => a.name === op.action))
      return { ok: false, addr: op.target, message: `${op.target} has no action "${op.action}"` };
    const r = apply(n, op.action, (op.args ?? {}) as Record<string, any>);
    if (r.ok) emit(["app", n.addr, r.addr, ...[...projects.keys()].map((p) => `project:${p}`), ...[...tasks.keys()].map(addrOf)]);
    return r;
  }

  function raw(path: string): Blob {
    const url = new URL(path, "http://mock");
    if (url.pathname === "/api/artifact") {
      const key = (url.searchParams.get("addr") ?? "").slice("artifact:".length);
      const a = artifacts.get(key);
      if (!a) throw new Error("not found");
      return new Blob([a.content], { type: mediaType(key) });
    }
    if (url.pathname === "/api/file" && tasks.has(slugOf(url.searchParams.get("task") ?? ""))) {
      const rel = (url.searchParams.get("path") ?? ".").replace(/^\.$/, "");
      if (rel in demoFiles) return new Blob([demoFiles[rel]], { type: mediaType(rel) });
      const prefix = rel ? rel + "/" : "";
      const entries = new Map<string, { name: string; dir: boolean; size: number }>();
      for (const [p, content] of Object.entries(demoFiles)) {
        if (!p.startsWith(prefix)) continue;
        const [name, ...rest] = p.slice(prefix.length).split("/");
        entries.set(name, { name, dir: rest.length > 0, size: rest.length ? 0 : content.length });
      }
      if (entries.size === 0) throw new Error("not found");
      const list = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
      return new Blob([JSON.stringify(list)], { type: "application/json" });
    }
    throw new Error(`not found: ${path}`);
  }

  seed.forEach(run);

  return {
    mode: "mock",
    label: "mock",
    getNode: async (addr, depth = 1) => {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      return { ...get(addr), children: summaries(addr, depth) };
    },
    getJSON: async <T>(path: string) => {
      if (path.startsWith("/api/files?")) return { files: Object.keys(demoFiles).sort(), truncated: false } as T;
      const body = sessions.json(path);
      if (body === undefined) throw new Error(`${path.split("?")[0]} needs a running layer8d`);
      return body as T;
    },
    doOps: async (ops) => {
      if (delay) await new Promise((r) => setTimeout(r, delay));
      return ops.map(run);
    },
    raw: async (path) => raw(path),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const plan = `# Plan: rate-limit uploads

Wrap upload routes with a token bucket keyed by API key. A 429 carries \`Retry-After\`.

| PR | Scope | Base |
|---|---|---|
| pr1-store | bucket store | main |
| pr2-middleware | middleware | pr1-store |
| pr3-docs | docs | pr2-middleware |

\`\`\`mermaid
flowchart LR
  R[request] --> L{bucket.Allow}
  L -- yes --> N[next]
  L -- no --> E[429 Retry-After]
\`\`\`

\`\`\`go
if !b.Allow(key) {
	w.Header().Set("Retry-After", "1")
	http.Error(w, "slow down", 429)
	return
}
\`\`\`

- [x] research
- [ ] implement
`;

const mockup = `<!doctype html><html><body style="font:14px system-ui;background:#111;color:#eee;padding:16px">
<h3>Upload limits</h3><p>Remaining: <b id="n">10</b> uploads this minute.</p>
<button onclick="n.textContent=Math.max(0,n.textContent-1)">Upload</button></body></html>`;

/** A small demo tree so the panels have something to show in mock mode. */
export const demoSeed: Op[] = [
  { target: "app", action: "add-project", args: { path: "/Users/me/src/api-gateway" } },
  { target: "app", action: "add-project", args: { path: "/Users/me/src/web-app" } },
  { target: "project:api-gateway", action: "create-task", args: { title: "ENG-470 Retry webhooks", slug: "eng-470" } },
  { target: "task:eng-470", action: "done" },
  { target: "project:api-gateway", action: "create-task", args: { title: "ENG-482 Rate-limit uploads", slug: "eng-482" } },
  { target: "task:eng-482", action: "create-subtask", args: { name: "pr1-store" } },
  { target: "task:eng-482", action: "create-subtask", args: { name: "pr2-middleware", base: "pr1-store" } },
  { target: "task:eng-482", action: "create-subtask", args: { name: "pr3-docs", base: "pr2-middleware" } },
  { target: "task:eng-482/pr1-store", action: "done" },
  {
    target: "task:eng-482/pr2-middleware",
    action: "start-session",
    args: {
      prompt: "/implement-plan pr2 — follow the plan, stop before pushing.",
      title: "Implement",
      model: "opus",
      effort: "high",
      permissionMode: "acceptEdits",
    },
  },
  { target: "task:eng-482", action: "run-workflow", args: { workflow: "feature" } },
  { target: "task:eng-482", action: "advance" },
  { target: "task:eng-482", action: "next-step" },
  { target: "project:web-app", action: "create-task", args: { title: "ENG-501 Upload progress UI", slug: "eng-501" } },
  { target: "task:eng-501", action: "run-workflow", args: { workflow: "feature", autopilot: true, prompt: "Show a progress bar while files upload." } },
  { target: "task:eng-501", action: "advance" },
  {
    target: "artifact:eng-482/01-ticket.md",
    action: "write",
    args: { content: "# ENG-482 Rate-limit uploads\n\nUploads need a per-key limit.\n" },
  },
  { target: "artifact:eng-482/05-plan.md", action: "write", args: { content: plan } },
  { target: "artifact:eng-482/mockup-limits.html", action: "write", args: { content: mockup } },
];

function mockUsage() {
  const now = Math.floor(Date.now() / 1000);
  const at = new Date().toISOString();
  const tokens = (input: number, output: number, cacheRead: number) => ({ input, output, cacheRead, cacheWrite: Math.round(cacheRead / 20) });
  return {
    limits: [
      { harness: "claude", window: "5h", usedPercent: 42, resetsAt: now + 2 * 3600 + 14 * 60, at },
      { harness: "claude", window: "weekly", usedPercent: 76, resetsAt: now + 3 * 86400, at },
      { harness: "codex", window: "5h", usedPercent: 8, resetsAt: now + 4 * 3600, at },
    ],
    today: [
      { session: "session:mock0001", task: "task:eng-482", title: "Implement", harness: "claude", ...tokens(3200, 48_000, 2_100_000) },
      { session: "session:mock0002", task: "task:eng-482", title: "Review", harness: "codex", ...tokens(900, 6100, 120_000) },
      { session: "session:mock0003", task: "task:eng-501", title: "Research", harness: "claude", ...tokens(400, 9800, 310_000) },
    ],
  };
}
