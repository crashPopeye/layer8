---
title: Install
description: What you need, Homebrew, the install script, the DMG, the CLI, what needs GitHub, updates and uninstall.
---

Run this in a Terminal:

```sh
brew trust --cask crashpopeye/tap/layer8 && brew install --cask crashpopeye/tap/layer8
```

layer8 runs on macOS, on Apple Silicon and Intel (one universal build). It needs `git` and at least one agent CLI. A GitHub login is only needed for pull requests.

## What you need

| Tool | Needed for | Check |
|---|---|---|
| `git` | projects, worktrees, commits | `git --version` |
| [Claude Code](https://claude.com/claude-code) (`claude`), Codex (`codex`), or both | agent sessions | `claude --version`, `codex --version` |
| [GitHub CLI](https://cli.github.com) (`gh`), logged in | pull requests and CI. Optional | `gh auth status` |

Log in to `claude` and `codex` the way you normally do: layer8 runs those CLIs as you. It looks for both on your **login shell's `PATH`**, so what works in a new Terminal window works in layer8.

## Homebrew

The command above installs `/Applications/layer8.app`, puts the `layer8` command on your `PATH`, and clears the quarantine flag so macOS doesn't block the first launch. `brew trust` is there because the cask comes from a third-party tap, [crashPopeye/homebrew-tap](https://github.com/crashPopeye/homebrew-tap).

layer8 updates itself, so a plain `brew upgrade` skips it.

## Install script

Without Homebrew:

```sh
curl -fsSL https://crashpopeye.github.io/layer8/install.sh | sh
```

[The script](https://crashpopeye.github.io/layer8/install.sh) downloads the latest release, replaces `/Applications/layer8.app` and opens it. Run it again to reinstall. It doesn't install the `layer8` command; [link it yourself](#the-layer8-command).

## DMG

1. Download `layer8_<version>_universal.dmg` from the [latest release](https://github.com/crashPopeye/layer8/releases/latest).
2. Open it and drag **layer8** into **Applications**.
3. Open layer8.

Releases are not notarised by Apple, so macOS may say that a copy downloaded with a browser is damaged or can't be opened. Clear the quarantine flag once:

```sh
xattr -dr com.apple.quarantine /Applications/layer8.app
```

## First launch

The app installs the daemon `layer8d` as a launchd agent named `dev.layer8.daemon`, listening on `127.0.0.1:7979`. It starts at login and keeps your sessions running when the window is closed. You then see the Welcome screen; continue with the [Quick start](quick-start.md).

## The layer8 command

Homebrew links it. Otherwise, link the binary inside the app:

```sh
sudo ln -sf /Applications/layer8.app/Contents/MacOS/layer8d /usr/local/bin/layer8
layer8 get
```

`layer8 get` prints your projects, the workflows and the actions you can apply. See [CLI](../reference/cli.md).

## What needs GitHub

layer8 takes its GitHub token from `githubToken` in [`config.json`](../reference/configuration.md), or else from `gh auth token`.

| Feature | Needs a token | Uses |
|---|---|---|
| Projects, tasks, sessions, workflows, artifacts, comments, commits | no | local files and local git |
| Push | no | your own git credentials |
| Open a pull request; its state, checks, failing logs and review threads | **yes** | the GitHub API |
| App updates | no | public releases; a token is sent when there is one |

Log in when you need it:

```sh
gh auth login
```

## Updates

layer8 checks for a new release at launch and then every hour. When there is one, **Update to x.y.z** appears in the title bar. It opens the changelog with two buttons: **Later** and **Install and restart**.

The app checks the update's signature before installing it. Sessions are not interrupted: the old daemon keeps serving while any session is busy, and the new version takes over once none is.

If an update check fails with a `403` on a shared network, you have probably hit GitHub's limit for anonymous requests. `gh auth login` fixes it.

## Where your data is

Everything is in `~/.layer8`. Set `LAYER8_HOME` to move it. [Configuration](../reference/configuration.md) lists every file.

| Path | Holds |
|---|---|
| `config.json` | your daemon settings |
| `layer8.db` | projects, tasks, sessions, transcripts, workflow runs |
| `tasks/<task>/` | the artifacts of a task and its sub-tasks |
| `worktrees/<project>/<task>/` | one git worktree per task and sub-task |
| `scratch/` | the repository of [quick tasks](../guides/tasks.md#quick-tasks) |
| `workflows/` | your own workflows |
| `logs/daemon.log` | the daemon's log |

layer8 also keeps a copy of its skills for Codex in `~/.agents/skills/`, in the folders `layer8` and `layer8-*`.

## Uninstall

With Homebrew:

```sh
brew uninstall --cask layer8         # keep your data
brew uninstall --cask --zap layer8   # also remove ~/.layer8
```

Otherwise:

```sh
launchctl bootout gui/$(id -u)/dev.layer8.daemon
rm -f ~/Library/LaunchAgents/dev.layer8.daemon.plist /usr/local/bin/layer8
rm -rf /Applications/layer8.app
```

Removing `~/.layer8` deletes every worktree, with any uncommitted work in it. Task branches stay in your repositories; run `git worktree prune` in each one afterwards.
