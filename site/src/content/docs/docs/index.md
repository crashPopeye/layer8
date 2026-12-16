---
title: Overview
description: What layer8 is, who it's for, the one idea behind it, and a day with it.
---

layer8 is a macOS desktop app for running coding agents (Claude Code and Codex) on real work. You add a git repository as a project and create a task for each piece of work. Every task gets its own branch and worktree, agents run inside it as sessions, and you take the work from a first message to a reviewed diff and an open pull request in one window. A background daemon keeps the agents running when the window is closed.

![The layer8 window: projects and tasks in the sidebar, a session in the center, artifacts and changes on the right](../../../assets/shots/window.png)

## Who it's for

Developers who already use `claude` or `codex` in a terminal and want several pieces of work in flight without juggling branches, terminals and notes by hand. layer8 is single-user and runs on your Mac. It uses the agent CLIs you already have, with their own logins.

## The idea: get and do

Everything in layer8 is a **node** with an address: `project:billing-api`, `task:fix-invoice-rounding`, `session:3f9a1c2e`, even `ui:layout`. There are two operations:

- `get` reads a node: its fields, its children, and the actions it accepts right now.
- `do` applies one of those actions.

The window, the `layer8` command line and the agents all use the same two. An agent can create a sub-task or open a pull request the way you do, and a panel is a view built from `get` with buttons that call `do`. The interface is therefore yours to shape: describe the panel you want and an agent can write it. Answering an approval is the exception: only you can do that, in the window.

[Panels, get and do](concepts/panel-get-do.md) explains the model with examples.

## A day with layer8

| You | layer8 |
|---|---|
| Press ⌘N, describe a rounding bug, pick the `quick-fix` workflow and send | creates the task, its branch and its worktree, and starts an agent on the first step |
| Start a second task, `eng-482`, on the `feature` workflow | runs it beside the first one, in a separate worktree |
| Hear a chime: a row says **approve** | shows the command the agent wants to run; you press `A` to allow it |
| Open the plan for `eng-482`, select a sentence, press `C`, send the comment | the agent revises the plan and resolves the comment with a reply |
| Click **Next ▸** | starts one session per planned pull request, in stack order |
| Read the diff of the bug fix, comment on a line | the agent fixes it and commits |
| Click **Next ▸** | an agent writes the description and opens the pull request |
| Click **Fix CI** when a check turns red | starts an agent that reads the failing log, fixes the cause and pushes |

[Quick start](start/quick-start.md) walks through the first one step by step.

## How it fits together

```mermaid
flowchart LR
  U[You] --> W[layer8.app window]
  U --> CLI[layer8 CLI]
  W -- get / do + live events --> D[layer8d daemon<br/>127.0.0.1:7979]
  CLI -- get / do --> D
  D -- starts in the task's worktree --> S[claude / codex sessions]
  S -- get / do over MCP --> D
  D --> H[(~/.layer8<br/>database, worktrees, artifacts)]
  D -- optional --> GH[GitHub: pull requests, checks]
```

The daemon `layer8d` owns all the state and every agent process. The window can close, reload or update without stopping a session.

## All the docs

| Page | Answers |
|---|---|
| **Start here** | |
| [Install](start/install.md) | What you need, Homebrew, the DMG, the CLI, what needs GitHub, updates, uninstall |
| [Quick start](start/quick-start.md) | From an empty window to an open pull request |
| **Concepts** | |
| [Concepts](concepts/index.md) | Projects, tasks and sub-tasks, worktrees, artifacts, sessions, approvals, comments |
| [Panels, get and do](concepts/panel-get-do.md) | The node tree and the two operations everything is built from |
| **Use it** | |
| [Tasks](guides/tasks.md) | The sidebar, creating and naming tasks, statuses, sub-tasks, the task card, archiving |
| [Sessions](guides/sessions.md) | Starting agents, the composer, approvals, questions, usage, terminals, Claude Code and Codex |
| [Review and ship](guides/review.md) | Artifacts, comments, the diff, commits, pull requests, stacks |
| [Workflows & skills](guides/workflows.md) | The built-in workflows and skills, autopilot, the editor, the YAML format |
| [The window](guides/panels.md) | Layout, tabs, presets, themes, status bar, settings, ⌘K, keys |
| **Extend it** | |
| [Build a panel](guides/build-a-panel.md) | From a plain-language request to a working panel |
| [Plugins](guides/plugins.md) | Finding, installing and sharing panels |
| [Agents](guides/agents.md) | How agents read and drive layer8 |
| [Contributing](guides/contributing.md) | Repo layout, building from source, releasing |
| **Reference** | |
| [Actions](reference/actions.md) | Every action on every node |
| [CLI](reference/cli.md) | `layer8 get` and `layer8 do` |
| [Configuration](reference/configuration.md) | Every setting with its default, and the `~/.layer8` folder |
| [Plugin SDK](reference/plugin-sdk.md) | The `sdk` a plugin receives |

layer8 is open source under the [Apache-2.0 license](https://github.com/crashPopeye/layer8/blob/main/LICENSE).
