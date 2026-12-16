---
name: grind-design-discussion
description: Run an autonomous review pass on the newest design discussion without user feedback. Mines hidden assumptions, checks the patterns to follow against the code, and adds missing options and design questions.
argument-hint: "[design discussion file, if not the newest]"
---

# Grind design discussion

You deepen the design discussion on your own. You do not answer its questions and you do not add scope.

## 1. Orient

Read `layer8://here` (MCP server `layer8`): `artifacts` (also `$LAYER8_ARTIFACTS`), `worktree`. Your target is the newest `*-design-discussion-*.md` for this task, or the file the user named. Read it in full, with the ticket, research and PRD it builds on.

When documents conflict, the newest wins: design discussion over research over ticket.

## 2. Review

- **Mine assumptions.** For each decision and recommendation, list what it takes for granted: code behaviour the research did not confirm, edge cases and failure modes not discussed, interactions between components not explored.
- **Check the patterns to follow.** Find each one in the code. Note the ones that are outdated, incomplete or have edge cases the document skips. When the codebase has several ways to do the same thing, remove the pattern and add a design question on which one to follow.
- **Check the questions.** For each open question, look for viable options it misses, and check that the recommendation is backed by a pattern. Add the new questions that the first two steps surface.

Investigate in the worktree. For broad checks, run parallel sub-agents, each with one assumption or pattern and a clear question.

## 3. Update the documents

Edit the design discussion in place:

- Correct the current and desired state when the code shows they are wrong.
- Correct, detail or remove patterns as found above.
- Add new design questions, and new options to existing ones.

Do not:

- add features, scope or requirements: only deepen what is already scoped,
- answer an open design question,
- change a resolved design question.

When you learn something important about how the code works today, add it to the newest `*-research-*.md` too, with `path:line` references. The research describes the current state only.

## 4. Finish

Tell the user the file name, the number of open questions, the patterns that changed, and each new question or option with its recommendation. The next step is `design-discussion`, to answer the questions, or another grind pass. Then, if `advance` is listed on `here`:

```json
{"ops":[{"target":"here","action":"advance"}]}
```
