---
title: Tasks
description: The sidebar, creating and naming tasks, statuses, sub-tasks, the task card, links and archiving.
---

A task is one piece of work with its own branch, worktree and artifacts folder. You create it by sending a first message, follow it in the sidebar, and archive it when it's merged. [Concepts](../concepts/index.md#tasks-and-sub-tasks) explains what a task is made of; this page is about using them.

## The sidebar

The sidebar has three parts: a menu, the tree, and the card of the focused task.

| Menu entry | Opens |
|---|---|
| **Projects** | the list of projects, to add, rename or remove one |
| **Search** (⌘K) | the command palette |
| **Workflows** | the [workflow editor](workflows.md#the-workflow-editor) |
| **New task** (⌘N) | a new task draft |

The tree shows projects, then their tasks. Under each task come its sessions, then its sub-tasks. Two buttons sit above it: **Archived tasks** and **Quick task, outside any project**.

### What a row tells you

| You see | It means |
|---|---|
| **approve**, with a dot in the waiting colour | a session needs your answer |
| a title in bold, with an unread dot | a session finished a turn and you haven't looked at it yet |
| a pulsing dot | a session is working |
| a speech bubble with `▶1 · 3` | 3 sessions, 1 of them live |
| `↳2` on a collapsed task | 2 sub-tasks |
| a pull request icon | the task's pull request, coloured by state; click it to open the PR panel |
| `1/3` beside that icon | 1 of the 3 sub-task pull requests is merged |
| a small chip, such as `In review` | the task's [status](#statuses) |

A task's dot also reflects its sub-tasks, so a collapsed task still tells you when something below it needs you. Plugins can add their own badges.

### The right-click menu

| On | You can |
|---|---|
| a task | **Open**, **done**, **reopen**, **archive**, **rename**, **remove**, and set its **Status** |
| a session | open it and apply any of its current actions, such as **interrupt**, **fork** or **close** |
| a project | create a task, rename it or remove it |

Everything else a task can do, such as linking an issue, is in ⌘K while the task is focused.

## Create a task

Press ⌘N, or hover a project and click **+**. From anywhere, ⌘K has a **New task in** row for each project. A draft opens, and nothing is created until you send the first message.

![A new task draft: the composer, with the base branch, workflow and options below it](../../../../assets/shots/new-task.png)

| Control | Does | Default |
|---|---|---|
| **New task in** | picks the project | the one you were in |
| the composer | your message, model settings and images | your [session defaults](sessions.md#defaults) |
| **from** | the branch the task starts from | the project's default branch |
| **Workflow:** | runs a [workflow](workflows.md), starting with your message | none, or the workflow named after the project |
| **Options → Title** | names the task | from your message |
| **Options → Slug** | names the branch and the folders | generated |

When the base branch exists on `origin`, the task starts from `origin/<branch>` as last fetched.

A workflow named after the project, such as `billing-api`, is picked for you in every new draft of that project. That is what **Tailor layer8** on the Welcome screen sets up.

From the terminal:

```sh
layer8 do project:billing-api create-task title="Fix invoice rounding" slug=fix-invoice-rounding
```

### Quick tasks

Use a quick task for a question or an experiment that belongs to no repository. Click the lightning button above the tree, or press ⌘⌥N. The task runs in a scratch repository that layer8 keeps in `~/.layer8/scratch`, and appears under **Quick tasks** at the top of the tree. It has a branch and a worktree like any other task, but no push and no pull request.

### Names

When you send the first message, Claude (Haiku) writes a title of a few words that says what the task is for, and picks the kind of work: `feature`, `fix`, `refactor`, `doc`, `test` or `chore`. A title you type yourself is kept. If `claude` isn't installed or doesn't answer within 10 seconds, the title is the first line of your message.

The slug is the task's permanent id: it names the address and the folders. A generated one is the title's words, up to 40 characters, and four random characters, such as `invoice-rounding-k3vq`.

The branch is the kind of work and the slug, such as `fix/invoice-rounding-k3vq`. It is the slug alone when you choose the slug, when the kind is unknown, or when the repository already has a branch named like the kind, such as `fix`.

To rename a task, double-click its title on the card, or right-click it and choose **rename**. Only the title changes.

## Statuses

A status says where the work stands: **Todo**, **In progress**, **In review** or **Done** by default. A new task starts with the first one. Change it from the chip on the task card or from **Status** in the right-click menu; **Clear** removes it.

The built-in skills move it as they work, when your list has a status with that exact name:

| Status | Set when |
|---|---|
| `In progress` | the research is done, or the implementation starts without research |
| `In review` | `describe-pr` has opened the pull request |
| `Done` | `fix-ci` or `address-comments` finds the pull request merged |

To use your own list, open **Settings → Task statuses**, edit, reorder and click **Save**. Tasks keep a status you removed, shown with a dashed border, until you change it. If you rename the three names above, the skills leave the status alone.

:::note
The status is a label for you. It is separate from whether a task is active, done or archived, which decides what you can do with it. Setting the status to **Done** doesn't mark the task done.
:::

## Sub-tasks and stacks

A sub-task is a task inside a task, with its own branch and worktree, stacked on its parent's branch. Use one per pull request when the work is too big for one. All of them share the top task's artifacts folder, so they read the same research and plan.

```mermaid
gitGraph
  commit id: "main"
  branch eng-482
  commit id: "task"
  branch eng-482-pr1-store
  commit id: "pr1"
  branch eng-482-pr2-api
  commit id: "pr2"
```

| How | Steps |
|---|---|
| let an agent plan them | run the `feature` workflow: its `plan` step creates one sub-task per pull request |
| by hand | press ⌘⇧N on a task and give it a name; set **base** to a sibling's name to stack on it |
| from a new session | open the branch menu in the composer and choose **New sub-task worktree** |
| from the terminal | `layer8 do task:eng-482 create-subtask name=pr2-api base=pr1-store` |

[Review and ship](review.md#stacked-pull-requests) covers the order to merge them in.

## The task card

The card at the bottom of the sidebar follows the focused task. It shows the title, the status, the pull request number (click to open it on GitHub), the branch, your links, and the workflow.

![A task card with workflow steps, one of them fanned out over two sub-tasks](../../../../assets/shots/workflow.png)

**Run a workflow…** picks a workflow for the task. It starts with your next message; until then the **×** removes it. While it runs:

- click a step to open its session;
- click a step that shows `1/2` to list the sub-tasks it runs on, each with its own mark and session;
- turn **Autopilot** on or off at any time;
- click **Next ▸** to start the next step;
- click the square to stop the workflow. Its sessions keep running.

| Mark | Step |
|---|---|
| `✓` | done |
| `●` | running |
| `◐` | next, waiting for **Next ▸** |
| `○` | not started |
| `✕` | failed; hover it on a fanned-out step for the reason |
| `■` | stopped here |

Finished steps also show what their session cost, when the agent reports it. The **+** on the card starts another session on the task.

## Links and shortcuts

To link a task to its issue, focus it, press ⌘K, choose **Link an issue or URL**, and give a URL and a short label such as `ENG-482`. The label appears on the card, in the title bar, and as an icon when you hover the row. In the title bar, a sub-task without a link shows its top task's.

Two more ways to add buttons:

| | Applies to | Where |
|---|---|---|
| **Pin a shortcut** | one task or session | ⌘K |
| a rule | every task or session whose fields match | **Settings → Task shortcuts** |

A shortcut opens an `https` URL or a panel, and rules can use the task's fields. This one opens the CI runs of every task's branch:

| Label | On | When | URL |
|---|---|---|---|
| `CI` | task | | `https://github.com/acme/billing-api/actions?query=branch:{branch}` |

## Done, archive, reopen

| | **done** | **archive** |
|---|---|---|
| In the sidebar | stays, collapsed | hidden, with its sub-tasks |
| Worktree | stays | removed, sub-tasks included |
| Branch, artifacts, sessions | stay | stay |
| Sessions | existing ones can still be used | read-only |

:::caution
Archiving deletes the worktree, including changes you haven't committed. Commit what you want to keep first.
:::

A notice offers **Undo** right after you archive from the menu. Later, click **Archived tasks** above the tree, then **Open** to read a task or **Unarchive** to bring it back. layer8 checks its branch out again in a fresh worktree. Unarchiving a task doesn't bring back its sub-tasks: they then appear in the archived list, to unarchive one by one. **Undo** restores them all.

**remove** deletes a task for good instead: the task, its sub-tasks, their sessions, comments and worktrees leave layer8, and it doesn't appear in the archived list. layer8 first stops their running sessions and closes their terminals. A confirmation names the task, counts its sub-tasks and warns about uncommitted changes. Files git ignores, such as `.env`, go with the worktree without a warning, and the sessions' tokens leave today's usage. The git branches and the artifacts folder stay on disk.

Removing a project archives its live tasks. Your repository isn't touched. The tasks stay readable in the archived list under **No project**, but can't be reopened.
