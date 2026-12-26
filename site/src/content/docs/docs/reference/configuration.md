---
title: Configuration
description: Every key of config.json and ui.json with its default, and what each file in ~/.layer8 is.
---

layer8 has two settings files in `~/.layer8`. `config.json` configures the daemon and you edit it by hand. `ui.json` holds what you change in the window, and is written for you.

## config.json

The file is optional: write only the keys you change. The daemon reads it when it starts, so restart it after an edit. Restarting stops the sessions and terminals that are running.

```sh
launchctl kickstart -k gui/$(id -u)/dev.layer8.daemon
```

```json
{
  "maxSessions": 4,
  "apps": {"terminal": "iTerm", "editor": "Cursor"},
  "autoApproveDo": true
}
```

| Key | Default | What it does |
|---|---|---|
| `addr` | `"127.0.0.1:7979"` | where the daemon listens. In-app updates always check port 7979, so they stop working if you change it |
| `maxSessions` | `6` | how many agent processes run at once; more sessions wait as `queued` |
| `apps.terminal` | `"Terminal"` | the macOS app used by **Open in terminal app** (`open target=terminal`) |
| `apps.editor` | `"Visual Studio Code"` | the macOS app used by **Open in editor** (`open target=editor`) |
| `githubToken` | `""` | the GitHub token for pull requests, checks and CI logs. Empty uses `gh auth token` |
| `autoApproveDo` | `false` | lets sessions call the layer8 `do` tool without asking you |
| `updateRepo` | `"crashPopeye/layer8"` | the GitHub repository whose latest release the app updates to |
| `pluginDir` | `""` | the folder of the layer8 skills sessions load. Empty installs the bundled ones in `~/.layer8/plugin` at every start. Point it at a checkout's `plugin/` to work on the skills |
| `githubApi` | `"https://api.github.com"` | the base URL of the GitHub API, for a proxy or tests. Pull requests still need an `origin` on github.com |

## ui.json

Change these in the window or with `layer8 do`, rather than in the file. They apply at once.

| Key | Default | Set with |
|---|---|---|
| `theme` | `"layer8"` | `layer8 do ui:theme set theme=ocean` |
| `mode` | `"dark"` | `layer8 do ui:theme set mode=system` |
| `accent` | none | `layer8 do ui:theme set-accent color=#a78bfa` |
| `layout` | none | the window, as you rearrange it |
| `presets` | `{}` | `layer8 do ui:layout save-preset name=Triage` |
| `settings.defaults` | `{}` | `layer8 do ui:settings set-defaults harness=codex effort=high` |
| `settings.keys` | `{}` | `layer8 do ui:settings bind command=new-task key=⌘⇧J` |
| `settings.statusBar` | `{"left": ["hints"], "right": ["usage", "sessions", "connection"]}` | `layer8 do ui:settings set-status-bar 'left:=["branch"]' 'right:=["usage"]'` |
| `settings.shortcuts` | one rule: the task's link | `layer8 do ui:settings set-shortcuts 'shortcuts:=[…]'` |
| `settings.stages` | `["Todo", "In progress", "In review", "Done"]` | `layer8 do ui:settings set-stages 'stages:=["Backlog","Building","Shipped"]'` |
| `settings.sound` | `{"on": true, "name": "chime"}` | `layer8 do ui:settings set-sound name=bell` |
| `settings.vimKeys` | `true` | `layer8 do ui:settings set-vim-keys on:=false` |
| `settings.vimEditor` | `false` | `layer8 do ui:settings set-vim-editor on:=true` |
| `settings.labelMode` | `false` | `layer8 do ui:settings set-label-mode on:=true` |
| `settings.pinnedPanels` | `[]` | `layer8 do ui:settings pin-panel panel=pr on:=true` |
| `settings.sources` | `[]` | `layer8 do ui:marketplace add-source source=owner/repo` |
| `settings.installed` | `{}` | `layer8 do ui:marketplace install source=owner/repo id=<plugin id>` |

`settings.defaults` takes these keys. Leave one out to use the harness's own default.

| Key | Values |
|---|---|
| `harness` | `claude` (used when unset) or `codex` |
| `model`, `effort` | what the harness offers. They apply only to sessions on the default harness |
| `permissionMode` | `acceptEdits`, `auto`, `plan` or `bypassPermissions` |
| `autopilot` | `"true"` puts the workflow preselected for a project's new tasks, the one named after the project, on autopilot. Set it from the CLI; Settings does not show it |

What each setting looks like in the window is in [The window](../guides/panels.md#settings).

## The ~/.layer8 folder

Set `LAYER8_HOME` to use another folder.

| Path | What |
|---|---|
| `config.json`, `ui.json` | the settings above |
| `token` | the API token the app, the CLI and agents use. Created on first start, readable only by you |
| `layer8.db` | SQLite: projects, tasks, sessions, transcripts, approvals, workflow runs, comments, and `actions_log`, every action with who ran it |
| `tasks/<task>/` | each task tree's shared artifacts |
| `worktrees/<project>/<task>/` | one git worktree per task. A sub-task's folder joins the levels with `--`, such as `eng-482--pr1-schema` |
| `scratch/` | the repository behind quick tasks, created with the first one |
| `workflows/*.yaml` | your workflows. A file named like a built-in replaces it |
| `plugins/*.js` | your plugins, and the ones installed from a source (named by plugin id) |
| `themes/*.json` | your themes |
| `plugin/` | the bundled layer8 skills, replaced at every daemon start |
| `logs/daemon.log` | the daemon's log |

layer8 also writes outside this folder:

| Path | What |
|---|---|
| the login Keychain, service `dev.layer8.connections` | one credential per plugin connection, named by plugin id. The tokens are never written to `~/.layer8` |
| `~/Library/LaunchAgents/dev.layer8.daemon.plist` | what keeps the daemon running |
| `~/.agents/skills/layer8`, `~/.agents/skills/layer8-*` | the same skills for Codex, replaced at every daemon start |

The Keychain is shared by every `LAYER8_HOME`: uninstalling a plugin from one removes its credential for all of them.

A `layer8.db` from before layer8 versioned its database is moved to `layer8.db.legacy` on first start.

## Environment

| Variable | Does |
|---|---|
| `LAYER8_HOME` | the folder to use instead of `~/.layer8`, for the daemon and the CLI |
| `SHELL` | the shell in-app terminals run, default `/bin/zsh` |

`layer8 ensure` writes the current `LAYER8_HOME` into the launchd agent.
