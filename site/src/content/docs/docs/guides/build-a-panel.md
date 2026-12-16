---
title: Build a panel
description: Ask an agent for a custom panel, or write one by hand in a single JavaScript file. Includes a tutorial and tested recipes.
---

A panel is one JavaScript file in `~/.layer8/plugins/`. Describe it to an agent and the agent writes the file, or write it yourself: there is no build step, and the window reloads the file when you save it.

If you haven't yet, read [Panel + get + do](../concepts/panel-get-do.md) first. It explains the two calls every panel is made of.

## Ask an agent

1. On the Welcome page, find **Custom panels** and click **Build a panel**. Or, in any session, send:

   ```text
   /layer8:make-panel a panel listing my open PRs across projects
   ```

   In Codex the skill is named `layer8-make-panel`.
2. Answer its questions. It skips those your request already answers.
3. The agent writes the file and opens the panel in your window.

| Round | It asks |
|---|---|
| Purpose | What the panel shows, what it can do, what it must never do, and whether to add a badge, a status bar segment or ⌘K commands |
| Service | Only for an outside service: which one, how it signs in, how often to refresh |
| Placement | Where it opens, where it may be moved, which actions become buttons |

You get a file such as `~/.layer8/plugins/open-prs.js`, the panel open in the window, and a table of the choices made. To change it later, ask again or edit the file.

A panel for a service that needs a sign-in must be installed from a source, because only a listing can declare a [connection](plugins.md#connections). The agent prepares the listing and tells you the steps.

## Write one by hand

You will build **In progress**: every task in that status across your projects, with a button that moves a task to review, a badge, a status bar count and a ⌘K command.

### 1. Start with an empty panel

Create `~/.layer8/plugins/in-progress.js`:

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;

  function InProgress() {
    return h("p", { className: "p-3 text-muted-foreground" }, "Nothing in progress.");
  }

  sdk.registerPanel({ id: "in-progress", title: "In progress", icon: "Hammer", component: InProgress });
}
```

The window loads the file within a second or two. Press ⌘K, type `In progress` and press Enter. The panel opens in the right column.

`h` is `React.createElement`. JSX needs a build step, so plugins don't use it. `icon` is the name of any [lucide](https://lucide.dev/icons/) icon.

### 2. Read live data

Add this inside `setup`, above `InProgress`:

```js
const inProgress = (c) => c.kind === "task" && c.status === "active" && c.stage === "In progress";

function useInProgress() {
  const app = sdk.useNode("app", 1);
  const projects = (app?.children ?? []).filter((c) => c.kind === "project").map((c) => c.addr);
  const [nodes, setNodes] = React.useState({});
  React.useEffect(() => {
    const stops = projects.map((addr) =>
      sdk.watch(addr, 1, (node) => setNodes((old) => ({ ...old, [addr]: node }))));
    return () => stops.forEach((stop) => stop());
  }, [projects.join()]);
  return projects.flatMap((addr) => (nodes[addr]?.children ?? []).filter(inProgress));
}
```

`useNode` is `null` while the node loads, which is why the code says `app?.children ?? []`.

:::caution[A node updates when it changes, not when its children do]
`sdk.useNode("app", 2)` returns projects with their tasks, but it isn't read again when a task changes: the daemon announces the task and its parent, not `app`. Read or watch each project or task whose changes you want to see.
:::

### 3. Show rows and run an action

Replace `InProgress` with:

```js
async function sendToReview(task) {
  const [result] = await sdk.do([{ target: task.addr, action: "set-stage", args: { stage: "In review" } }]);
  if (!result.ok) sdk.notify(result.message, "error");
}

function Row({ task }) {
  return h("div", { className: "flex items-center gap-2 rounded-md border bg-card p-2" },
    h("button", { className: "min-w-0 flex-1 truncate text-left", onClick: () => sdk.focus(task.addr) }, task.title),
    h(ui.Button, { size: "xs", variant: "outline", onClick: () => sendToReview(task) }, "To review"));
}

function InProgress() {
  const tasks = useInProgress();
  return h(ui.ScrollArea, { className: "h-full" },
    h("div", { className: "grid gap-2 p-3" },
      tasks.length ? tasks.map((t) => h(Row, { key: t.addr, task: t })) : h("p", { className: "text-muted-foreground" }, "Nothing in progress.")));
}
```

Set a task to **In progress** in the sidebar and it appears in the panel. Click its title to open it. Click **To review** and it leaves the list.

`do` doesn't throw when layer8 refuses an action. It returns `ok: false` and a message, so check the result. If your status list has no `In review`, the notification tells you which values are allowed.

### 4. Add a badge to the sidebar

A badge is a component that receives the address of its row. Return `null` when there is nothing to show.

```js
function DiffBadge({ addr }) {
  const changes = sdk.useNode(addr, 0)?.fields.changes;
  if (!changes?.files) return null;
  return h("span", { className: "tabular-nums", title: `${changes.files} files changed` },
    h("span", { className: "text-ok" }, `+${changes.added}`), " ",
    h("span", { className: "text-bad" }, `-${changes.deleted}`));
}

sdk.registerBadge({ id: "diff", title: "Diff size", on: "task", component: DiffBadge });
```

Each task with changes now shows something like `+41 -12`. Use `on: "session"` for session rows. If your badge is clickable, call `e.stopPropagation()` so the click doesn't also open the row.

### 5. Add a status bar segment

```js
function Count() {
  const count = useInProgress().length;
  if (!count) return null;
  return h("button", { onClick: () => sdk.openPanel("in-progress") }, `${count} in progress`);
}

sdk.registerSegment({ id: "count", title: "Tasks in progress", component: Count });
```

Plugin segments start hidden. Show this one in **Settings › Status bar**, where it is listed as **Tasks in progress (plugin)**.

### 6. Add a ⌘K command

⌘K already lists every panel by its title. A command is for anything else you want to run from the keyboard:

```js
sdk.registerCommand({ id: "in-progress.show", title: "Show tasks in progress", run: () => sdk.openPanel("in-progress") });
```

### 7. Choose where it lives

| Option | Values | Effect |
|---|---|---|
| `defaultPosition` | `right` (default), `right-bottom`, `center`, `left` | Where it opens first. `right` and `right-bottom` use the right column; `center` and `left` use the centre |
| `areas` | `["right"]`, `["center"]`, or leave it out | Where it may sit. Without it, you can drag the panel anywhere |

A wide board belongs in the centre, so it would use `defaultPosition: "center", areas: ["center"]`.

### The whole file

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;
  const inProgress = (c) => c.kind === "task" && c.status === "active" && c.stage === "In progress";

  function useInProgress() {
    const app = sdk.useNode("app", 1);
    const projects = (app?.children ?? []).filter((c) => c.kind === "project").map((c) => c.addr);
    const [nodes, setNodes] = React.useState({});
    React.useEffect(() => {
      const stops = projects.map((addr) =>
        sdk.watch(addr, 1, (node) => setNodes((old) => ({ ...old, [addr]: node }))));
      return () => stops.forEach((stop) => stop());
    }, [projects.join()]);
    return projects.flatMap((addr) => (nodes[addr]?.children ?? []).filter(inProgress));
  }

  async function sendToReview(task) {
    const [result] = await sdk.do([{ target: task.addr, action: "set-stage", args: { stage: "In review" } }]);
    if (!result.ok) sdk.notify(result.message, "error");
  }

  function Row({ task }) {
    return h("div", { className: "flex items-center gap-2 rounded-md border bg-card p-2" },
      h("button", { className: "min-w-0 flex-1 truncate text-left", onClick: () => sdk.focus(task.addr) }, task.title),
      h(ui.Button, { size: "xs", variant: "outline", onClick: () => sendToReview(task) }, "To review"));
  }

  function InProgress() {
    const tasks = useInProgress();
    return h(ui.ScrollArea, { className: "h-full" },
      h("div", { className: "grid gap-2 p-3" },
        tasks.length ? tasks.map((t) => h(Row, { key: t.addr, task: t })) : h("p", { className: "text-muted-foreground" }, "Nothing in progress.")));
  }

  function DiffBadge({ addr }) {
    const changes = sdk.useNode(addr, 0)?.fields.changes;
    if (!changes?.files) return null;
    return h("span", { className: "tabular-nums", title: `${changes.files} files changed` },
      h("span", { className: "text-ok" }, `+${changes.added}`), " ",
      h("span", { className: "text-bad" }, `-${changes.deleted}`));
  }

  function Count() {
    const count = useInProgress().length;
    if (!count) return null;
    return h("button", { onClick: () => sdk.openPanel("in-progress") }, `${count} in progress`);
  }

  sdk.registerPanel({ id: "in-progress", title: "In progress", icon: "Hammer", component: InProgress, defaultPosition: "right" });
  sdk.registerBadge({ id: "diff", title: "Diff size", on: "task", component: DiffBadge });
  sdk.registerSegment({ id: "count", title: "Tasks in progress", component: Count });
  sdk.registerCommand({ id: "in-progress.show", title: "Show tasks in progress", run: () => sdk.openPanel("in-progress") });
}
```

## Reload and errors

| What happens | What you see |
|---|---|
| You save the file | The plugin reloads in a second or two. Component state starts again |
| The file doesn't load | A notification with the error. The **Plugins** panel marks it `failed` and shows why |
| A panel throws while rendering | An error card in place of the panel |
| A segment or badge throws | A warning sign in its place, with the error in the tooltip |

The rest of the window keeps working. From a terminal, `layer8 get ui:plugins` prints each plugin's `status` and `error`, followed by the SDK text.

## Tips

**Use the colours of the theme.** Use `bg-card`, `border`, `text-muted-foreground`, `text-primary`, `text-ok`, `text-wait` and `text-bad`, and your panel follows every theme in light and dark.

**A Tailwind class works only if layer8 already uses it.** The stylesheet is built with the app, not with your plugin. `p-3` and `grid-cols-2` exist; `p-6` and `grid-cols-3` currently don't, and a missing class does nothing. For anything else, use an inline style with the theme's variables:

```js
h("div", { style: { display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 24, borderColor: "var(--primary)" } });
```

**Give panels and commands unique ids.** Registering an id that exists, such as `pr`, replaces that panel.

**Show a button only when its action is listed.** `task.actions.some((a) => a.name === "open-pr")` tells you whether it will work now.

**Clean up timers.** Return a function from `React.useEffect` that calls `clearInterval`.

## Cookbook

Each recipe is a complete file. Save it in `~/.layer8/plugins/` under the name given.

### Saved prompts

`prompts.js`: buttons that send your usual messages to the session you have open.

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;
  const prompts = {
    "Run the tests": "Run the test suite and fix what fails.",
    "Explain the diff": "Explain the current diff in five bullet points.",
    "Smaller, please": "Simplify this change: remove whatever the task does not need.",
  };

  function Prompts() {
    const session = sdk.useNode(sdk.useFocus(), 0);
    const ready = session?.kind === "session" && session.actions.some((a) => a.name === "say");
    const say = async (text) => {
      const [result] = await sdk.do([{ target: session.addr, action: "say", args: { text } }]);
      if (!result.ok) sdk.notify(result.message, "error");
    };
    return h("div", { className: "flex h-full flex-col gap-2 p-3" },
      h("p", { className: "truncate text-muted-foreground" }, ready ? session.title : "Open a session first."),
      Object.entries(prompts).map(([label, text]) =>
        h(ui.Button, { key: label, size: "sm", variant: "outline", disabled: !ready, onClick: () => say(text) }, label)));
  }

  sdk.registerPanel({ id: "prompts", title: "Prompts", icon: "MessageSquareText", component: Prompts, defaultPosition: "right-bottom" });
}
```

### Tokens today

`tokens.js`: today's sessions, the biggest users first. The `usage` node holds the numbers. `total` counts input and output tokens, not cached ones.

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;
  const short = new Intl.NumberFormat("en", { notation: "compact" });

  function Tokens() {
    const today = sdk.useNode("usage", 0)?.fields.today ?? [];
    const rows = today.map((s) => ({ ...s, total: s.input + s.output })).sort((a, b) => b.total - a.total);
    return h(ui.ScrollArea, { className: "h-full" },
      h("div", { className: "grid gap-1 p-3" },
        !rows.length && h("p", { className: "text-muted-foreground" }, "No tokens used today."),
        rows.map((s) =>
          h("button", { key: s.session, className: "flex items-center gap-2 text-left", onClick: () => sdk.focus(s.session, s.task) },
            h("span", { className: "min-w-0 flex-1 truncate" }, s.title),
            h("span", { className: "tabular-nums text-muted-foreground" }, short.format(s.total))))));
  }

  sdk.registerPanel({ id: "tokens", title: "Tokens today", icon: "Gauge", component: Tokens });
}
```

### The pull requests of a stack

`stack.js`: the sub-task pull requests of the task you have open, with their checks. It works from the parent, from any sub-task or from one of their sessions.

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;
  const tone = { success: "text-ok", failure: "text-bad", pending: "text-wait" };

  function Stack() {
    const focused = sdk.useNode(sdk.useFocus(), 0);
    const addr = focused?.fields?.task ?? focused?.addr ?? "app";
    const root = sdk.useNode(addr.split("/")[0], 0);
    const prs = root?.fields?.prs ?? [];
    return h(ui.ScrollArea, { className: "h-full" },
      h("div", { className: "grid gap-2 p-3" },
        !prs.length && h("p", { className: "text-muted-foreground" }, "No sub-task pull requests."),
        prs.map(({ addr, title, pr }) =>
          h("div", { key: addr, className: "flex items-center gap-2" },
            h("button", { className: "min-w-0 flex-1 truncate text-left", onClick: () => sdk.focus(addr) }, title),
            h("span", { className: tone[pr.checksState] ?? "text-muted-foreground" }, pr.state === "open" ? pr.checksState || "no checks" : pr.state),
            h(ui.Button, { size: "xs", variant: "ghost", onClick: () => sdk.openUrl(pr.url) }, `#${pr.number}`)))));
  }

  sdk.registerPanel({ id: "stack", title: "PR stack", icon: "Layers", component: Stack });
}
```

### One command for a whole setup

`review-mode.js`: two ⌘K commands that switch the layout and the colour mode together. A plugin doesn't need a panel.

```js
export default function setup(sdk) {
  async function enter(preset, mode) {
    const results = await sdk.do([
      { target: "ui:layout", action: "preset", args: { name: preset } },
      { target: "ui:theme", action: "set", args: { mode } },
    ]);
    const failed = results.find((r) => !r.ok);
    if (failed) sdk.notify(failed.message, "error");
  }

  sdk.registerCommand({ id: "mode.review", title: "Review mode", group: "Modes", run: () => enter("Review", "light") });
  sdk.registerCommand({ id: "mode.focus", title: "Focus mode", group: "Modes", run: () => enter("Focus", "dark") });
}
```

### An outside service in the status bar

`github-status.js`: shows a segment only when GitHub reports a problem. The API is public, so plain `fetch` is enough. It must allow cross-origin requests; this one does. Turn the segment on in **Settings › Status bar**.

```js
export default function setup(sdk) {
  const { React } = sdk;
  const h = React.createElement;

  function GitHubStatus() {
    const [status, setStatus] = React.useState(null);
    React.useEffect(() => {
      const load = () =>
        fetch("https://www.githubstatus.com/api/v2/status.json")
          .then((r) => r.json())
          .then((body) => setStatus(body.status), () => setStatus(null));
      load();
      const timer = setInterval(load, 5 * 60 * 1000);
      return () => clearInterval(timer);
    }, []);
    if (!status || status.indicator === "none") return null;
    return h("button", { className: "text-wait", onClick: () => sdk.openUrl("https://www.githubstatus.com") }, `GitHub: ${status.description}`);
  }

  sdk.registerSegment({ id: "status", title: "GitHub status", component: GitHubStatus });
}
```

For a service that needs a sign-in, use a [connection](plugins.md#connections).

## Complete examples

Two larger plugins to install as they are, or to read and change:

| Plugin | What it adds |
|---|---|
| [`review-queue.js`](https://crashpopeye.github.io/layer8/plugins/review-queue.js) | Right column: tasks with an open pull request across projects, with their checks and a button for the next step. A badge counts review threads to answer, and a status bar segment counts the queue |
| [`mission-control.js`](https://crashpopeye.github.io/layer8/plugins/mission-control.js) | Centre: every live session as a card, with its status, what it waits for and a reply box |

```sh
curl --create-dirs -o ~/.layer8/plugins/review-queue.js https://crashpopeye.github.io/layer8/plugins/review-queue.js
curl --create-dirs -o ~/.layer8/plugins/mission-control.js https://crashpopeye.github.io/layer8/plugins/mission-control.js
```

![Mission control: live sessions as cards, each with its status and a reply box](../../../../assets/shots/mission-control.png)

## Next

- [Plugin SDK](../reference/plugin-sdk.md): every member of `sdk`.
- [Plugins](plugins.md): share your panel through a source.
