---
title: Agents that drive layer8
description: Every session can read and act on layer8 itself. What agents can do, what stays with you, and examples.
---

Every session in layer8 can operate layer8. The agent sees its own task, the actions valid on it, and the rest of the tree, so you can ask for "split this into three stacked PRs and start the first one" and it does it in the window in front of you.

It uses the same `get` and `do` as everything else. See [Panel + get + do](../concepts/panel-get-do.md).

## How it works

layer8 gives each session, Claude Code or Codex, an MCP server named `layer8`. You configure nothing.

| The agent wants to | It uses |
|---|---|
| Know where it is | The resource `layer8://here`, its own task |
| Read anything else | `layer8://app`, `layer8://project/billing-api`, `layer8://ui/theme`, `layer8://usage`, … |
| Act | The `do` tool, the only tool of the server |

Reading `layer8://here` returns the task as JSON: its branch, base, worktree, artifacts, pull request and sub-tasks, and the actions valid now with the schema of their arguments. A shortened example:

```json
{
  "addr": "task:eng-482",
  "kind": "task",
  "title": "Rate limit the API",
  "fields": {
    "branch": "eng-482",
    "base": "main",
    "worktree": "/Users/ada/.layer8/worktrees/billing-api/eng-482",
    "artifacts": "/Users/ada/.layer8/tasks/eng-482",
    "stage": "In progress"
  },
  "children": [{ "addr": "session:bb757469", "kind": "session", "title": "Plan", "status": "running" }],
  "actions": [{ "name": "create-subtask", "help": "Create a child task stacked on this one", "args": { "type": "object" } }]
}
```

The bundled `layer8` skill teaches the agent the addresses and conventions. The other [skills](workflows.md) use the same tool, for example to set a task's status or to finish a workflow step.

## What you can ask for

You write in plain words. These are the calls the agent makes.

### Split a task into stacked pull requests

> Split this into two stacked PRs: the store, then the API. Start on the first.

```json
{"ops":[
  {"target":"here","action":"create-subtask","args":{"name":"pr1-store"}},
  {"target":"here","action":"create-subtask","args":{"name":"pr2-api","base":"pr1-store"}},
  {"target":"task:eng-482/pr1-store","action":"start-session","args":{"skill":"layer8:implement","prompt":"Add the token-bucket store, PR 1 of 2"}}
]}
```

```text
ok task:eng-482/pr1-store: created task:eng-482/pr1-store on branch eng-482-pr1-store from eng-482
ok task:eng-482/pr2-api: created task:eng-482/pr2-api on branch eng-482-pr2-api from eng-482-pr1-store
ok session:bb757469: started session:bb757469 in task:eng-482/pr1-store
```

Both sub-tasks appear in the sidebar, each with its branch and worktree, and a second agent starts in the first one.

### Start work in another project

> The checkout needs the new field too. Open a task for it and start an agent there.

```json
{"ops":[{"target":"project:web-checkout","action":"create-task","args":{"title":"Show the rounding adjustment","slug":"show-rounding"}}]}
```

```json
{"ops":[{"target":"task:show-rounding","action":"start-session","args":{"prompt":"The API now returns rounding_adjustment. Show it under the total."}}]}
```

### Build and open a panel

> Make me a panel with the open PRs of all my projects.

The agent writes the plugin file, then opens it:

```json
{"ops":[{"target":"ui:layout","action":"open-panel","args":{"panel":"open-prs"}}]}
```

See [Build a panel](build-a-panel.md#ask-an-agent).

### Change the theme

> Give me a dark theme with a light blue accent.

```json
{"ops":[{"target":"ui:theme","action":"save","args":{"name":"sky","tokens":{"dark":{"primary":"#7dd3fc","primary-foreground":"#082f49"}}}}]}
```

The theme is saved and applied at once. You can switch back from ⌘K.

### Tell you when something is ready

> Notify me when the tests pass.

```json
{"ops":[{"target":"ui:layout","action":"notify","args":{"text":"billing-api: all tests pass","level":"success"}}]}
```

This shows a notification inside the layer8 window, not a macOS one.

## What stays with you

| | Agents | You |
|---|---|---|
| Answer approvals (`allow`, `deny`) | Refused, for every session including their own | Only you |
| Connect or disconnect a service | Refused | **Settings › Connections** |
| Act when the action isn't valid | Refused, with the reason | Same |
| Everything else in [Actions](../reference/actions.md) | Yes, if you approve the `do` call | Yes |

"Everything else" includes archiving a task, removing one for good, pushing, opening a pull request and installing a plugin. The check on those is the approval of the `do` call.

### Approving do calls

With the default permission mode, Claude Code asks you before each `do` call, like any tool outside its allowed list. You see the operations before they run. Reading nodes needs no approval. In bypass mode the agent doesn't ask.

Workflows use `do` to move from step to step. To stop approving each call in Claude Code sessions, set this in `~/.layer8/config.json` and restart the daemon:

```json
{ "autoApproveDo": true }
```

:::caution
`autoApproveDo` covers every `do` call. An agent can then start other sessions without asking, and choose the permission mode they run in. Agents still can't answer approvals.
:::

The setting has no effect on Codex sessions, which follow Codex's own approval policy for the permission mode you choose.

## Context economy

What an agent reads takes space in its context, so layer8 keeps it small:

- **One copy per node.** Reading a node returns its JSON once, with each artifact listed once. For a task with 54 artifacts this went from 29,897 to 10,543 characters when it was introduced.
- **Read by name, not by folder.** Every session is told that the artifacts folder is shared by the whole task tree, and to pick the files its step needs by their names. An agent on `pr1-store` opens the plan that covers it, not every plan.
- **Only the files that concern the task.** The list an agent gets has the artifacts written for its task and the tasks above it, and those with no recorded author. Files written only for other tasks of the tree are counted, not listed; the agent can still find them in the folder.
- **A fresh session per workflow step.** Steps hand over through artifacts, so each one starts with an empty conversation.

You can help by keeping artifact names clear: `02-plan-rate-limit.md` says more than `notes.md`.

## Other MCP clients

An agent outside layer8 can use the same server at `http://127.0.0.1:7979/mcp`, with the header `Authorization: Bearer <token>`. The token is in `~/.layer8/token`. Such a client isn't a session, so `here` isn't defined: use full addresses. Treat the token as a password. Whoever has it can drive layer8.
