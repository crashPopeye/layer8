---
title: Quick start
description: From an empty window to an open pull request, one step at a time.
---

This page takes one small change from an empty window to an open pull request. It uses a repository called `billing-api` and a bug in how invoices are rounded; use any git repository of yours. You need layer8 [installed](install.md) and `claude` or `codex` working in a new Terminal window. Only the last step needs a GitHub login.

## 1. Add a project

On first launch you see **Welcome to layer8**. Click **Add project** and pick the folder of a git repository.

![The Welcome screen with its two steps, Add your first project and Tailor layer8 to how I work, above the concept cards](../../../../assets/shots/welcome.png)

**You should see** `billing-api is ready.` and the project in the sidebar. layer8 doesn't change your checkout: it records the path, and tasks work in their own worktrees.

The second step, **Tailor layer8**, is optional. An agent looks at the repository, asks you up to five questions, shows a summary, and only then sets up a workflow for the project, your session defaults and your task statuses. You can run it later: press ⌘K and choose **Welcome**.

## 2. Describe the task

Press ⌘N, or click **New task** in the sidebar. A draft opens. Nothing is created until you send.

![A new task draft: the composer, with the base branch, workflow and options below it](../../../../assets/shots/new-task.png)

1. Check the project after **New task in**.
2. Type what you want: `Invoice totals are off by a cent: round half-even instead of half-up`.
3. Open **Workflow:** and pick `quick-fix`. Its steps are implement, then describe-pr.
4. Leave **Autopilot** off, so layer8 waits for you between the steps.
5. Press ⏎.

**You should see** a new task in the sidebar and a session at work in the center. Claude (Haiku) writes its title and picks its branch name from the purpose of your message, which takes a second or two. Behind it:

| Created | Example |
|---|---|
| a branch, from the project's default branch | `fix/round-invoice-totals-half-even-k3vq` |
| a worktree | `~/.layer8/worktrees/billing-api/round-invoice-totals-half-even-k3vq/` |
| an artifacts folder | `~/.layer8/tasks/round-invoice-totals-half-even-k3vq/` |

To choose the branch name yourself, set **Options → Slug** before you send.

## 3. Follow it

The card at the bottom of the sidebar shows the focused task: its branch, its status and its workflow.

| Mark | The step |
|---|---|
| `●` | is running |
| `✓` | is done |
| `◐` | is next and waits for you |
| `○` | comes later |

The agent's work folds into one line, **Working…**, then **Worked for 3 minutes**. Click it to see each tool call.

When the agent needs permission, the task's row says **approve** and the session shows what it wants to run.

![A session asking to run a command, with Allow, Always and Deny](../../../../assets/shots/approval.png)

Press `A` to allow or `D` to deny. **Always** (`⇧A`) stops the agent asking for the same kind of call. You can go on with other work meanwhile: layer8 plays a sound when a session finishes or needs you.

## 4. Review the diff

Open the **Changes** panel on the right and click **Open diff**.

![The diff of a task with a comment on one line](../../../../assets/shots/changes.png)

To ask for a change, click a line number, write the comment and press ⌘⏎. Then click **Send 1 comment to implement**.

**You should see** the comment arrive in the session. The agent changes the code and marks the comment resolved, with a reply saying what it did.

## 5. Open the pull request

Log in to GitHub once, in a terminal:

```sh
gh auth login
```

Then click **Next ▸** on the task card. A new session writes the description, pushes the branch and opens the pull request.

**You should see** the pull request's number on the task card, and its checks and review threads in the **PR** panel.

![The PR panel with the state of the pull request and its checks](../../../../assets/shots/pr.png)

If a check fails, click **Fix CI** in that panel. If reviewers leave comments, click **Address comments**.

## 6. Clean up

Right-click the task and choose **archive** once the pull request is merged. Its worktree is removed; its branch, artifacts and sessions stay.

## Where next

| To | Read |
|---|---|
| organise many tasks | [Tasks](../guides/tasks.md) |
| get more out of the composer, approvals and terminals | [Sessions](../guides/sessions.md) |
| split big work into a stack of pull requests | [Workflows & skills](../guides/workflows.md) |
| understand why panels, the CLI and agents work alike | [Panels, get and do](../concepts/panel-get-do.md) |
| build your own panel | [Build a panel](../guides/build-a-panel.md) |
