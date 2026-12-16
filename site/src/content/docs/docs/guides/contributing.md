---
title: Contributing
description: How layer8 is built, where things live in the repository, running it from source, CI, the website and releasing.
---

layer8 is a Go daemon (`layer8d`), a macOS window (Tauri and React) and a Claude Code plugin of skills. Run the daemon with `make dev` and the UI with `npm run dev`, and open a pull request titled as a Conventional Commit. CI must pass before merge.

## Architecture

The daemon owns all state and every agent process. It runs as the launchd agent `dev.layer8.daemon` and outlives the window. The window, the CLI, agents and plugins are all clients of one tree of nodes.

```mermaid
flowchart LR
  subgraph App["layer8.app (Tauri)"]
    WV["React UI, dockview, plugins"]
    RS["Rust shell: window, folder picker, updater"]
  end
  D["layer8d 127.0.0.1:7979<br/>SQLite in ~/.layer8"]
  RS -- "layer8d ensure → url, token" --> D
  WV -- "get, do, live events" --> D
  CLI["layer8 get / do"] -- HTTP --> D
  D -- "runs" --> CL["claude, codex"]
  CL -- "MCP: resources, do" --> D
  D -- "pull requests, checks, releases" --> GH["GitHub"]
  D -- "proxied calls, OAuth" --> SV["Plugin services"]
```

## The node tree

A node has an address, fields, children and the actions valid now, each with a JSON Schema for its arguments. [Nodes and actions](../reference/actions.md) lists them all.

A package adds a kind with `tree.Register`. It adds to another package's kind with `Extend` (actions), `AddFields`, `AddChildren` and `Wrap`. That is how `diff`, `github`, `workflows`, `comments`, `terminals` and `sessions` add to `task` without `tasks` knowing about them.

An action's `When` says whether it applies. Set `Live` when that depends on something outside layer8, such as git: the daemon then checks fresh state before running it. The window reads the last known git state and is told when it changes, while the CLI and agents wait for the current one.

## Repository layout

| Path | Role |
|---|---|
| `cmd/layer8d` | `serve`, `ensure` and the CLI (`get`, `do`) |
| `internal/tree` | kinds, actions, `Get` and `Do`, argument checks, text rendering |
| `internal/daemon` | wiring, serving, the launchd agent, restarting on a new binary once idle |
| `internal/server` | HTTP API, host, origin and token checks, live events |
| `internal/mcp` | the MCP endpoint for agents |
| `internal/config`, `internal/store` | `config.json` and the token; SQLite and its migrations |
| `internal/projects` | `app` and `project`, and the scratch repository of quick tasks |
| `internal/tasks`, `internal/gitx` | tasks, sub-tasks, artifacts; git commands, worktrees and cached git reads |
| `internal/sessions` | sessions, approvals, transcripts, the process limit, usage |
| `internal/harness` | the `claude` and `codex` adapters |
| `internal/terminals` | shells on pseudo-terminals, streamed over WebSocket |
| `internal/workflows` | workflow files, the built-in ones, and runs |
| `internal/diff`, `internal/github`, `internal/comments` | diff, commit and push; pull requests, checks and threads; review comments |
| `internal/shortcuts` | shortcuts pinned to a task or session |
| `internal/ui` | layouts, themes, settings, plugins and plugin sources; `sdk.md` is the plugin SDK page |
| `internal/connections` | OAuth sign-in, Keychain storage, and the proxy plugins call services through |
| `internal/update` | the app's update feed |
| `internal/testkit` | test helpers |
| `plugin/` | the bundled skills, in `plugin/skills/<name>/SKILL.md` |
| `app/` | the window (below) |
| `e2e/` | the end-to-end check with the real `claude` |
| `scripts/` | building the app, releasing, the Homebrew cask |
| `site/` | the landing page and these docs |

Inside `app/src`:

| Path | Role |
|---|---|
| `shell/` | title bar, sidebar frame, status bar, ⌘K, Settings, notifications, update dialog |
| `dock/` | tabs, panes, the right column, layouts |
| `panels/` | one file or folder per built-in panel, registered in `panels/index.tsx` |
| `plugins/` | the plugin loader and the `sdk` object |
| `viewers/` | Markdown, code and file viewers |
| `comments/` | comments on artifacts and diffs |
| `components/` | shared pieces; `components/ui/` is shadcn |
| `lib/` | daemon client, node store, keys, palette, themes, and the in-memory mock |

`app/src-tauri/` is the Rust shell.

## Run from source

You need Go (the version in `go.mod`) and Node 22. Building the app also needs Rust, which `make app` installs if it is missing.

```sh
make test     # go test ./...
make daemon   # builds bin/layer8d and bin/layer8
make dev      # runs the daemon from source in ./.dev-home
```

`make dev` listens on port 7979, like an installed layer8. To run both, give it another port first:

```sh
mkdir -p .dev-home && echo '{"addr":"127.0.0.1:7980"}' > .dev-home/config.json
```

Then open the UI in a browser:

```sh
cd app && npm ci && npm run dev
open "http://localhost:5173/?url=http://127.0.0.1:7980&token=$(cat ../.dev-home/token)"
```

Without a daemon to reach, the UI runs on an in-memory mock with demo data. `npm run tauri dev` opens it in the real window instead; that one runs `layer8d ensure`, so it uses and refreshes your launchd agent.

Two things are shared with an installed layer8 even when the home folder is not: the Keychain entries of plugin connections, and the Codex skills in `~/.agents/skills`, which every daemon start replaces.

To work on the skills, set `pluginDir` in `.dev-home/config.json` to the repository's `plugin/` folder.

Before you push:

```sh
gofmt -l . && go vet ./... && go test ./...
cd app && npm run typecheck && npm test
```

## Commits and pull requests

Commit messages and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/):

```
<type>(<optional scope>)!: <imperative summary, lower case, no trailing period>
```

| Part | Rule |
|---|---|
| type | `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`, `style` or `revert` |
| scope | the area touched, such as `connections`, `app`, `tauri`, `mcp`, `site`, `plugin` |
| `!` | a breaking change; explain it in a `BREAKING CHANGE:` footer |
| summary | under 70 characters; the body says what changed and why |

Examples: `feat(connections): style the OAuth callback page`, `fix(app): keep the sidebar width after a reload`. Pull requests are squash-merged with their title as the commit message, so CI checks the title.

## CI

| Workflow | Runs on | Does |
|---|---|---|
| `ci` | pull requests | `gofmt`, `go vet`, `go test`, then the app's typecheck and tests, on Linux |
| `pr-title` | pull requests | checks the title's format |
| `pages` | pull requests and pushes to `main` that touch `site/` or `internal/ui/sdk.md` | builds the site; deploys it from `main` |
| `release` | started by hand on `main` | builds and publishes a version |

`make e2e` is run by hand. It drives a real daemon and the real `claude` through the `quick-fix` workflow on a temporary repository with a fake GitHub, so it uses a few tokens.

## The website

The landing page and these docs are in `site/`, built with Astro and Starlight.

```sh
cd site && npm ci && npm run dev
open http://localhost:4321/layer8/
```

- Docs pages are Markdown in `site/src/content/docs/docs/`. Link between them with relative `.md` paths, which also work on GitHub.
- The [Plugin SDK](../reference/plugin-sdk.md) page is generated from `internal/ui/sdk.md`. Edit that file instead.
- Screenshots are in `site/src/assets/shots/`. `npm run shots` in `site/` takes them again, using the scripts in `site/scripts/shots/`, against a throwaway daemon filled with invented data.
- `npm run build` writes the site to `site/dist/`.

## Release

Run the **release** workflow on `main` from the Actions tab with a version such as `1.4.0`, or:

```sh
gh workflow run release.yml -f version=1.4.0
```

It runs `scripts/release.sh` on a macOS runner, which:

1. builds the universal app, the DMG and the signed update bundle
2. publishes the GitHub release `v1.4.0` with generated notes and `latest.json`
3. pushes the new cask to `<owner>/homebrew-tap`

Its secrets live in the `release` environment:

| Secret | Value |
|---|---|
| `LAYER8_UPDATER_KEY` | the private key that signs updates |
| `TAP_DEPLOY_KEY` | the private half of an SSH deploy key with write access to `<owner>/homebrew-tap` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`, `APPLE_SIGNING_IDENTITY` | optional: the key's password and an Apple signing identity. Without an identity the app is signed ad hoc |

To build on your Mac, `make app` writes the app and the DMG under `app/src-tauri/target/universal-apple-darwin/release/bundle/`. `make release VERSION=1.4.0` does the whole release from there. It needs a clean tree pushed to `origin`, and SSH push access to the tap.

The update key is `~/.layer8-release/updater.key`, and its public half is in `app/src-tauri/tauri.conf.json`. If the key is lost, installed apps cannot verify new updates.

### How updates reach the app

The app asks its own daemon, which reads the latest release of `updateRepo`. After the install, the new app runs `layer8d ensure`, and the old daemon restarts once no session is busy.

```mermaid
sequenceDiagram
  participant A as layer8.app
  participant D as layer8d
  participant G as GitHub
  A->>D: GET /api/update/latest.json
  D->>G: latest release and its latest.json
  D-->>A: version, changelog, asset URLs on the daemon
  A->>D: GET /api/update/asset/<id>
  D->>G: download
  D-->>A: bundle, signature checked, installed
```
