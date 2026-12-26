---
title: Nodes and actions
description: Every node kind in layer8, its address, its fields, and every action with its arguments and when it is available.
---

Everything in layer8 is a node with an address. `layer8 get <address>` prints its fields, its children and the actions valid on it now; `layer8 do <address> <action> key=value` applies one. This page lists every kind and every action. The same names work from the window, the [CLI](cli.md), agents and [plugins](plugin-sdk.md).

| Kind | Address | What it is |
|---|---|---|
| [app](#app) | `app` | the root: projects, workflows, settings |
| [project](#project) | `project:billing-api` | a git repository you added |
| [task](#task) | `task:eng-482`, `task:eng-482/pr1-schema` | a task or sub-task, with its branch and worktree |
| [session](#session) | `session:3f9a2c1d` | one agent conversation |
| [terminal](#terminal) | `terminal:b7e0419a` | a shell run by the daemon |
| [artifact](#artifact) | `artifact:eng-482/plan.md` | a file in a task tree's shared folder |
| [comment](#comment) | `comment:9c41e0aa` | a comment on an artifact or a diff line |
| [workflow](#workflow) | `workflow:quick-fix` | a named chain of steps |
| [usage](#usage) | `usage` | rate limits and today's tokens |
| [connections](#connections-and-connection), [connection](#connections-and-connection) | `connections`, `connection:github` | services layer8 is signed in to |
| [ui](#ui) | `ui:layout`, `ui:theme`, `ui:plugins`, `ui:settings`, `ui:marketplace` | the window itself |

`here` is also an address, for agents only: it resolves to the task the session runs in. From the CLI it returns an error.

## How reads and actions work

A node read returns this shape (`layer8 get <address> --json`):

| Field | Content |
|---|---|
| `addr`, `kind`, `title` | what the node is |
| `fields` | its data, listed per kind below |
| `children` | `[{addr, kind, title, status?, stage?, children?}]`, down to the depth you asked for |
| `actions` | `[{name, help, args}]`, only the ones valid now; `args` is a JSON Schema |

An action returns `{ok, addr, message, data?}`. `addr` is the node it acted on or created. layer8 checks the arguments against the schema first and refuses unknown names, missing required ones and wrong types. An action that exists but does not apply yet fails with `action "push" is not available right now`.

Every action is written to the `actions_log` table of `~/.layer8/layer8.db` with who ran it (`user`, `cli`, `mcp`, `session:<id>` or `plugin:<id>`), except `save-layout`.

In the tables below, **bold** arguments are required. "Always" means whenever the node exists. On the command line, use `key:=value` for anything that is not a string: numbers, booleans, arrays and objects.

## app

Address: `app`. Children: projects, tasks whose project was removed, the five `ui:` nodes, `usage` and the workflows.

| Field | Content |
|---|---|
| `version` | the daemon's version |

| Action | Arguments | Available | Does |
|---|---|---|---|
| `add-project` | **`path`** absolute path inside a git repository; `name` defaults to the folder name | always | adds a project |
| `quick-task` | `title` (default `Quick task`), `prompt`, `slug` | always | creates a task outside your projects, in a scratch repository layer8 owns (`project:quick`) |
| `save-workflow` | **`name`** lowercase letters, digits and dashes; **`steps`** array; `description` | always | creates or replaces a user workflow. One named like a built-in replaces it |
| `reload-workflows` | none | always | reads the workflow files again |

Each step of `save-workflow` is `{name, skill or action, args?, harness?, model?, effort?, fanout?}`. See [Workflows](../guides/workflows.md).

```sh
layer8 do app add-project path=$HOME/code/billing-api
layer8 do app save-workflow name=tidy 'steps:=[{"name":"review","skill":"layer8:review"}]'
```

## project

Address: `project:<name>`. Names use letters, digits, `.`, `_` and `-`. Children: the project's top-level tasks, archived ones included.

| Field | Content |
|---|---|
| `path` | the repository's root folder |
| `defaultBranch` | the branch new tasks start from |

| Action | Arguments | Available | Does |
|---|---|---|---|
| `create-task` | `title`; `prompt`; `slug`; `base` branch to start from, default `defaultBranch`; `branch` default the slug, behind the kind of work when both are generated from `prompt` | always | creates a task with its own branch, worktree and artifacts folder. Starts from `origin/<base>` when that exists |
| `rename` | **`name`** | always | renames the project |
| `remove` | none | always | archives its live tasks and removes it from layer8. The repository, branches and artifacts stay |

With a `prompt`, whatever you leave out of `title`, `slug` and `branch` is generated from it before the task is created, such as `Export invoices`, `export-invoices-k3fq` and `feature/export-invoices-k3fq`. `prompt` only names the task here; it does not start a session. Without a `prompt`, the branch is the slug, and a missing slug is the title's words plus four random characters.

## task

Address: `task:<slug>`, and `task:<slug>/<child>` for a sub-task, at any depth. Children: sub-tasks, artifacts (top-level tasks only), terminals and sessions.

| Field | Content |
|---|---|
| `slug` | the stored id; levels are joined with `--` |
| `status` | `active`, `done` or `archived` |
| `stage` | the status you picked from your own list, such as `In review`; empty when none |
| `project` | the project's address, or `app` when it was removed |
| `parent` | the parent task, or the project for a top-level task |
| `branch`, `base` | its branch, and the branch it is compared with and opens its pull request against |
| `worktree` | the folder agents work in |
| `artifacts` | the folder shared by the whole task tree |
| `artifactFiles` | the artifacts in it, `[{addr, kind, title, sessions, elsewhere}]`. `sessions` are the sessions known to have written the file, absent when none is recorded. `elsewhere` is true when the file was written only for other tasks of the tree |
| `otherArtifacts` | sent to agents only: how many `elsewhere` files were left out of their `artifactFiles`. Absent when none |
| `git` | `{branch, head, ahead, behind, changed}`; `changed` counts uncommitted paths. Absent when archived |
| `changes` | `{files, added, deleted}` against the base. Absent when archived |
| `ahead`, `behind` | commits ahead of and behind the base. Absent when archived |
| `link` | `{url, label}` or null |
| `pr` | the pull request, or null (see below) |
| `prs` | the sub-tasks' pull requests, `[{addr, title, pr}]` |
| `linkedPrs` | other pull requests opened by sessions of the task or its sub-tasks, or replaced by a newer one on the branch, in the same shape; none that is in `pr` or `prs` |
| `comments` | comments on this task's diff and on the tree's artifacts, in the [comment](#comment) shape |
| `shortcuts` | pinned shortcuts, `[{label, url?, panel?}]` |
| `workflow` | the run in progress or the last one (see below). A sub-task shows its parent's run. Absent when there is none |
| `createdBy` | who created it |

`pr` holds `number`, `title`, `head` (its branch), `url`, `state`, `draft`, `base`, `mergeable`, `reviewDecision`, `checksState`, `checks` (`[{name, state, url, job?, logTail?}]`), `unresolvedThreads` and `threads` (`[{path, line, author, body, url, outdated, replies}]`). `logTail` is the end of a failed job's log.

`workflow` holds `name`, `task` (the task it runs on), `status` (`running`, `waiting`, `done` or `stopped`), `step`, `next`, `autopilot`, `steps` and `progress`. `progress` maps a task address to `{state, session, error}`.

### Lifecycle

| Action | Arguments | Available | Does |
|---|---|---|---|
| `create-subtask` | **`name`**; `base` sibling sub-task or branch to stack on, default this task's branch | active | creates a child task with its own branch and worktree |
| `rename` | **`title`** | active, done | changes the title; slug, branch and worktree stay |
| `set-stage` | **`stage`** one of your statuses, or empty to clear | active, done | sets the task's status from your list |
| `done` | none | active | marks it done; the worktree stays |
| `reopen` | none | done or archived, when its project still exists | makes it active again and restores its worktree |
| `archive` | none | active, done | archives it and its sub-tasks and removes their worktrees. Branches and artifacts stay |
| `remove` | none | always | stops the sessions and closes the terminals of the task and its sub-tasks, then deletes them all from layer8 with their comments and worktrees. Can't be undone, and only the window asks first. Branches and artifacts stay |

### Links and opening

| Action | Arguments | Available | Does |
|---|---|---|---|
| `open` | **`target`** `terminal`, `editor` or `finder` | active, done | opens the worktree in a macOS app. See [`apps`](configuration.md) |
| `open-terminal` | none | active, done | opens a shell in the worktree, inside layer8 |
| `set-link` | `url`, empty to clear; `label` defaults to the URL | active, done | links the task to something outside layer8, such as an issue |
| `add-shortcut` | **`label`**; `url` and/or `panel`, at least one | active, done | pins a shortcut; it replaces one with the same label |
| `remove-shortcut` | **`label`** | active, done, with a pinned shortcut | removes it |

### Sessions and workflows

| Action | Arguments | Available | Does |
|---|---|---|---|
| `start-session` | `prompt`; `skill` without the slash; `harness` `claude` or `codex`; `model`; `effort`; `permissionMode`; `title` | active | starts a session in the worktree. Anything left out comes from your [defaults](#uisettings). Without a prompt or a skill the session is created idle |
| `run-workflow` | **`workflow`**; `autopilot` boolean; `prompt` first message of step 1 | active, with no run in progress on this task | runs a workflow and starts its first step |
| `next-step` | none | the workflow is `waiting` | starts the next step |
| `set-autopilot` | **`autopilot`** boolean | the workflow is `running` or `waiting` | starts each next step by itself, or stops doing so. It does not start a step that is already waiting |
| `stop-workflow` | none | the workflow is `running` or `waiting` | stops the workflow; its sessions keep running |
| `advance` | `step` the step you expect to be current | the workflow is `running` | marks the current step finished. Workflow skills call this |

### Git, review and pull request

| Action | Arguments | Available | Does |
|---|---|---|---|
| `commit` | **`message`**; `paths` array, default all changes | active, with uncommitted changes | commits in the worktree |
| `push` | none | active, ahead of its base, not a quick task | pushes the branch to `origin`. It replaces the remote branch only if it has not moved since the last fetch |
| `open-pr` | `title` default the task's; `body` default the `pr-description.md` artifact, or `pr-description-<sub-task name>.md` on a sub-task, empty when that file is missing; `draft` boolean | active, ahead of its base, no open pull request, not a quick task | pushes, then opens the pull request against `base`, or links the one already open |
| `refresh-pr` | none | not archived, not a quick task | finds the branch's pull request and those the task's sessions opened with `gh pr create`, and reads their state, checks and threads now. layer8 also does this every 90 seconds |
| `add-comment` | **`path`** relative to the worktree; **`body`**; `line`; `lineEnd`; `col` and `colEnd`, the first and last characters, from 1; `side` `new` (default) or `old`; `sideEnd` the side of `lineEnd`, for a range over deleted and added lines; `quote` | always | comments on lines of the diff, or on exact columns of them |
| `send-comments` | `session` address or id, default the most recent session that is not done or failed | there are open comments | sends the open comments to a session in one message and marks them `sent` |

```sh
layer8 do task:eng-482 create-subtask name=pr2-api base=pr1-schema
layer8 do task:eng-482 run-workflow workflow=feature autopilot:=true
layer8 do task:eng-482/pr1-schema commit message="Add the invoices table" 'paths:=["db/schema.sql"]'
```

## session

Address: `session:<id>`, the first eight characters of its id. No children. Its transcript is at `GET /api/sessions/<id>/events`.

| Field | Content |
|---|---|
| `id` | the full id |
| `task`, `taskStatus` | the task it runs in, and that task's status |
| `status` | `queued`, `starting`, `running`, `waiting` (for your approval), `idle`, `done` or `failed` |
| `harness`, `model`, `effort`, `permissionMode` | what it runs with; empty means the harness default |
| `skill` | the skill it was started with |
| `harnessSessionId` | Claude Code's or Codex's own id, empty before the first turn |
| `approvals` | pending tool calls, `[{id, tool, input, description?, at, …}]` |
| `costUsd`, `contextTokens`, `contextWindow` | what it cost and how full its context is |
| `capabilities` | what the agent loaded, such as MCP servers and plugins; null before the first turn |
| `shortcuts` | pinned shortcuts |
| `error` | why it failed |
| `createdBy`, `createdAt` | who started it and when |
| `workflowStep` | reserved, empty today; read the task's `workflow.progress` instead |

| Action | Arguments | Available | Does |
|---|---|---|---|
| `say` | **`text`**; `files` array of paths; `images` array of `{mediaType, data}` in base64; `now` boolean | the task is not archived | sends a message, restarting the agent if needed. During a turn it is queued, unless `now` |
| `send-now` | `message` id, default the oldest | queued, starting, running, waiting | delivers a queued message without waiting for the turn to end |
| `interrupt` | none | running, waiting | stops the current turn and denies its pending approvals |
| `allow` | `approval` id, default the oldest; `always` boolean; `input` object replacing the tool's input | waiting | allows a tool call |
| `deny` | `approval`; `message` for the agent | waiting | denies a tool call |
| `set` | `model`, `effort`, `permissionMode` | the task is not archived | changes settings from the next turn |
| `fork` | none | it has run a turn, and the task is not archived | copies the conversation into a new session |
| `open-terminal` | none | idle, done or failed, has run a turn, and the task is not archived | continues the conversation in a terminal with `claude --resume` or `codex resume` |
| `close` | none | not done | ends the session and its process. `say` brings it back |
| `add-shortcut`, `remove-shortcut` | as on [task](#links-and-opening) | the task is not archived | pins or removes a shortcut |

Only you can answer approvals, in the window. `allow` and `deny` from the CLI, an agent or a plugin fail with `only the user can answer approvals`.

## terminal

Address: `terminal:<id>`. The daemon runs the shell, so it keeps going when you hide it or close the window. Terminals do not survive a restart of the daemon. A terminal goes away when its process ends.

| Field | Content |
|---|---|
| `task` | the task it belongs to |
| `cwd` | the folder it started in |
| `status` | `running`, or `exited` when its shell could not start |
| `exitCode` | when `status` is `exited` |

| Action | Arguments | Available | Does |
|---|---|---|---|
| `close` | none | always | ends the terminal and what runs in it |

Create one with `open-terminal` on a task or a session.

## artifact

Address: `artifact:<top-level task>/<path>`. Sub-tasks share the folder of the task at the top of their tree. You can read the address of a file that does not exist yet, then `write` it. Children: its comments.

| Field | Content |
|---|---|
| `task` | the top-level task |
| `path` | the file on disk |
| `exists` | boolean |
| `size`, `modified`, `type`, `url` | bytes, time, media type and the API path of the content. Only when it exists |
| `comments` | its comments |

| Action | Arguments | Available | Does |
|---|---|---|---|
| `write` | **`content`** | always | creates or replaces the file |
| `delete` | none | it exists | deletes the file |
| `add-comment` | **`body`**; `quote` the passage; `line`, `lineEnd` source lines from 1 | it exists | comments on the artifact or a passage |

Files written straight into the folder appear as artifacts within about two seconds. Names starting with a dot are ignored.

## comment

Address: `comment:<id>`.

| Field | Content |
|---|---|
| `target` | `artifact` or `diff` |
| `task`, `artifact` | where it is |
| `path`, `line`, `lineEnd`, `side`, `quote` | the place it points at; `side` is for diffs |
| `body` | the text |
| `status` | `open`, `sent` or `resolved` |
| `reply`, `resolvedBy` | set when it is resolved |
| `sentTo` | the session it was sent to |
| `author`, `createdAt` | who wrote it and when |

Empty values are left out.

| Action | Arguments | Available | Does |
|---|---|---|---|
| `resolve` | `reply` one line saying what changed | open, sent | marks it addressed |
| `reopen` | none | sent, resolved | opens it again and clears the reply |
| `edit` | **`body`** | open, sent | replaces the text |
| `delete` | none | always | deletes it |

## workflow

Address: `workflow:<name>`. Create and replace workflows with `save-workflow` on [app](#app); run one with `run-workflow` on a [task](#sessions-and-workflows).

| Field | Content |
|---|---|
| `description` | one line |
| `steps` | `[{name, skill or action, args?, harness?, model?, effort?, fanout?}]` |
| `source` | `builtin`, or the path of your file |
| `error` | why the file is invalid, when it is |

| Action | Arguments | Available | Does |
|---|---|---|---|
| `delete-workflow` | none | it is a user workflow | deletes the file. A built-in of the same name shows again |

## usage

Address: `usage`. It has no actions.

| Field | Content |
|---|---|
| `limits` | rate-limit windows, `[{harness, window, usedPercent, resetsAt?, at}]`; `resetsAt` is in Unix seconds. Null until a session reports one |
| `today` | tokens per session since midnight, `[{session, task, title, harness, input, output, cacheRead, cacheWrite}]` |
| `since` | when today started, in UTC |

## connections and connection

`connections` lists the services layer8 can sign in to as children. It has no fields or actions, and `app` does not list it: read it by address. `connection:github` is built in and uses your `gh` login or `githubToken`. The others come from installed plugins and are named by plugin id.

| Field | Content |
|---|---|
| `provider`, `title` | its id and name |
| `state` | `disconnected`, `connecting`, `connected` or `reconnect` |
| `account` | who you are signed in as, when known |
| `usedBy` | the plugins using it |
| `host`, `scopes` | where you sign in and what it asks for. Plugin connections only |
| `via`, `hint` | `gh`, and what to run when signed out. GitHub only |

| Action | Arguments | Available | Does |
|---|---|---|---|
| `connect` | none | plugin connection, disconnected or reconnect | opens the sign-in in your browser |
| `cancel` | none | plugin connection, connecting | stops waiting for the browser |
| `disconnect` | none | plugin connection, connected or reconnect | revokes access and deletes the credential |

Agents can read connections but not change them. A plugin can use only its own.

## ui

The window is five nodes. Their actions are always available. `open-panel`, `focus`, `preset`, `notify` and `reload` send a message to the open window; they succeed even when none is open.

### ui:layout

| Field | Content |
|---|---|
| `layout` | the saved window layout, null before the window has saved one |
| `presets` | built-in presets, then yours |

| Action | Arguments | Does |
|---|---|---|
| `open-panel` | **`panel`** id; `position` `left`, `center`, `right` or `right-bottom` | shows a panel. `left` means the centre, `right-bottom` the right column; `position` is ignored when the panel is already open |
| `focus` | **`addr`** | goes to a node: opens its task's tab on the session, artifact or terminal |
| `preset` | **`name`** | switches the layout |
| `save-preset` | **`name`** up to 48 letters, digits, spaces, `_` or `-` | saves the current layout under a name |
| `delete-preset` | **`name`** | deletes one of yours |
| `notify` | **`text`**; `level` `info` (default), `success`, `warning` or `error` | shows a notification in the window |
| `save-layout` | **`layout`** object | called by the window as you rearrange it |

Panel ids are listed in [The window](../guides/panels.md#built-in-panels). Two more work here: `tasks` shows the sidebar, `session` goes to the focused task's tab.

### ui:theme

| Field | Content |
|---|---|
| `theme`, `mode`, `accent` | the theme in use, `dark` (default), `light` or `system`, and the accent override |
| `themes` | every theme's tokens, by name |
| `builtin` | the names of the built-in themes |
| `dir` | the folder of your themes |
| `errors` | theme files that failed to load, when there are any |

| Action | Arguments | Does |
|---|---|---|
| `set` | `theme`; `mode` `dark`, `light` or `system` | switches the theme, the mode or both |
| `set-accent` | **`color`** hex such as `#a78bfa`, or empty to clear | overrides the primary colour |
| `save` | **`name`** lowercase letters, digits and dashes; **`tokens`** `{shared?, dark?, light?}` | saves a theme and switches to it |

### ui:plugins

| Field | Content |
|---|---|
| `dir` | the plugins folder |
| `plugins` | `[{id, name, file, url, stamp, status, error?, panels?, commands?, connections?}]`; `status` is `pending`, `loaded` or `failed` |
| `sdk` | the [plugin SDK](plugin-sdk.md) reference, as Markdown |

| Action | Arguments | Does |
|---|---|---|
| `reload` | none | reloads every plugin in the window |
| `report` | **`plugin`**; `error`, `panels`, `commands`, `connections` | called by the window after it loads a plugin |

### ui:settings

| Field | Content |
|---|---|
| `defaults` | what new sessions start with, null when unset |
| `keys` | the keys you changed, by command |
| `statusBar` | `{left, right}` segment ids, null for the default layout |
| `shortcuts` | the shortcut rules |
| `stages` | your task statuses, in order |
| `sound` | `{on, name}` |
| `vimKeys` | whether the vim-style keys work outside text fields |
| `vimEditor` | whether the message box has vim mode |
| `labelMode` | whether ⌘;, `f` and `y` show labels that press things and copy from the chat |
| `pinnedPanels` | ids of the panels pinned to the sidebar menu, in order, null when there are none |

| Action | Arguments | Does |
|---|---|---|
| `set-defaults` | `harness`, `model`, `effort`, `permissionMode`; `autopilot` the string `true` or `false` | changes the ones you give; an empty value clears one |
| `bind` | **`command`** id; **`key`** such as `⌘⇧J` | binds a key. An empty key restores the built-in one |
| `set-status-bar` | `left`, `right` arrays of segment ids | sets both sides; leave both out to restore the default |
| `set-shortcuts` | `shortcuts` array of `{label, on, when?, url?, panel?}` | replaces the rules; leave it out to restore the default |
| `set-stages` | `stages` array of names | replaces the list; leave it out to restore the default |
| `set-sound` | `on` boolean; `name` `chime`, `ding`, `pop` or `bell` | changes the end-of-turn sound |
| `set-vim-keys` | **`on`** boolean | turns the vim-style keys outside text fields on or off |
| `set-vim-editor` | **`on`** boolean | turns vim mode in the message box on or off |
| `set-label-mode` | **`on`** boolean | turns the labels that [press things](../guides/panels.md#press-with-labels) and [copy from the chat](../guides/sessions.md#copy-with-labels) on or off |
| `pin-panel` | **`panel`** id; **`on`** boolean | pins a panel to the sidebar menu, or unpins it |

### ui:marketplace

| Field | Content |
|---|---|
| `sources` | `[{source, name, error}]` |
| `plugins` | `[{source, id, name, description, version, installed, installedVersion}]` |

| Action | Arguments | Does |
|---|---|---|
| `add-source` | **`source`** `owner/repo`, `owner/repo@ref` or the `https://` URL of an index | adds a source after fetching its index |
| `remove-source` | **`source`** | removes it; plugins installed from it stay |
| `refresh` | none | fetches every index again |
| `install` | **`source`**, **`id`** | installs or updates a plugin |
| `uninstall` | **`id`** | removes a plugin installed from a source, and signs out of its connection |

See [Plugins](../guides/plugins.md).
