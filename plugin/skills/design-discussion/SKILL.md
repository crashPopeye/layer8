---
name: design-discussion
description: Work with the user on the design decisions for a task, grounded in the research. Lays out the current and desired state, the proposed architecture, and open design questions with options. Writes NN-design-discussion-<slug>.md, or revises it from the user's feedback when it exists.
argument-hint: "[feedback, or the change to design]"
---

# Design discussion

You lay out the design choices and the user makes them. Recommend, but never decide a question yourself.

## 1. Orient

Read `layer8://here` (MCP server `layer8`): `artifacts` (also `$LAYER8_ARTIFACTS`), `worktree`, `branch`. Read every file in the artifacts folder in full, except `*-research-questions-*.md`: those were inputs to the research only.

- When a `*-design-discussion-*.md` exists, you **revise** the newest one from what the user typed. If they typed no feedback, ask what to change and wait.
- Otherwise you **write** a new one from the research and the user's request.

When documents conflict, the newest wins: design discussion over research over ticket.

## 2. Investigate

- Re-open the code the research points at. Read the key files yourself before you delegate.
- When the research does not answer something, run parallel sub-agents, each with one area and a clear question: where a component lives, how it works, which existing pattern to copy. Skip them when you already have the context.
- When the user corrects a fact, check it in the code before you accept it.

## 3. Write or revise `NN-design-discussion-<slug>.md`

Follow `references/template.md` in this skill's folder. Use the `show-me` skill's views (pseudocode, call trees, file trees, Mermaid, `diff` blocks): the smallest set that makes the current state, the end state and each choice clear, each next to the text it supports. Prefer `diff` when the point is what changes.

- **Product spec**: current state, desired end state and what we are not doing, in terms of what the user sees. No file paths here.
- **Proposed architecture**: before and after views. Show the full target shape when it makes ownership or order clearer.
- **Design questions**: for each major choice, the options with pros and cons and your recommendation, based on the codebase's conventions. When the research shows how the touched code is tested, add a one-line testing approach.
- **Patterns to follow**: existing code the implementation copies, with file paths and short code blocks.

A new document has every question under "Design questions" and an empty "Resolved design questions" section, even when the answer looks obvious.

When revising:

- Move a question to "Resolved design questions" when the user gives a clear answer; they do not need to say "resolve". Record the decision, the reason, and the options not chosen with one line each on why.
- Update the spec, architecture and patterns when the feedback changes them, and add new questions that come up.
- Revise the file in place; do not write a new one.

Use a 4-backtick outer fence when a code block contains Markdown with its own fences.

## 4. Finish

Give the user the file name. When questions are open, list them with your recommendation, and ask the user to review the current and desired state, answer the questions, and remove patterns that are wrong. They can reply here or comment on the artifact in layer8 and run `review-comments`. Stop there: the user resolves the questions, not you.

When every question is resolved, say so: the next step is `plan`. Then, if `advance` is listed on `here`:

```json
{"ops":[{"target":"here","action":"advance"}]}
```
