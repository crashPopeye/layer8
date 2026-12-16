---
title: Panel + get + do
description: The idea layer8 is built on. get reads any node, do applies an action, and a panel is a function of the two.
---

Everything in layer8 is a **node**: a task, a session, a pull request's task, the theme, the window's layout. `get` reads a node and tells you which actions are valid on it now; `do` applies one of those actions. A **panel** is only a function of the two: it draws what `get` returns and calls `do` when you click.

The same two verbs serve the window, the command line, agents and plugins. So you can build the interface you want, or ask an agent to build it for you.

```mermaid
flowchart LR
  W[Window panels] <--> V
  CLI[layer8 CLI] <--> V
  AG[Agents] <--> V
  PL[Your plugins] <--> V
  V{{get and do}} <--> N[(Node tree)]
```

## get: read any node

Give `get` an address. You receive the node's fields, its children and its valid actions.

```sh
layer8 get task:fix-invoice-rounding
```

```text
task:fix-invoice-rounding  Fix invoice rounding
  ahead: 2
  base: main
  branch: fix-invoice-rounding
  changes: {"added":41,"deleted":12,"files":3}
  link: {"label":"ENG-482","url":"https://linear.app/acme/issue/ENG-482"}
  pr: {"number":214,"state":"open","checksState":"failure","unresolvedThreads":2,…}
  project: project:billing-api
  stage: In review
  status: active
  …
children:
  session:bb757469  Implement the fix  [idle]
actions:
  create-subtask {name, base?} — Create a child task stacked on this one
  done — Mark the task done; its worktree stays
  set-stage {stage} — Set the task's status from the user's list; an empty stage clears it
  start-session {effort?, harness?, model?, permissionMode?, prompt?, skill?, title?} — Start an agent session in this task's worktree
  run-workflow {workflow, autopilot?, prompt?} — Run a workflow on this task, starting its first step
  …
```

Lines marked `…` are cut here. Three things to notice:

- **The actions depend on the state.** `next-step` is listed only while a workflow waits for you. `send-comments` is listed only when there are open comments. A panel can show exactly the buttons that will work.
- **Each action describes its arguments.** With `--json`, every action carries a JSON Schema. `set-stage` lists your own statuses as its allowed values.
- **It is live.** When a node changes, the daemon announces its address, and the window and plugins read it again.

## do: apply an action

`do` takes a target, an action and its arguments.

```sh
layer8 do task:fix-invoice-rounding set-stage stage="In review"
```

```text
ok task:fix-invoice-rounding: task:fix-invoice-rounding status set to "In review"
```

layer8 checks the action and its arguments before it runs anything. A mistake gets an answer you can act on:

```text
error task:fix-invoice-rounding: task:fix-invoice-rounding: action "next-step" is not available right now
error task:fix-invoice-rounding: task:fix-invoice-rounding set-stage: args.stage must be one of "Todo", "In progress", "In review", "Done", ""
```

You can send several operations in one call. Each runs on its own and returns its own result, so one failure doesn't stop the others.

## Panel: a function of get and do

This is a complete plugin. It shows your statuses as buttons for the task you have open, and highlights the current one.

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;

  function StageSwitch() {
    const focused = sdk.useNode(sdk.useFocus(), 0);
    const task = sdk.useNode(focused?.fields?.task ?? focused?.addr ?? "app", 0);
    const action = task?.actions.find((a) => a.name === "set-stage");
    if (!action) return h("p", { className: "p-3 text-muted-foreground" }, "Open a task to set its status.");

    const set = async (stage) => {
      const [result] = await sdk.do([{ target: task.addr, action: "set-stage", args: { stage } }]);
      if (!result.ok) sdk.notify(result.message, "error");
    };

    return h("div", { className: "flex h-full flex-col gap-2 p-3" },
      h("p", { className: "truncate font-medium" }, task.title),
      action.args.properties.stage.enum.filter(Boolean).map((stage) =>
        h(ui.Button, {
          key: stage,
          size: "sm",
          variant: stage === task.fields.stage ? "default" : "outline",
          onClick: () => set(stage),
        }, stage)));
  }

  sdk.registerPanel({ id: "stage-switch", title: "Status", icon: "ListChecks", component: StageSwitch });
}
```

| Line | Verb | What happens |
|---|---|---|
| `sdk.useNode(…)` | get | Reads the node, and renders again when it changes |
| `task.actions.find(…)` | get | Takes the allowed statuses from the action itself, so your own list appears |
| `sdk.do([…])` | do | Applies the action, and returns `ok` with a message |

Save it as `~/.layer8/plugins/stage-switch.js`. The window loads it within a second or two, with no build and no restart. Open it from ⌘K as **Status**.

## The same thing from four doors

Moving a task to review is one operation, whoever asks:

| Door | How |
|---|---|
| Window | Pick the status in the task's menu |
| Command line | `layer8 do task:fix-invoice-rounding set-stage stage="In review"` |
| Agent | The `do` tool with `{"ops":[{"target":"here","action":"set-stage","args":{"stage":"In review"}}]}` |
| Plugin | `sdk.do([{ target: "task:fix-invoice-rounding", action: "set-stage", args: { stage: "In review" } }])` |

layer8 records each operation with who asked for it: `user`, `cli`, `session:bb757469` or `plugin:stage-switch`. The one thing reserved for you is answering an agent's approval request.

## A worked example: a review queue

Suppose you run several agents and want one list: every task with an open pull request, across all projects. A click should open the task. One button should send an agent to fix it, and another should mark the work done.

![The layer8 window with a custom Review queue panel beside a session, a badge in the sidebar and a segment in the status bar](../../../../assets/shots/custom-panel.png)

**1. Find the data with get.** `app` lists the projects. Each `project:` node lists its tasks. Each `task:` node has the pull request in `pr`, and those of its sub-tasks in `prs`.

| Address | Field | Value |
|---|---|---|
| `app` | children | `project:billing-api`, `project:web-checkout` |
| `project:billing-api` | children | `task:fix-invoice-rounding`, `task:eng-482` |
| `task:fix-invoice-rounding` | `pr` | `{"number":214,"state":"open","checksState":"failure",…}` |
| `task:eng-482` | `pr`, `prs` | `null`, `[{"addr":"task:eng-482/pr1-store","pr":{"number":215,…}}]` |

**2. Find the buttons with get.** The task's actions include `run-workflow`, and the built-in workflow `pr-care` fixes failing checks and then answers review comments. `set-stage` moves the task.

**3. Write the panel.** One small component per node, each reading its own address:

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;
  const tone = { success: "text-ok", failure: "text-bad", pending: "text-wait" };

  async function act(target, action, args) {
    const [result] = await sdk.do([{ target, action, args }]);
    sdk.notify(result.message, result.ok ? "success" : "error");
  }

  function Row({ addr }) {
    const task = sdk.useNode(addr, 0);
    const pr = task?.fields.pr;
    if (pr?.state !== "open") return null;
    const can = (name) => task.actions.some((a) => a.name === name);
    return h("div", { className: "grid gap-2 rounded-md border bg-card p-2" },
      h("button", { className: "flex items-center gap-2 text-left", onClick: () => sdk.focus(addr) },
        h("span", { className: "min-w-0 flex-1 truncate" }, `#${pr.number} ${task.title}`),
        h("span", { className: tone[pr.checksState] }, pr.checksState)),
      h("div", { className: "flex gap-2" },
        can("run-workflow") && h(ui.Button, { size: "xs", onClick: () => act(addr, "run-workflow", { workflow: "pr-care" }) }, "Run pr-care"),
        can("set-stage") && h(ui.Button, { size: "xs", variant: "outline", onClick: () => act(addr, "set-stage", { stage: "Done" }) }, "Set Done")));
  }

  function Task({ addr }) {
    const task = sdk.useNode(addr, 0);
    const subtasks = (task?.fields.prs ?? []).map((p) => p.addr);
    return [addr, ...subtasks].map((a) => h(Row, { key: a, addr: a }));
  }

  function Project({ addr }) {
    const project = sdk.useNode(addr, 1);
    const tasks = (project?.children ?? []).filter((c) => c.kind === "task" && c.status !== "archived");
    return tasks.map((t) => h(Task, { key: t.addr, addr: t.addr }));
  }

  function ReviewQueue() {
    const app = sdk.useNode("app", 1);
    const projects = (app?.children ?? []).filter((c) => c.kind === "project");
    return h(ui.ScrollArea, { className: "h-full" },
      h("div", { className: "grid gap-2 p-3" },
        h("p", { className: "text-muted-foreground" }, "Tasks with an open pull request"),
        projects.map((p) => h(Project, { key: p.addr, addr: p.addr }))));
  }

  sdk.registerPanel({ id: "review-queue", title: "Review queue", icon: "GitPullRequest", component: ReviewQueue });
}
```

**4. Use it.** With the data above, the panel shows:

```text
Tasks with an open pull request
#214 Fix invoice rounding     failure    [Run pr-care] [Set Done]
#215 pr1-store                success    [Run pr-care] [Set Done]
```

Click **Run pr-care** on #214:

```mermaid
sequenceDiagram
  participant You
  participant P as Review queue
  participant D as layer8 daemon
  participant A as Agent session
  You->>P: Run pr-care
  P->>D: do task:fix-invoice-rounding run-workflow {workflow: "pr-care"}
  D->>A: start a session with layer8:fix-ci
  D-->>P: node changed: task:fix-invoice-rounding
  P->>D: get task:fix-invoice-rounding
  Note over P: run-workflow is no longer listed,<br/>so its button disappears
```

You wrote no code for that last step. The button follows the list of valid actions.

A longer version, with a sidebar badge and a status bar segment, is in the [cookbook](../guides/build-a-panel.md#complete-examples).

## What else you can shape

| You want to change | How | Guide |
|---|---|---|
| A badge on tasks or sessions in the sidebar | `sdk.registerBadge` in a plugin | [Build a panel](../guides/build-a-panel.md) |
| A segment in the status bar | `sdk.registerSegment` in a plugin | [Build a panel](../guides/build-a-panel.md) |
| A ⌘K command | `sdk.registerCommand` in a plugin | [Build a panel](../guides/build-a-panel.md) |
| Colours, fonts and radius | Save a theme, or `do ui:theme save` | [The window](../guides/panels.md) |
| Which panels are open, and where | Save a layout preset, or `do ui:layout save-preset` | [The window](../guides/panels.md) |
| Keys | **Settings › Keyboard shortcuts**, or `do ui:settings bind` | [The window](../guides/panels.md) |
| Links and panels pinned on tasks | **Settings › Task shortcuts**, or `add-shortcut` on one task | [Tasks](../guides/tasks.md) |
| The list of task statuses | **Settings › Task statuses**, or `do ui:settings set-stages` | [Tasks](../guides/tasks.md) |
| The steps an agent follows | A workflow file, or `do app save-workflow` | [Workflows](../guides/workflows.md) |
| What an outside service shows in layer8 | A plugin with a connection | [Plugins](../guides/plugins.md) |

Each row with a `do` is also something an agent can do for you when you ask. See [Agents that drive layer8](../guides/agents.md).

## What plugins cannot do

- **Add actions or node kinds.** A plugin registers panels, badges, segments and ⌘K commands. It combines the actions that exist.
- **Replace the built-in window.** The sidebar tree, the conversation and the diff are not plugin slots. You can put a panel next to them and a badge on their rows.
- **Run without the window.** A plugin is code in the window. When you quit the app it stops, while the daemon and your sessions keep running.
- **Answer approvals.** `allow` and `deny` are refused.
- **Hold a secret.** There is no safe place for an API key. Services that need a sign-in go through a [connection](../guides/plugins.md#connections).
- **Import packages.** A plugin is one file with no build step. React, the components and the icons come from `sdk`.

## Next

- [Build a panel](../guides/build-a-panel.md): ask an agent, or follow the tutorial.
- [Plugin SDK](../reference/plugin-sdk.md): every member of `sdk`.
- [Actions](../reference/actions.md): every action of every node.
