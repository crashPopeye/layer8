---
title: Sessions
description: Starting agents, the composer, approvals and questions, usage, forks, terminals, and how Claude Code and Codex differ.
---

A session is one conversation with Claude Code or Codex, running in a task's worktree. Start one by sending a message, answer it when it asks, and leave it: the daemon runs it, so closing the window or quitting the app doesn't stop it.

## Start a session

| From | How |
|---|---|
| a new task | send the first message of the [draft](tasks.md#create-a-task) |
| an existing task | press ⌘T, or click **+** on the task card |
| a workflow | each step starts its own |
| the terminal | `layer8 do task:fix-invoice-rounding start-session prompt="Add a test for credit notes"` |

A task can have several sessions at once. They share its worktree, so they see each other's edits. To keep a new session apart, open the branch menu in the composer and choose **New sub-task worktree**.

### Model, effort and permissions

The first control under the message box sums up the settings, for example `Opus · high · plan`. Click it to change them.

| Setting | Choices |
|---|---|
| **Harness** | `claude` or `codex`; fixed once the session exists |
| **Model** and **Version** | what the harness offers |
| **Effort** | what the model accepts |
| **Permissions** | default, accept edits, auto, plan, bypass |

On a running session, a change applies from the next turn. The permission modes are Claude Code's own; for Codex, layer8 [translates them](#claude-code-and-codex).

:::note
When the message starts a workflow, these settings are not used. Each step takes its model from the workflow, or from your defaults.
:::

### Defaults

**Settings → Defaults** sets what new sessions start with, workflow steps included.

## The composer

| Type | To |
|---|---|
| `/` at the start | run a skill or a slash command: layer8's, your own and your plugins' |
| `@` | refer to an artifact, a file of the worktree, or another task or session |
| ⏎ | send |
| ⇧⏎ | start a new line |
| ⌘⏎ | send now, into the turn that is running |
| Esc | leave the message box (in [vim mode](#vim-mode), go to normal mode first) |
| Esc Esc | interrupt the agent |

⌃[ does the same as Esc while **Vim-style keys** or [vim mode](#vim-mode) is on.

⏎ anywhere outside a field or a button puts the cursor back in the message box. Paste or pick images, or drop files on the window to attach their paths. A screenshot dropped from its macOS thumbnail is attached as an image. While an image is read, a placeholder shows in its place and you can't send.

Outside the message box, `j` and `k` scroll the conversation, ⌃d and ⌃u scroll it by half a page, and `gg` and `G` go to its top and its bottom. See [Move with the keyboard](panels.md#move-with-the-keyboard).

In a new task's draft, `@` can't complete files yet: the task has no worktree until you send.

The menu on the right of the composer picks who receives the message: one of the task's sessions, or a **New session**.

### Vim mode

The message box can edit like vim. Turn it on in **Settings › Keyboard shortcuts › Vim mode in the message box**, or with `layer8 do ui:settings set-vim-editor on:=true`. It is off by default.

The box starts in insert mode each time it takes the focus, so you type as usual. Esc goes to normal mode: the character under the cursor shows as a block, and the composer shows **NORMAL**.

| Mode | Keys |
|---|---|
| normal: moves | `h` `l` `j` `k` (and the arrow keys), `w` `b` `e` `ge`, `W` `B` `E` `gE`, `0` `^` `$`, `gg` `G`, `{` `}` (paragraph), `%` (matching bracket), `f` `F` `t` `T` and a character (find in the line), `;` `,` (repeat the find, or reverse it) |
| normal: to insert | `i` `a` `I` `A` `o` `O` |
| normal: edits | `x` `X`, `D`, `C`, `s` `S`, `Y`, `r` and a character (replace), `~` (change case), `J` (join lines), `p` `P`, `u` (undo), ⌃r (redo), `.` (repeat the last change) |
| normal: operators | `d`, `c`, `y`, `>` (indent), `<` (unindent), followed by a move (`dw`, `c$`, `yb`, `dj`, `dt,`, `>}`…), or doubled for the whole line (`dd` `cc` `yy` `>>` `<<`) |
| text objects | after an operator or in visual mode, `i` (inside) or `a` (around), then `w` `W` (word), `"` `'` `` ` `` (quotes), `(` `[` `{` `<` (brackets, by either side; also `b` for `(` and `B` for `{`) or `p` (paragraph): `daw`, `ci"`, `di(`, `yip`, `vaW` |
| normal: counts | a number before a move, an edit or an operator, or between an operator and its move: `3w`, `2dd`, `d3w`, `3x`, `2p`, `2daw`, `2fa`, `3J`. A number before `.` replaces the number of the change |
| normal: visual | `v` (characters), `V` (lines) |
| visual, visual line | the moves above extend the selection; `d` or `x` deletes, `c` or `s` changes, `y` copies, `p` `P` replace the selection; `r` and a character, `~`, `u` (lower case), `U` (upper case), `J`, `>` `<` edit it; `o` goes to its other end; `v`, `V` switch or leave; Esc leaves |
| insert | every key types, as before; Esc goes to normal mode |

- ⌃[ is the same as Esc in vim mode, even with **Vim-style keys** off.
- Esc in normal mode leaves the box. So from insert mode, Esc Esc Esc interrupts the agent.
- ⏎ sends in insert and normal mode. ⌘⏎ sends now in every mode.
- Keys with ⌘, ⌃ or ⌥ keep their meaning in every mode, except ⌃[ and ⌃r. So ⌘K, ⌘C and ⌘V work as before. In normal mode, ⌘V pastes before the cursor.
- `W`, `B`, `E` and `gE` stop only at blanks, so one `W` crosses `src/app.ts`. `w`, `b`, `e` and `ge` also stop at punctuation.
- `y`, `d`, `c` and `x` keep the text in the box's own register for `p` and `P`. They do not touch the clipboard. In visual mode, `p` keeps the text it replaces, and `P` leaves the register as it was.
- `>` and `<` add or remove two spaces on each line.
- `.` repeats the last edit from the cursor, with the text you typed up to Esc. After a change in a visual mode, it takes the same number of characters or lines. It does nothing if you also typed in another place before Esc.
- `j`, `k`, `0`, `$` and `dd` work on the lines of the text, not on lines that only wrap on screen.
- The `/` and `@` lists only open in insert mode.

### Queue, or send now

A message sent while the agent works is marked **queued**. The agent takes it after the current turn. Click **Send now** on it, or send with ⌘⏎, to deliver it at once.

## Approvals

When a tool call needs permission, the session pauses and shows the command or the edit.

![A session waiting for approval of a command](../../../../assets/shots/approval.png)

| Button | Key | Does |
|---|---|---|
| **Allow** | `A` | runs this call |
| **Always** | `⇧A` | runs it, and stops asking for calls like it |
| **Deny** | `D` | refuses it; the agent carries on without |

How far **Always** reaches depends on the agent. Claude Code suggests the rule, which can outlast the session; without a suggestion, it covers that tool for the session. Codex remembers it for the session.

Only you can answer, and only in the window: the `layer8` command and agents can't approve a call. See [Concepts](../concepts/index.md#approvals).

## Questions

Claude Code can ask you to choose between options. The session shows a form: pick an option for each question, or type your own under **Other…**, then click **Answer**. **Skip** declines to answer.

| Key | Does |
|---|---|
| `1` to `9` | picks an option of the current question |
| `↑` `↓` | moves between the options and **Other…** |
| `⏎` | takes the highlighted option, then goes to the next question or sends the answers. In a multiple choice with options picked, it keeps those |
| `Esc` | leaves **Other…** |

The form starts on the recommended option. It takes the keyboard from an empty message box; with text in the box, click outside it or press `Esc` first.

![An agent's question with options to choose from](../../../../assets/shots/question.png)

## Reading a session

- **Folded work.** Thinking, tool calls and short interim notes fold into one line: **Working…**, then **Worked for 3 minutes**. Your messages, the agent's replies, its longer answers and anything that waits for you stay visible. Click the line to open it.
- **Background work.** When Claude Code ends its turn while a command or subagent still runs, the session stays `running` and a line names what it waits for. **Stop** then stops that work.
- **Edits** by Claude Code show as small diffs with their line counts.
- **Subagents** nest under the tool call that started them.
- **Code blocks** have a **Copy code** button when you hover them. Mermaid diagrams are drawn.
- **Messages from other sessions** say `from session:…`; click that to open the sender.

The header shows the harness, the model, the status and the cost. For Claude Code, **MCP · plugins** lists what the session loaded and which servers failed to connect.

### Copy with labels

Labels copy from the conversation without the mouse. They are off by default, and one setting turns them on together with the [labels that press things](panels.md#press-with-labels): **Settings › Keyboard shortcuts › Labels**.

1. Press `y` outside a text field. In the message box or in a terminal, press ⌘; and then `y`.
2. A label shows on each thing in sight that you can copy.
3. Type the label. **Copied** shows, and the cursor stays where it was.

| Label on | Copies |
|---|---|
| a code block | the code |
| a command that ran, or that waits for approval | the whole command, also when only its first line shows |
| the output of a tool | all of it, also the part scrolled away |
| an answer | the whole answer, as Markdown |

An answer that contains code blocks has its own label, and so has each block. What is in a closed section has no label: open the section first. An answer that is still being written has none either. Esc closes the labels.

## Sound and unread

layer8 plays a sound when a session finishes its turn or needs an approval. Choose chime, ding, pop or bell, or turn it off, in **Settings → Sound**. A session that finishes while you're elsewhere is marked unread in the sidebar until you open it.

## Context and usage

The status bar shows how full the focused session's context is (`ctx 42%`) and how much of your account's rate limits each harness has used. A meter changes colour at 70% and again at 90%. Click it for:

- the context in tokens;
- each limit, such as 5h and weekly, and when it resets;
- today's tokens, by task and by session.

Limits appear once a session has reported them.

## Interrupt, close, fork

The **…** menu in the session header has the actions that apply right now.

| Action | Does |
|---|---|
| **interrupt** | stops the current turn and denies what was waiting for approval. The session stays open |
| **close** | ends the session and hides it from the sidebar. It stays in ⌘K and in the composer's menu; a new message resumes it |
| **fork** | copies the conversation into a new session on the same task |
| **open-terminal** | continues the conversation [in a terminal](#continue-a-session-in-a-terminal) |

A fork copies the conversation, not the files: both sessions work in the same worktree.

## Terminals

Press ⌘J to show or hide a terminal under the session, in the task's worktree. ⌃\` opens another one. Hiding the pane leaves its terminals running, and so does closing the window. Type `exit` or press ⌃D to end the shell. Its terminal closes, and the pane shows the task's next terminal, or hides when there is none.

![A terminal below a session, in the task's worktree](../../../../assets/shots/terminal.png)

To use your own apps, open the branch menu in the composer: **Open in terminal app**, **Open in editor** or **Reveal in Finder**. They open Terminal and Visual Studio Code unless you change `apps` in the [configuration](../reference/configuration.md).

### Continue a session in a terminal

When a session is idle, **open-terminal** in its **…** menu runs `claude --resume` or `codex resume` on it, in a terminal inside layer8. What you say there doesn't appear in the session's transcript in layer8. Leave the terminal before you write from layer8 again, so two processes don't continue the same conversation.

## Claude Code and Codex

| | Claude Code | Codex |
|---|---|---|
| layer8 skills | `/layer8:plan` | `layer8-plan`; `/layer8:plan` works too |
| Question forms | yes | no |
| Send now | cuts into the running turn | steers the turn, or interrupts it when it can't |
| Cost | shown | not shown; tokens are |
| Edits in the transcript | inline diffs | file edits without a diff; use the Changes panel |
| Fork, terminal, approvals, usage | yes | yes |

Codex has no permission modes of that kind, so layer8 sets its approval policy and sandbox:

| Permissions | Approval policy | Sandbox |
|---|---|---|
| default | `untrusted` | `workspace-write` |
| plan | `untrusted` | `read-only` |
| accept edits, auto | `on-request` | `workspace-write` |
| bypass | `never` | `danger-full-access` |

## How many run at once

Up to 6 agent processes are live at a time; `maxSessions` in [`config.json`](../reference/configuration.md) changes that. A session beyond the limit shows **queued**, and starts when a place is free. An idle session gives up its place when another needs it, and after 10 minutes anyway. You don't lose anything: your next message resumes the conversation.

| Event | Your sessions |
|---|---|
| you close the window or quit the app | keep running |
| an update is installed | keep running; the daemon switches when none is busy |
| the daemon or your Mac restarts | the current turn stops and pending approvals expire; the next message resumes the conversation. Terminals are gone |
