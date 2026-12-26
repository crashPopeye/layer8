---
title: The window
description: The areas, tabs, panels, layouts, themes, status bar, command palette, settings and keys of the layer8 window, and how to change each one.
---

The window has a sidebar on the left, a workspace of tabs in the centre, a column of panels on the right, a title bar above and a status bar below. You can move, split, hide, recolour or rebind almost all of it, and most changes also have a `layer8 do ui:…` command, so a script or an agent can make them.

![The layer8 window: projects and tasks on the left, a session in the centre, artifacts and changes on the right](../../../../assets/shots/window.png)

| Area | Holds |
|---|---|
| **Title bar** | the sidebar toggle, the centre's tabs, shortcuts of the focused task and session, an available update, ⌘K, Settings, and the toggle of the right panels |
| **Sidebar** | the menu, the tree of projects, tasks and sessions, and the focused task's card |
| **Centre** | task tabs and any panel you put there |
| **Right column** | panels that follow the focused task: Artifacts, Changes, PR and Files at first |
| **Status bar** | shortcut hints, usage, sessions and the daemon at first |

Everything follows the **focused** task: select another task and the right column, the status bar and ⌘K change with it.

Closing the window hides it. The daemon and your sessions keep running, and the Dock icon brings the window back.

## Sidebar

The menu on top has **Projects**, **Search** (opens ⌘K), **Workflows** and **New task**, then the panels you pinned. Below it, each project lists its tasks, with sessions and sub-tasks nested under them. Archived tasks and closed sessions are hidden.

| You see | It means |
|---|---|
| a pulsing dot | an agent is working in the task or one of its sub-tasks |
| a glowing dot and a bolder title | a session finished and you have not looked at it yet |
| `approve` | a session is waiting for your approval |
| a speech bubble with `▶1 · 3` | three sessions, one of them live |
| `↳2` | two sub-tasks, hidden because the task is collapsed |
| a pull request icon | the task's pull request |

- Click a row to open it. Right-click it for its actions; **rename** edits the title in place.
- Hover a project and click **+** for a new task in it.
- The buttons beside **Tasks** open the archived tasks and start a quick task outside any project.
- The card at the bottom shows the focused task's branch, status, pull request, shortcuts and workflow steps. Double-click the title to rename it.
- Drag the sidebar's right edge to resize it.

To pin a panel to the menu, right-click its tab and choose **Pin to sidebar**. Click the entry to open the panel. Right-click the entry or the tab and choose **Unpin from sidebar** to remove it. Pins keep the order you made them in, and layout presets do not change them. The pin of a plugin's panel is hidden while the plugin is not loaded. Projects and Workflows are always in the menu, so they cannot be pinned.

```sh
layer8 do ui:settings pin-panel panel=pr on:=true
```

Plugins can add badges to the rows. See [Tasks](tasks.md) for what each action does.

## Tabs

Each task has one tab. It shows one thing at a time: a session, a new session, an artifact or the task's changes. Click another session in the sidebar, an artifact or a changed file, and the task's tab switches to it. The tab's title reads `Fix invoice rounding · Round totals`.

Terminals open in a pane under the chat, with a chip for each one. ⌘J shows and hides it. The shell runs in the daemon, so hiding the pane or closing the window does not stop it. A terminal closes when its shell exits.

![A terminal in the task's worktree, in the pane under the chat](../../../../assets/shots/terminal.png)

The centre's tabs sit in the title bar in one strip, even when the centre is split. The focused tab is highlighted, and tabs shown in another pane are underlined faintly. Groups in the right column have their own tab bars.

| To | Do |
|---|---|
| go to a tab | click it, or ⌘1 to ⌘9 |
| close it | its ✕, middle-click, or ⌘W |
| bring back the last closed one | ⌘⇧T, up to 20 tabs back |
| open something new | **+** at the end of the strip or of a right-column tab bar: a session, a terminal, an artifact or any panel |
| reorder | drag it along the strip |
| stack it in another pane | drop it on the pane, or on its tab bar |
| split a pane | drop the tab on the pane's lower third, or right-click and choose **Split right** or **Split down** |
| change column | drag it across, or right-click and choose **Move to the right** or **Move to the center** |
| give it its own window | right-click and choose **Pop out** |
| keep a panel in the sidebar's menu | right-click and choose **Pin to sidebar** |
| tidy up | right-click: **Close others**, **Close to the right** |

A tab from the right column can also be dropped on the left or right edge of a pane to split it sideways. Escape cancels a drag from the strip. **Split** is greyed out when the tab is alone in its pane.

![The window split into several groups](../../../../assets/shots/layouts.png)

The right column is hidden when its last tab closes. Its button in the title bar brings it back with Artifacts, Changes, PR and Files.

Some panels may sit only in certain areas. **Welcome** stays in the centre and cannot be popped out, and a plugin can set the same kind of limit on its panels. The menus skip the areas a panel may not use, and a drop there is refused.

From the CLI:

```sh
layer8 do ui:layout focus addr=task:fix-invoice-rounding
layer8 do ui:layout open-panel panel=pr position=center
```

Splitting, stacking and popping out have no command of their own. Arrange the window once, save it as a [layout](#layouts), and switch to it from anywhere.

## Move with the keyboard

Outside a text field, vim-style keys move around the window. They act on the pane that has the focus, else on the active tab. A pane is the sidebar's tree, or the shown tab of a pane in the centre or the right column.

| Key | In a list (sidebar, Artifacts, Changes, Files, PR) | Elsewhere (a conversation, an artifact, a diff) |
|---|---|---|
| `j` / `k` | moves down or up one row | scrolls down or up |
| `gg` / `G` | goes to the first or the last row | goes to the top or the bottom |
| ⌃d / ⌃u | scrolls half a page down or up | the same |
| `h` / `l` | goes to the pane on the left or the right | the same |
| `H` / `L` | shows the previous or the next tab of the pane | the same |
| ⏎ | opens the row | moves to the message box |

The panes go in screen order: from left to right, and from top to bottom in a split column. `h` and `l` stop at the first and the last pane. After the last tab, `L` goes to the first one, and `H` goes the other way round. In the sidebar, `H` and `L` do nothing. ⏎ on a row that is already open moves to the message box, as before. In the conversation, `gg` goes to the first message shown: click **Show … earlier** for older ones. In a list, ⌃d and ⌃u leave the focus on its row. If you bind ⌃D or ⌃U to a command in [Keys](#keys), your shortcut wins.

The keys do nothing while a field, a dialog or a menu has the focus, in the terminal, or in an HTML artifact. Click outside to use them again.

⌃[ does the same as Esc everywhere, also in ⌘K, dialogs, menus and fields. A terminal gets it as it is, and so does an HTML artifact. If you bind ⌃[ to a command, your shortcut wins.

Turn these keys off in **Settings › Keyboard shortcuts › Vim-style keys**, or with `layer8 do ui:settings set-vim-keys on:=false`.

## Press with labels

Labels press anything in the window without the mouse. They are off by default: turn them on in **Settings › Keyboard shortcuts › Labels**, or with `layer8 do ui:settings set-label-mode on:=true`.

1. Press ⌘; anywhere, also in the message box or in a terminal. Outside a text field, `f` does the same.
2. A label of one or more letters shows on each button, link, tab, row, menu and field in sight. Buttons that wait for the mouse, such as the ✕ of a tab, show too.
3. Type the label. layer8 does what a click there does. In a text field, it moves the focus there.

| Key | While labels show |
|---|---|
| a letter | keeps the labels that start with it, and presses the one it completes |
| Backspace | takes the last letter back |
| `y` | changes to the labels that [copy from the chat](sessions.md#copy-with-labels) |
| Esc, ⌃[ or ⌘; | closes the labels |

No other key does anything while labels show, so a letter cannot answer an approval or go into a field. A click, or a change to another window, also closes them. With a dialog or a menu open, only its own items get labels.

⌘; is the command `labels` in [Keys](#keys), and you can bind another key to it. It does nothing while an HTML artifact has the focus: click outside first. The text in a terminal and the lines of a diff get no labels.

## Built-in panels

Open a panel from **+**, from ⌘K, or with `layer8 do ui:layout open-panel panel=<id>`.

| Panel | Id | Opens | Shows |
|---|---|---|---|
| **Artifacts** | `artifacts` | right | the task tree's shared files; click one to open it in the task's tab. In a session, the files it wrote come first under **This session**, then **Rest of the task** |
| **Changes** | `changes` | right | the changed files against the base branch, and **Open diff** |
| **PR** | `pr` | right | the pull requests of the task and of its sub-tasks: state, checks, failing logs, review threads |
| **Files** | `files` | right | the worktree, with a file viewer |
| **Theme** | `theme` | right | the [theme editor](#themes) |
| **Plugins** | `plugins` | right | each plugin's status, what it registered, and its error |
| **Workflows** | `workflows` | centre | the list of workflows and their editor |
| **Projects** | `projects` | centre | add, rename and remove projects |
| **Archived** | `archived` | centre | archived tasks, to open read-only or unarchive |
| **Welcome** | `welcome` | centre only | first steps and the main ideas, each with a button to try it |

[Review](review.md) covers the diff and the pull request, [Workflows](workflows.md) the workflow editor.

## Layouts

The window saves its layout as you change it and restores it at the next start. ⌘K, under **Layout**, switches to a preset:

| Preset | Task's tab | Sidebar | Right column |
|---|---|---|---|
| **Default** | chat | shown | shown |
| **Focus** | chat | shown | hidden |
| **Review** | changes | shown | shown |
| **Wide diff** | changes | hidden | hidden |

A built-in preset closes the other tabs. To keep your own arrangement, choose **Save layout as preset…** in ⌘K and name it. **Delete a layout preset…** removes one.

```sh
layer8 do ui:layout save-preset name=Triage
layer8 do ui:layout preset name=Triage
layer8 do ui:layout delete-preset name=Triage
```

## Themes

**Settings › Appearance** and the **Theme** panel are the same editor. Pick a theme, a mode and an accent, or edit the colours and fonts and see the window change as you type.

![The theme editor with a custom theme applied to the window](../../../../assets/shots/theme.png)

| Setting | Values | Command |
|---|---|---|
| theme | `layer8` (default), `ocean`, `forest`, `ember`, `graphite`, or yours | `layer8 do ui:theme set theme=ocean` |
| mode | `dark` (default), `light`, `system` | `layer8 do ui:theme set mode=system` |
| accent | a hex colour; **clear** goes back to the theme's | `layer8 do ui:theme set-accent color=#a78bfa` |

Edits are a preview until you type a name and **Save**. **Copy JSON** and **Import JSON** move a theme between machines. A theme is a file in `~/.layer8/themes/`, holding only the tokens it changes:

```json
{
  "shared": {"radius": "0.5rem", "mono": "\"JetBrains Mono\", monospace"},
  "dark": {"background": "#0a0f16", "foreground": "#e6edf5", "primary": "#38bdf8"},
  "light": {"background": "#f8fbff", "primary": "#0284c7"}
}
```

`shared` applies in both modes, `dark` and `light` in one each.

| Tokens | For |
|---|---|
| `background`, `foreground` | the window and its text |
| `card`, `popover`, with `-foreground` | the sidebar and cards, menus and popovers |
| `primary`, `secondary`, `accent`, with `-foreground` | buttons, highlights, hovered items |
| `muted`, `muted-foreground` | quiet areas and secondary text |
| `border`, `input`, `ring` | lines, fields, focus |
| `ok`, `wait`, `bad`, `destructive` | status colours |
| `radius`, `sans`, `mono` | corner size and fonts |

The editor shows the most used tokens; the file accepts all of them. Save one from the CLI, or ask an agent to write one for you:

```sh
layer8 do ui:theme save name=acme-dusk 'tokens:={"dark":{"primary":"#38bdf8","background":"#0a0f16"}}'
```

## Status bar

**Settings › Status bar** chooses the segments on each side and their order. The arrows reorder a segment or send it to the other side, and the eye shows or hides it.

![Settings, Status bar: the segments on the left, on the right, and the hidden ones](../../../../assets/shots/status-bar.png)

| Segment | Id | Default | Shows |
|---|---|---|---|
| **Shortcut hints** | `hints` | left | the main keys |
| **Usage** | `usage` | right | context and rate limits (below) |
| **Sessions** | `sessions` | right | how many are running, waiting and queued |
| **Connection** | `connection` | right | the daemon the window talks to |
| **Task** | `task` | hidden | the focused task's title |
| **Branch** | `branch` | hidden | its branch |
| **Git status** | `git` | hidden | `↑2 ↓1 ●3`: commits ahead, commits behind, uncommitted files |
| **Pull request** | `pr` | hidden | number, state, checks and open threads; click to open it on GitHub |
| **Workflow** | `workflow` | hidden | workflow, step and status |
| **Clock** | `clock` | hidden | the time |
| **Version** | `version` | hidden | the app's version |

Plugins can add segments. They start hidden, and their id is `<plugin id>:<segment id>`.

```sh
layer8 do ui:settings set-status-bar 'left:=["branch","git","pr"]' 'right:=["usage","clock"]'
layer8 do ui:settings set-status-bar    # back to the default
```

### Usage

The **Usage** segment shows how full the focused session's context is (`ctx`) and a small meter for each rate-limit window your agents report. A meter changes colour at 70% and again at 90%. Click it for:

- the context, in tokens, of the focused session
- each rate limit, with when it resets
- today's tokens, by task and by session; click a session to open it

Limits appear once a session has reported them.

## Command palette

⌘K lists everything you can do from where you are. Type to filter; actions rank above things to go to.

![The command palette, with the actions of the focused task grouped first](../../../../assets/shots/palette.png)

| Group | Rows |
|---|---|
| `Session · …`, `Task · …`, `Project · …` | the actions of the focused node, then of its parents; a session's **open-terminal** is only in its **…** menu |
| **layer8** | app actions, and **Check for updates** |
| **Workflows** | **Run quick-fix** and the others, on the focused task |
| **Window** | the window commands, with their keys |
| **Commands** | commands added by plugins, unless they name their own group |
| **New task** | **New task in …** for each project; it opens a draft |
| **Panels** | every panel; ⌘↵ opens it in the other column |
| **Layout**, **Theme** | presets, themes, light and dark |
| **Go to** | projects, tasks, sessions and artifacts |

Only actions valid now are listed. One that needs input asks for it in the palette: a list to choose from, or a short form. Backspace goes back from a list.

## Settings

⌘, or the gear opens Settings.

![The Settings window](../../../../assets/shots/settings.png)

### Appearance

The [theme editor](#themes).

### Defaults

The harness, model, effort and permission mode new sessions start with. A session can still change them in its composer.

```sh
layer8 do ui:settings set-defaults harness=claude effort=high permissionMode=plan
layer8 do ui:settings set-defaults effort=    # back to the harness default
```

When a workflow has the same name as the project, new tasks there start with it selected. `layer8 do ui:settings set-defaults autopilot=true` puts it on autopilot; Settings has no control for this.

### Keyboard shortcuts

Every command in [Keys](#keys). Click a key and press the new one, which must include ⌘, ⌃ or ⌥. Two commands on the same key are flagged, and **reset** restores the built-in key. **Vim-style keys** turns the [vim-style keys](#move-with-the-keyboard) on or off, and **Vim mode in the message box** turns on [vim editing](sessions.md#vim-mode) in the composer. **Labels** turns on the labels that [press things](#press-with-labels) and [copy from the chat](sessions.md#copy-with-labels).

### Task shortcuts

Shortcuts are buttons that open a URL or a panel. They show in the title bar, on hover in the sidebar and on the task card. A rule adds one to every task or session whose fields match:

| Part | Example | Meaning |
|---|---|---|
| **Label** | `{link.label}` | the text; `{field.path}` fills in a field |
| **on** | `task` | `task` or `session` |
| **when** | `link` | show it when the field is set |
| | `link.url~linear.app` | show it when the field contains the text |
| **url** | `{link.url}` | what it opens |
| **panel** | `pr` | a panel id, instead of a URL |

The one default rule shows a task's link. This adds a button for the pull request panel:

```sh
layer8 do ui:settings set-shortcuts 'shortcuts:=[
  {"label":"{link.label}","on":"task","when":"link","url":"{link.url}"},
  {"label":"PR #{pr.number}","on":"task","when":"pr","panel":"pr"}]'
```

`set-shortcuts` replaces the whole list. To set a task's link or pin a button to one task only:

```sh
layer8 do task:eng-482 set-link url=https://linear.app/acme/issue/ENG-482 label=ENG-482
layer8 do task:eng-482 add-shortcut label=Spec url=https://notion.so/acme/spec
```

### Task statuses

The ordered list of statuses you give tasks: **Todo**, **In progress**, **In review** and **Done** at first. New tasks start with the first. A task keeps a status you rename or remove until you change it.

```sh
layer8 do ui:settings set-stages 'stages:=["Backlog","Building","In review","Shipped"]'
```

### Sound

Plays when a session finishes its turn or asks for approval. Choose **chime** (default), **ding**, **pop** or **bell**, or turn it off.

```sh
layer8 do ui:settings set-sound on:=false
```

### Status bar

See [Status bar](#status-bar).

### Plugins and Connections

**Plugins** adds sources and installs, updates and removes plugins. **Connections** lists the services layer8 is signed in to, the account, and the plugins using each one.

## Keys

Rebind these in **Settings › Keyboard shortcuts**, or with the command id. An empty key restores the default.

```sh
layer8 do ui:settings bind command=toggle-terminal key=⌘⇧J
layer8 do ui:settings bind command=toggle-terminal key=
```

| Key | Command | Id |
|---|---|---|
| ⌘K | Command palette | `palette` |
| ⌘N | New task | `new-task` |
| ⌘⇧N | New sub-task | `new-subtask` |
| ⌘⌥N | Quick task | `quick-session` |
| ⌘T | New session | `new-session` |
| ⌘, | Settings | `settings` |
| ⌃` | New terminal | `new-terminal` |
| ⌘J | Toggle terminal | `toggle-terminal` |
| ⌘W | Close tab | `close-tab` |
| ⌘⇧T | Reopen closed tab | `reopen-tab` |
| ⌘1 to ⌘9 | Go to tab 1 to 9 | `tab-1` to `tab-9` |
| ⌘; | Show labels, when they are on: see [Press with labels](#press-with-labels) | `labels` |

Write modifiers in the order ⌘ ⌃ ⌥ ⇧. These keys are fixed:

| Key | Does |
|---|---|
| A, D | allow or deny the oldest pending tool call of the open session |
| ↵ | moves to the message box of the active task's tab |
| `h` `j` `k` `l` `H` `L` `gg` `G` ⌃d ⌃u ↵ | outside a text field, move between panes, tabs and rows, and scroll: see [Move with the keyboard](#move-with-the-keyboard) |
| `f` | outside a text field, shows the labels, when they are on: see [Press with labels](#press-with-labels) |
| `y` | outside a text field, shows the labels that copy from the chat, when labels are on: see [Copy with labels](sessions.md#copy-with-labels) |
| Esc or ⌃[ | leaves the message box; twice interrupts the turn. For ⌃[, see [Move with the keyboard](#move-with-the-keyboard) |
| C | comments on the selected text of an artifact, or on the code selected in the diff |

## Updates

layer8 checks for a new version at start and every hour. When there is one, **Update to x.y.z** appears in the title bar. Click it to read the changelog, then **Install and restart**. Sessions keep running: the daemon moves to the new version once none is busy. **Check for updates** in ⌘K checks now.

## Plugins

A plugin is a JavaScript file that adds panels, ⌘K commands, status bar segments and sidebar badges. It loads into the window and reloads when you save it.

- [Plugins](plugins.md): install one from a source, sign in to its service, update and remove it.
- [Build a panel](build-a-panel.md): write your own, or describe it and let an agent build it.
- [Plugin SDK](../reference/plugin-sdk.md): everything a plugin can call.
