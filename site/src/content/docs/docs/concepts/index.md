---
title: Concepts
description: "The node tree and everything in it: projects, tasks, sub-tasks, artifacts, sessions, approvals, questions, comments, workflows and statuses."
---

Everything in layer8 is a **node** in one tree. A project holds tasks, a task holds sub-tasks, sessions, artifacts and terminals, and the window's own layout, theme and settings are nodes too. Every node has an address, such as `task:eng-482`, and lists the actions you can apply to it right now.

The window, the command line, agents and plugins all read the same nodes and apply the same actions. [Panel + get + do](panel-get-do.md) explains why that matters.

## The node tree

```mermaid
flowchart TD
  A[app] --> P[project:billing-api]
  A --> WF[workflow:quick-fix]
  A --> UI["ui:layout, ui:theme, ui:plugins,<br/>ui:settings, ui:marketplace"]
  A --> U[usage]
  P --> T[task:eng-482]
  T --> ST1[task:eng-482/pr1-store]
  T --> ST2[task:eng-482/pr2-api]
  T --> AR[artifact:eng-482/02-plan-rate-limit.md]
  T --> TE[terminal:7bb7338f]
  ST1 --> S1[session:bb757469]
  AR --> C[comment:9bc31870]
  CS[connections] --> CO[connection:github]
```

| Address | What it is | Some of its actions |
|---|---|---|
| `app` | The root: projects, workflows, window nodes | `add-project`, `quick-task`, `save-workflow`, `reload-workflows` |
| `project:<name>` | A local git repository | `create-task`, `rename`, `remove` |
| `task:<slug>`, `task:<slug>/<sub>` | A task or sub-task | `start-session`, `create-subtask`, `run-workflow`, `set-stage`, `commit`, `push`, `open-pr`, `done`, `archive`, `remove` |
| `session:<id>` | One conversation with an agent | `say`, `send-now`, `interrupt`, `allow`, `deny`, `set`, `fork`, `close` |
| `artifact:<task>/<file>` | A file in the task's artifacts folder | `write`, `delete`, `add-comment` |
| `comment:<id>` | Your comment on an artifact or a diff line | `resolve`, `reopen`, `edit`, `delete` |
| `terminal:<id>` | A shell running inside layer8 | `close` |
| `workflow:<name>` | A list of steps to run on a task | `delete-workflow`, on your own workflows |
| `ui:layout` | The window's panels and presets | `open-panel`, `focus`, `preset`, `save-preset`, `notify` |
| `ui:theme` | Theme, accent and light or dark mode | `set`, `set-accent`, `save` |
| `ui:plugins` | Loaded plugins and the plugin SDK text | `reload` |
| `ui:settings` | Session defaults, keys, status bar, statuses, sound, pinned panels | `set-defaults`, `bind`, `set-status-bar`, `set-stages`, `set-sound`, `pin-panel` |
| `ui:marketplace` | Plugin sources and what they offer | `add-source`, `install`, `uninstall`, `refresh` |
| `connections` | The list of services layer8 is signed in to | none |
| `connection:<id>` | One service, GitHub or one a plugin declares | `connect`, `cancel`, `disconnect` |
| `usage` | Rate-limit windows and today's tokens per session | none |

Inside a session, an agent can also use the address `here`: the task the session works in. `here` means nothing outside a session, so `layer8 get here` in a terminal returns an error.

The complete list is in [Actions](../reference/actions.md).

## Projects

A project is a git repository on your Mac that you added with **Add project**. layer8 records its path and default branch. Agents work in separate worktrees, so your own checkout stays as it is.

Removing a project archives its live tasks and leaves the repository, branches and artifacts on disk.

A **quick task** (⌘⌥N) needs no project. It lives in a scratch repository that layer8 creates.

## Tasks and sub-tasks

A task is one piece of work. Creating it makes:

| What | Default |
|---|---|
| A slug, used in the address and folder names | The title's words and four random characters, such as `invoice-rounding-x7q2` |
| A branch | The kind of work and the slug, such as `fix/invoice-rounding-x7q2`, when created from a message; otherwise the slug |
| A worktree | `~/.layer8/worktrees/<project>/<slug>/` |
| An artifacts folder | `~/.layer8/tasks/<slug>/` |

The branch starts from the project's default branch, or from the `base` you give.

A **sub-task** (⌘⇧N) is a child task with its own branch and worktree. Its branch is stacked on the parent's branch, or on a sibling's. Big work then becomes one sub-task per pull request:

```text
main
└─ eng-482                      task:eng-482
   └─ eng-482-pr1-store         task:eng-482/pr1-store
      └─ eng-482-pr2-api        task:eng-482/pr2-api    base: pr1-store
```

Each pull request targets the branch its sub-task is stacked on. See [Tasks](../guides/tasks.md).

## Statuses

A task carries two separate values. They are easy to confuse because the window calls the second one its status.

| Field | Who decides | Values | Change it with |
|---|---|---|---|
| `status` | layer8: does the task still have a worktree? | `active`, `done`, `archived` | `done`, `reopen`, `archive`, `remove` |
| `stage` | You: where is the work? | Your own list. Default: `Todo`, `In progress`, `In review`, `Done` | `set-stage`, or the task's menu |

`done` keeps the worktree. `archive` removes the worktrees of the task and its sub-tasks, and keeps branches and artifacts. `reopen` restores the worktree. `remove` deletes the task and its sub-tasks from layer8 for good, and keeps branches and artifacts.

A new task starts at the first stage of your list. Edit the list in **Settings › Task statuses**.

## Artifacts

An artifact is a file that a task produces: research, a plan, a mockup, a pull request description. A task and all its sub-tasks share **one** folder, `~/.layer8/tasks/<task>/`, so a session in a sub-task can read the plan written in the parent.

Skills number the files in the order they were written: `01-ticket.md`, `02-plan-rate-limit.md`. Agents find the folder in `$LAYER8_ARTIFACTS`.

You can read, edit and comment on artifacts in the window.

## Sessions

A session is one conversation with an agent, Claude Code or Codex, running in the task's worktree. A task can have several.

| Status | Meaning |
|---|---|
| `queued` | Waiting for a free slot. At most `maxSessions` run at once, 6 by default |
| `starting` | The agent process is starting |
| `running` | The agent is working on its turn, or a background task or subagent it started is still running |
| `waiting` | The agent needs an answer from you |
| `idle` | The turn is over and nothing runs in the background. Send a message to continue |
| `done` | Closed |
| `failed` | The agent process stopped with an error |

A message you send during a turn waits for the turn to end, unless you choose **Send now**. See [Sessions](../guides/sessions.md).

## Approvals

When an agent wants to use a tool that its permission mode doesn't allow, the session becomes `waiting` and shows **Allow**, **Always** and **Deny**. Press A to allow, ⇧A to always allow or D to deny.

Only you can answer. layer8 refuses `allow` and `deny` from agents, from plugins and from the command line:

```text
error session:bb757469: only the user can answer approvals, not session:bb757469
```

## Questions

An agent can also stop to ask you something. Claude Code's questions appear in the session as a form with the options it offers. The session is `waiting` until you answer, and your answers go back to the agent as the result of its question.

## Comments

Comment on a passage of an artifact or on a line of the diff, then send all your open comments to an agent in one message.

| Status | Meaning |
|---|---|
| `open` | Written, not sent yet |
| `sent` | An agent has received it |
| `resolved` | Addressed. The agent leaves a one-line reply |

See [Review](../guides/review.md).

## Workflows

A workflow is a named list of steps that run on a task, one after another. A step either starts a fresh session with a skill, or applies a task action such as `push`. Between steps it waits for you, unless **autopilot** is on.

| Built-in | Steps |
|---|---|
| `quick-fix` | implement → describe-pr |
| `feature` | research → plan → implement\* → describe-pr\* |
| `product-feature` | research → prd → tdd → plan → implement\* → describe-pr\* |
| `pr-care` | fix-ci → address-comments |

\* Runs once for each sub-task, in stack order. See [Workflows](../guides/workflows.md).

## Terminals

A terminal is a shell in the task's worktree, shown inside the window. Open one with ⌃\`. Agents and plugins can open one with the task's `open-terminal` action.

## Plugins and connections

A plugin is one JavaScript file that adds panels, sidebar badges, status bar segments and ⌘K commands. A connection is an outside service that layer8 signs in to for you, so a plugin can call it without seeing a token. See [Plugins](../guides/plugins.md) and [Build a panel](../guides/build-a-panel.md).
