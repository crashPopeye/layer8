---
title: Panels & customisation
description: Panels, layouts, themes, plugins, ⌘K and links to issues.
---

The window has three areas. On the left, the **sidebar** lists projects, tasks, sub-tasks and their sessions. In the centre, the **workspace** holds tabs: sessions, artifacts, diffs, terminals and tool panels, which you can split, stack or pop out into their own window. On the right, a **column of panels** starts with the selected task's Artifacts, Changes, PR and Files. Click an artifact or a changed file there to open it as a tab next to the chat. The right column is part of the same workspace: stack as many groups there as you like, each with its own tab bar and **+**, drag any tab between the right column and the centre, and open plugin panels (Linear, Datadog…) on either side. The sidebar and the right column collapse from the title bar.

## The workspace

| Tab | Shows |
|---|---|
| **Session** | a session's transcript, approvals and message input; **Send now** delivers a queued message mid-turn |
| **Artifact** | an artifact, rendered, with comments |
| **Diff** | the diff against the base branch, line comments, **Commit**, **Push**, **Open PR** |
| **Terminal** | a shell in the task's worktree, run by the daemon: it keeps running when you close the tab |
| **Theme**, **Plugins** | the theme editor, your JS plugins and their status |

The centre's tabs sit in the title bar, browser-style, in one strip even when the workspace is split: the focused tab is highlighted and tabs shown in another pane are outlined. Drag a tab to reorder it, or drop any tab anywhere on the strip, including one from the right column, to move it into the centre; a marker shows where it lands. Middle-click a tab to close it, ⌘1–9 to jump to it. The **+** at the end of the strip opens a new session, a new terminal, an artifact, or any panel, including plugin panels. Right-click a tab to close it, close the others or those to its right, split it right or down, move it to the right column or back to the centre, or pop it out; a popped-out window keeps its own tab bar. Tool and plugin panels open on the right by default, content tabs in the centre; ⌘K also offers each panel in the other column. **Welcome** only opens in the centre: it cannot be moved to the right column or popped out. The footer shows token usage and rate-limit windows for your agents.

## Settings

⌘, or the gear in the title bar opens **Settings**: the theme, the harness, model, effort and permission mode new sessions start with, and every keyboard shortcut.

## Keys

All of these can be rebound in **Settings**.

| Key | Does |
|---|---|
| ⌘K | command palette: open panel, presets, actions, **Check for updates** |
| ⌘N | new task |
| ⌘⇧N | new sub-task of the selected task |
| ⌘T | new session in the selected task |
| ⌃` | new terminal in the selected task |
| ⌘W | close the active tab |
| ⌘⇧T | reopen the last closed tab |
| ⌘1–9 | go to tab 1–9 |
| ⌘, | settings |
| A / D | allow / deny the pending tool call |

## Layouts and presets

Drag a tab onto another pane to stack it, onto the lower part of a pane to split it down, onto an edge to split it sideways, or onto a right-column tab bar to move it to the right; pop a group out into its own window from the tab menu. The layout is saved to `~/.layer8/ui.json` as it changes.

⌘K switches between presets: **Default**, **Focus**, **Review** and **Wide diff**, plus any you save. From the CLI:

```sh
layer8 do ui:layout preset name=Review
layer8 do ui:layout save-preset name=Triage
```

## Themes

**Settings → Appearance** (or the **Theme** panel) edits the colour tokens with a live preview, switches dark, light or system, and sets an accent colour. A theme is a JSON file of token overrides saved in `~/.layer8/themes/`:

```json
{"shared": {"primary": "#38bdf8"}, "dark": {"background": "#0a0f16", "foreground": "#e6edf5"}, "light": {"background": "#f8fbff"}}
```

## Plugins

A plugin is an ES module in `~/.layer8/plugins/<name>.js`. It loads into the window and reloads when you save it, and it can register panels and ⌘K commands. `layer8 get ui:plugins` prints the plugin SDK and each plugin's status.

Ready-made plugins live in the [crashPopeye/layer8-plugins](https://github.com/crashPopeye/layer8-plugins) source. Add it, then install from **Settings → Plugins**:

```sh
layer8 do ui:marketplace add-source source=crashPopeye/layer8-plugins
```

Or ask an agent: the `make-panel` skill interviews you (what it shows, badges, third-party sign-in, area, refresh, actions) and writes the plugin.

### Plugin sources

Settings → Plugins installs plugins from sources. A source is a GitHub repository, `owner/repo` or `owner/repo@ref`, or the `https://` URL of an index file. For a repository, the index is `layer8-plugins.json` at its root:

```json
{
  "name": "Acme layer8 plugins",
  "plugins": [
    { "name": "linear", "description": "Linear issues panel", "version": "1.2.0", "file": "plugins/linear.js" }
  ]
}
```

- `name` is lowercase letters, digits and `-`; it becomes the file name, `~/.layer8/plugins/<name>.js`.
- `file` is relative to the index, or an absolute `https://` URL. It is at most 1 MB.
- When `version` changes, Settings offers an Update.

Install refuses to replace a plugin you wrote yourself, and uninstall removes only plugins installed from a source.

## Links and Linear

A task can point at something outside layer8, such as an issue in your tracker. The link shows as a pill in the top bar; an empty `url` clears it.

```sh
layer8 do task:fix-invoice-rounding set-link url=https://linear.app/acme/issue/ENG-482 label=ENG-482
```

## Shortcuts

Shortcuts are buttons on a task or session that open a URL or a dock panel. They show in the top bar, on hover in the sidebar, and on the task card. Rules in **Settings → Task shortcuts** add them wherever a node's fields match: `when: link.url~linear.app` shows a rule only for Linear links, and `url: {link.url}` fills in a field. The defaults show the task's link and its PR. A task or session can also pin its own:

```sh
layer8 do task:fix-invoice-rounding add-shortcut label=Spec url=https://notion.so/acme/spec
layer8 do task:fix-invoice-rounding remove-shortcut label=Spec
```

Tracker integrations ship as plugins, not in the core. Add the `crashPopeye/layer8-plugins` source and install them from **Settings → Plugins**:

```sh
layer8 do ui:marketplace add-source source=crashPopeye/layer8-plugins
```
