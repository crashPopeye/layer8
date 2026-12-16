---
title: CLI
description: layer8 get reads any node, layer8 do acts on it. Usage, examples, jq recipes and the HTTP API.
---

The `layer8` command has two verbs. `layer8 get <address>` prints a node with its children and the actions valid on it now. `layer8 do <address> <action> key=value` applies one. It talks to the same daemon as the window, so a change made here shows there at once.

## Set it up

Homebrew links the command for you. If you installed another way, link it once:

```sh
sudo ln -sf /Applications/layer8.app/Contents/MacOS/layer8d /usr/local/bin/layer8
```

It connects to `addr` from [`config.json`](configuration.md) (default `127.0.0.1:7979`) with the token in `~/.layer8/token`. If the daemon is not running, open the app or run `layer8 ensure`.

## Usage

| Command | Does |
|---|---|
| `layer8 get [address] [--json] [--depth N]` | reads a node. The address defaults to `app`, the depth of children to `1`; the daemon accepts `0` to `32` |
| `layer8 do <address> <action> [k=v] [k:=json]` | applies an action |
| `layer8 do --json '[{"target","action","args"}]'` | applies several actions in one call |
| `layer8 ensure` | installs or refreshes the launchd agent, waits for the daemon, prints `{"url","token"}` |
| `layer8 serve` | runs the daemon in the foreground; launchd normally does this |

`k=v` always passes a string. `k:=json` passes a number, a boolean, an array or an object:

```sh
layer8 do task:eng-482 set-autopilot autopilot:=true
layer8 do task:eng-482 commit message="Round half-even" 'paths:=["invoice.go"]'
```

`layer8 do` prints one line per action, `ok <address>: <message>` or `error <address>: <message>`, and exits with status 1 when any failed. Actions in one call run in order and independently: a failure does not stop the next ones.

The output of `layer8 get` ends with the node's actions and their arguments, optional ones marked `?`, so it is also the help for `layer8 do`. The full list is in [Nodes and actions](actions.md).

## Examples

Add a project, create a task and run a workflow on it:

```sh
layer8 do app add-project path=$HOME/code/billing-api
layer8 do project:billing-api create-task title="Fix invoice rounding" slug=fix-invoice-rounding
layer8 do task:fix-invoice-rounding run-workflow workflow=quick-fix
layer8 do task:fix-invoice-rounding next-step
```

Start a session and talk to it:

```sh
layer8 do task:fix-invoice-rounding start-session prompt="Round invoice totals half-even" harness=codex
layer8 do session:3f9a2c1d say text="Also add a test for 0.005"
```

You cannot answer approvals from the CLI: `allow` and `deny` work only in the window.

Split a task into stacked sub-tasks and run a workflow on autopilot:

```sh
layer8 do task:eng-482 create-subtask name=pr1-schema
layer8 do task:eng-482 create-subtask name=pr2-api base=pr1-schema
layer8 do task:eng-482 run-workflow workflow=feature autopilot:=true
```

Drive the window:

```sh
layer8 do ui:layout open-panel panel=pr position=right
layer8 do ui:layout focus addr=task:eng-482
layer8 do ui:layout notify text="Nightly build is green" level=success
```

Commit, then open a draft pull request:

```sh
layer8 do --json '[{"target":"task:fix-invoice-rounding","action":"commit","args":{"message":"Round half-even"}},
                   {"target":"task:fix-invoice-rounding","action":"open-pr","args":{"draft":true}}]'
```

## Recipes with jq

List the sessions waiting for your approval, across every project:

```sh
layer8 get app --depth 32 --json | jq -r '
  .. | objects | select(.kind == "session" and .status == "waiting") | "\(.addr)\t\(.title)"'
```

Print every active task with its branch, git state and pull request:

```sh
layer8 get app --depth 32 --json |
  jq -r '.. | objects | select(.kind == "task" and .status == "active") | .addr' |
  while read -r task; do
    layer8 get "$task" --depth 0 --json | jq -r '
      [.addr, .fields.branch,
       "↑\(.fields.ahead // 0) ↓\(.fields.behind // 0) ●\(.fields.git.changed // 0)",
       (.fields.pr.url // "no PR")] | @tsv'
  done
```

Show the failing checks of a task's pull request with the end of their logs:

```sh
layer8 get task:eng-482 --json | jq -r '
  .fields.pr.checks[]? | select(.state == "failure") | "\(.name)\n\(.logTail // "")\n"'
```

List the open review comments of a task:

```sh
layer8 get task:eng-482 --json | jq -r '
  .fields.comments[] | select(.status == "open") | "\(.path):\(.line // "-") \(.body)"'
```

Show how much of each rate limit is used, and the tokens spent today without cache:

```sh
layer8 get usage --json | jq -r '.fields.limits[]? | "\(.harness) \(.window) \(.usedPercent)%"'
layer8 get usage --json | jq '[.fields.today[] | .input + .output] | add // 0'
```

Create a task and keep its address, through the HTTP API because it answers in JSON:

```sh
task=$(curl -s -H "Authorization: Bearer $(cat ~/.layer8/token)" -H "X-Layer8-Actor: cli" \
  -d '{"ops":[{"target":"project:billing-api","action":"create-task","args":{"title":"Export invoices"}}]}' \
  http://127.0.0.1:7979/api/do | jq -r '.results[0].addr')
layer8 do "$task" start-session prompt="Export invoices as CSV"
```

## Other ways in

The CLI is one of four ways into the same nodes. They take the same actions.

| Way in | Read | Act |
|---|---|---|
| CLI | `layer8 get project:billing-api` | `layer8 do app add-project path=…` |
| HTTP | `GET /api/node?addr=app&depth=1` | `POST /api/do` with `{"ops":[{"target","action","args"}]}` |
| MCP, `POST /mcp`, for agents | resource `layer8://project/billing-api`, or `layer8://here` | tool `do` |
| Plugins | `sdk.get`, `sdk.watch`, `sdk.useNode` | `sdk.do` |

`GET /api/events` is a stream of server-sent events: `node` (addresses that changed), `session` (transcript events), `ui` and `toast`.

Every one of these HTTP calls needs the token, and the daemon only answers on loopback:

```sh
curl -s -H "Authorization: Bearer $(cat ~/.layer8/token)" "http://127.0.0.1:7979/api/node?addr=app&depth=1"
curl -sN -H "Authorization: Bearer $(cat ~/.layer8/token)" http://127.0.0.1:7979/api/events
```

Send `X-Layer8-Actor: cli` from scripts so the action log says where the change came from. Without it, the action is recorded as `user`.
