---
name: grind-research
description: Run an autonomous deep-dive pass on the task's research without user feedback. Fills thin sections, answers open questions from the code, and checks that every claim and file:line reference is still true.
argument-hint: "[research file, if not all of them]"
---

# Grind research

You deepen the research on your own. Like the research itself, you describe what exists: no recommendations, no critique, no root-cause analysis, no plan.

## 1. Orient

Read `layer8://here` (MCP server `layer8`): `artifacts` (also `$LAYER8_ARTIFACTS`), `worktree`. Your targets are all `*-research-*.md` files in the artifacts folder except the research questions, or the file the user named. Read them in full, and read `*-research-questions-*.md` when it exists: it sets the scope.

Do not read the ticket, PRD, design or plan. The research must stay objective about the code.

## 2. Fill the gaps

- Go through every section. List the components and interactions that are mentioned but not explored, the behaviour described without `path:line` references, and the open questions that the code or the web could answer.
- Investigate each gap in the worktree. For broad sweeps, run parallel sub-agents, each with one gap and a clear question: first find where things live, then analyse the most promising finds. Read the key files yourself afterwards.
- Use web search for library behaviour and external systems that the code cannot explain.

## 3. Check the claims

Re-read the documents. Check every factual claim against the current code: file paths, line numbers, function names, described behaviour and code examples. Note each one that is outdated or wrong.

## 4. Update the documents

Edit each document in place and keep its structure:

- Add new findings to the sections they belong to.
- Deepen thin sections with `path:line` references and detail.
- Correct outdated or wrong claims.
- Move answered items out of "Open questions", and add the new ones you found.

When a document is longer than 1000 lines, split it into 2 or 3 documents along subject boundaries you choose. Name each new file `NN-research-<slug>.md`, where `NN` is one more than the highest two-digit prefix in the folder.

## 5. Finish

Tell the user the file names, a 2 or 3 line summary of what you found, the key `path:line` references, what you corrected, and the questions still open. The next step is `design-discussion` (or `prd`), or another grind pass. Then, if `advance` is listed on `here`:

```json
{"ops":[{"target":"here","action":"advance"}]}
```
