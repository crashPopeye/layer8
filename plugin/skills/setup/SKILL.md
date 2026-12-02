---
name: setup
description: Set layer8 up for the current project - read the repository, write a workflow tuned to it, set session defaults, and offer a CLAUDE.md section on running the checks. Started by the first-run Welcome.
argument-hint: "[anything the user wants the setup to know]"
---

# Set up layer8

You run in a fresh task of the project layer8 was just pointed at. Leave the user with a workflow that fits this repository and sessions that start the way they like. Keep it short: they are trying layer8 for the first time.

## 1. Read the repository

Read `layer8://here` (MCP server `layer8`) for `worktree` and `project`. In the worktree, find:

- the language(s) and package manager;
- the commands that format, lint, typecheck, test and build (`Makefile`, `package.json` scripts, `justfile`, `go.mod`, `pyproject.toml`, …);
- the CI config (`.github/workflows/*.yml`, `.gitlab-ci.yml`, …) and what it runs;
- an existing `CLAUDE.md` or `AGENTS.md`, and whether it says how to run the checks;
- the size and shape of the codebase: one service or many, how big a typical change is.

Read `layer8://app` for the workflows that already exist (`workflow:<name>` children) and their steps.

## 2. Ask at most 3 questions

Only ask what the repository can't tell you, in one message, with your guess as the default. Good questions:

- How big is a typical change: a quick fix, or a feature split into several PRs?
- Which model and permission mode should new sessions start with?
- Should I add a section on running the checks to `CLAUDE.md`?

If the user doesn't answer, go with your defaults.

## 3. Write the workflow

Write `~/.layer8/workflows/<project>.yaml`, named after the project (lowercase, dashes). Use only `layer8:` skills that exist (see the built-in workflows). For example, for a mid-sized repository where most changes fit one PR:

```yaml
description: Research the code, implement the change and open its pull request
steps:
  - name: research
    skill: layer8:research
  - name: implement
    skill: layer8:implement
  - name: describe-pr
    skill: layer8:describe-pr
```

Include `research` when the codebase is large enough that an agent needs a map first; include `plan` with `fanout: subtasks` on `implement` and `describe-pr` when changes usually span several PRs; drop both for a small repository. Read `layer8://workflow:<project>` afterwards: if it lists an error, fix the file.

## 4. Set session defaults

Apply the user's answer, or leave the harness defaults when they had none:

```json
{"ops":[{"target":"ui:settings","action":"set-defaults","args":{"model":"opus","permissionMode":"acceptEdits"}}]}
```

## 5. Offer the CLAUDE.md section

If the user agreed and `CLAUDE.md` doesn't already say how to run the checks, add a short section listing the commands from step 1, in the order to run them. Commit it on the task's branch; don't push.

## 6. Finish

Tell the user, in a few lines, what you set up: the workflow name and its steps, the session defaults, and whether `CLAUDE.md` changed. Point them to **New task** and the workflow picker to start real work. Then mark this task done:

```json
{"ops":[{"target":"here","action":"done"}]}
```
