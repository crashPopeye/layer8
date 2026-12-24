---
title: Review and ship
description: Artifacts and comments, the diff, commits, opening a pull request, CI and review threads, and stacks.
---

Review happens in two places: on the documents agents write, before there is code, and on the diff, after. In both you select, comment and send, and the agent answers each comment. Then you commit, push and open the pull request without leaving the window.

```mermaid
flowchart LR
  A[Plan or research] -->|comment| S[Session]
  S -->|revises| A
  S --> D[Diff]
  D -->|comment| S
  D --> PR[Pull request]
  PR -->|Fix CI, Address comments| S
```

## Artifacts

Artifacts are the files agents write for you and for each other: research, plans, mockups, PR descriptions. A task and all its sub-tasks share one folder. Click one in the **Artifacts** panel to open it.

![A plan opened as an artifact, with a comment on one passage](../../../../assets/shots/artifact.png)

| File | Shown as |
|---|---|
| Markdown | a formatted document with diagrams, an **Outline** button and **Show source** |
| HTML | the live page in a sandbox, or its source |
| images | the image |
| code and text | highlighted source |

You can put files in the folder yourself: `~/.layer8/tasks/<task>/`. They appear in the panel within a few seconds.

### Comment on an artifact

1. Select some text.
2. Press `C`, or click **Comment**.
3. Write it and press ⌘⏎.

To comment on the whole file, use the button beside **Comments**. The list shows how many comments on each artifact still need an answer.

## The diff

The **Changes** panel lists the files the task changed against its base branch. Click a file, or **Open diff**, to read the diff in the center.

![A diff with a comment on one line](../../../../assets/shots/changes.png)

| Control | Shows |
|---|---|
| **All** | everything since the base branch |
| **Uncommitted** | what is not committed yet |
| **Committed** | what is |
| **Side by side** / **Unified** | two columns, or one |

Code is colored by language, and the words that changed inside a modified line have a stronger background.

Click a line number to comment on that line. Select any code and click **Comment** or press `C` to comment on exactly that. Comments on lines that are no longer in the diff are listed under **Not in this diff**.

## Send the comments

Comments wait until you send them, so finish reading first. **Send 3 comments to implement** sends all the task's open comments, on the diff and on artifacts, in one message. They go to the task's most recent session that isn't closed or failed.

| State | Means |
|---|---|
| **open** | written, not sent |
| **sent** | the agent has it |
| **resolved** | addressed, with a one-line reply saying what changed |

When the agent disagrees, it leaves the comment unresolved and says why in the session. You can edit, resolve, reopen or delete any comment yourself.

## Commit and push

Agents commit their own work. To do it by hand, write a message under the diff and click **Commit**: it takes every change in the worktree. **Push** sends the branch to `origin` with your own git credentials.

A push may rewrite the remote branch, for example after a rebase, but only if nobody else has pushed to it since you last fetched.

## Open a pull request

Opening one needs a [GitHub login](../start/install.md#what-needs-github) and at least one commit on the branch.

| How | Title and description |
|---|---|
| the `describe-pr` step of a workflow, or `/layer8:describe-pr` | written from the diff and the plan |
| **Open PR**, under the diff or in the PR panel | the task's title, and `pr-description.md` from the artifacts, or `pr-description-<sub-task name>.md` for a sub-task; empty when that file is missing |

Both push the branch first. If a pull request is already open for the branch, layer8 links it. One you opened elsewhere is found by itself; **Find PR** looks right away.

## The PR panel

![The PR panel with state, checks and review threads](../../../../assets/shots/pr.png)

| Part | Shows |
|---|---|
| top | number, base branch, state, review decision, conflicts |
| **Checks** | failures first, with the end of the log of failed GitHub Actions jobs |
| **Unresolved threads** | each open review comment; click one to open it on GitHub |
| **Pull requests** | the list, when there are several: state, checks and unresolved threads of each |

When a task has several pull requests, click one in the list to see its details below; its number opens it on GitHub. The list holds:

| Pull request | Found by |
|---|---|
| the task's own | its branch |
| others opened by the task's sessions | the output of `gh pr create` in the session |
| an earlier one from the same branch | it stays listed when a new one replaces it |
| the sub-tasks' | the same rules, in each sub-task |

One opened on the GitHub site from another branch is not found. For a sub-task's pull request, **Open sub-task** goes to the sub-task.

It refreshes every 90 seconds, or when you click **Refresh**. Two buttons start a new session for the pull request shown, on the task it belongs to:

- **Fix CI**, when checks fail: reads the log, reproduces the failure, fixes it and pushes, until the checks pass or it is stuck.
- **Address comments**, when there are unresolved threads or requested changes: changes the code or answers, pushes, and replies on GitHub as you.

The `pr-care` [workflow](workflows.md) runs both, one after the other.

### The badge in the sidebar

Hover a task's pull request icon to see what needs attention most:

| Word | Means |
|---|---|
| `conflicts` | it conflicts with its base branch |
| `failing` | a check fails |
| `changes` | a reviewer requested changes |
| `draft` | it is a draft |
| `checks` | checks are running |
| `approved` | approved, and nothing above applies |
| `review` | it waits for a review |
| `merged`, `closed` | it is finished |

The list is in order: a pull request with conflicts and a failing check says `conflicts`.

## Stacked pull requests

Each sub-task's pull request targets the branch it is stacked on, so reviewers see only that part. The first one targets **the task's own branch**, not `main`:

| Pull request | From | Into |
|---|---|---|
| 1 | `eng-482-pr1-store` | `eng-482` |
| 2 | `eng-482-pr2-api` | `eng-482-pr1-store` |
| last | `eng-482` | `main` |

Ship a stack in this order:

1. **Before the first pull request**, make sure the task's branch is on GitHub, which refuses a pull request into a branch it doesn't have. **Push** is disabled while the branch has no commits of its own, so push it from the task's terminal: `git push -u origin eng-482`.
2. **Merge from the bottom**: 1, then 2. When you delete a merged branch on GitHub, the next pull request is retargeted to the branch below.
3. **Open the last one yourself.** Bring the merged work into the task's worktree with `git pull origin eng-482`, then click **Open PR** on the task. The `feature` workflow opens the sub-tasks' pull requests, not this one.

layer8 shows the state of the stack but never merges or rebases it for you. Ask a session in the sub-task to rebase when a lower pull request changes.
