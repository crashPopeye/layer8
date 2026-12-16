<p align="center"><img src="site/public/layer8-icon.svg" width="128" alt="layer8"></p>

<h1 align="center">layer8</h1>

<p align="center"><i>The missing layer between your agents and you.</i></p>

layer8 is a macOS desktop app for running coding agents on real work. Each task gets its own git branch and worktree, Claude Code or Codex sessions run inside it, and you review the diff and open the pull request from the same window.

Everything in layer8 is a node: a project, a task, a session, a comment, the window itself. `get` reads a node and lists what you can do with it; `do` does it. The window, the CLI and your agents all use those two.

```sh
layer8 get task:fix-invoice-rounding
layer8 do task:fix-invoice-rounding run-workflow workflow=quick-fix
```

Panels are built from the same two calls, so you can build the interface you want, or ask an agent to build it for you.

![The layer8 window: projects and tasks on the left, a session in the centre, artifacts and changes on the right](site/src/assets/shots/window.png)

**Docs:** [crashpopeye.github.io/layer8](https://crashpopeye.github.io/layer8/)

## Install

Needs macOS, `git`, and `claude` and/or `codex` on your login shell's `PATH`.

```sh
brew trust --cask crashpopeye/tap/layer8 && brew install --cask crashpopeye/tap/layer8
```

It installs layer8 into `/Applications` and links the `layer8` CLI. No Homebrew? `curl -fsSL https://crashpopeye.github.io/layer8/install.sh | sh`, or see [Install](site/src/content/docs/docs/start/install.md).

A GitHub login (`gh auth login`) is only needed to open pull requests and read CI. Details in [Install](site/src/content/docs/docs/start/install.md).

## Documentation

| Page | Covers |
|---|---|
| [Overview](site/src/content/docs/docs/index.md) | What layer8 is and who it is for |
| [Install](site/src/content/docs/docs/start/install.md) | Requirements, Homebrew, the CLI, updates, uninstall |
| [Quick start](site/src/content/docs/docs/start/quick-start.md) | From a first project to a pull request |
| [Concepts](site/src/content/docs/docs/concepts/index.md) | Nodes, tasks, worktrees, artifacts, sessions, approvals |
| [Panel + get + do](site/src/content/docs/docs/concepts/panel-get-do.md) | How one tree of nodes drives the window, the CLI and agents |
| [Tasks](site/src/content/docs/docs/guides/tasks.md) | Creating, splitting, tracking and archiving tasks |
| [Sessions](site/src/content/docs/docs/guides/sessions.md) | Talking to agents, approvals, models, terminals |
| [Review and ship](site/src/content/docs/docs/guides/review.md) | Diffs, comments, commits and pull requests |
| [Workflows](site/src/content/docs/docs/guides/workflows.md) | Chaining skills, autopilot, writing your own |
| [The window](site/src/content/docs/docs/guides/panels.md) | Tabs, layouts, themes, status bar, ⌘K, settings and keys |
| [Build a panel](site/src/content/docs/docs/guides/build-a-panel.md) | Writing a panel, or asking an agent for one |
| [Plugins](site/src/content/docs/docs/guides/plugins.md) | Installing plugins and signing in to their services |
| [Agents](site/src/content/docs/docs/guides/agents.md) | How agents read and drive layer8 |
| [Nodes and actions](site/src/content/docs/docs/reference/actions.md) | Every node kind, field and action |
| [CLI](site/src/content/docs/docs/reference/cli.md) | `layer8 get`, `layer8 do`, jq recipes, the HTTP API |
| [Configuration](site/src/content/docs/docs/reference/configuration.md) | Every setting, and the `~/.layer8` folder |
| [Plugin SDK](internal/ui/sdk.md) | Everything a plugin can call |
| [Contributing](site/src/content/docs/docs/guides/contributing.md) | Architecture, running from source, CI, releasing |

## License

[Apache-2.0](LICENSE)
