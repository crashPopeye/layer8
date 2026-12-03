<p align="center"><img src="site/public/layer8-icon.svg" width="128" alt="layer8"></p>

<h1 align="center">layer8</h1>

<p align="center"><i>The missing layer between your agents and you.</i></p>

A macOS desktop app for running coding agents on real work. Add a git repository, create a task, and layer8 gives it its own branch and worktree. Claude Code or Codex sessions run inside the task, share one artifacts folder across the whole task tree, and workflows chain skills (research → plan → implement → open the PR) that drive the app themselves. Big work splits into stacked sub-tasks, one pull request each, and a session is two clicks from a reviewed diff and an open PR.

![layer8 main window](site/src/assets/screenshot.png)

**Docs:** [crashpopeye.github.io/layer8](https://crashpopeye.github.io/layer8/)

## Install

Needs macOS, `git`, and `claude` and/or `codex` on your login shell's `PATH`.

```sh
brew trust --cask crashpopeye/tap/layer8 && brew install --cask crashpopeye/tap/layer8
```

It installs layer8 into `/Applications` and links the `layer8` CLI. No Homebrew? `curl -fsSL https://crashpopeye.github.io/layer8/install.sh | sh`, or see [Install](site/src/content/docs/docs/start/install.md).

A GitHub login (`gh auth login`) is only needed to open pull requests and read CI. Details in [Install](site/src/content/docs/docs/start/install.md).

## Documentation

| Page | Answers |
|---|---|
| [Overview](site/src/content/docs/docs/index.md) | What layer8 is, who it's for, a day with it |
| [Install](site/src/content/docs/docs/start/install.md) | Prerequisites, Homebrew, Gatekeeper, the CLI, what needs GitHub, updates, uninstall |
| [Quick start](site/src/content/docs/docs/start/quick-start.md) | First project → task → workflow → diff → pull request |
| [Concepts](site/src/content/docs/docs/concepts/index.md) | The node tree, tasks and sub-tasks, worktrees, artifacts, sessions, approvals, comments |
| [Workflows & skills](site/src/content/docs/docs/guides/workflows.md) | The built-in workflows and skills, autopilot, writing your own workflow |
| [Panels & customisation](site/src/content/docs/docs/guides/panels.md) | Panels, layouts, themes, plugins, ⌘K, links to issues |
| [Configuration](site/src/content/docs/docs/reference/configuration.md) | Every setting with its default, the `~/.layer8` layout |
| [CLI](site/src/content/docs/docs/reference/cli.md) | `layer8 get` and `layer8 do` |
| [Plugin SDK](internal/ui/sdk.md) | The `sdk` a panel plugin receives |
| [Contributing](site/src/content/docs/docs/guides/contributing.md) | Architecture, repo layout, building from source, releasing |

## License

[Apache-2.0](LICENSE)
