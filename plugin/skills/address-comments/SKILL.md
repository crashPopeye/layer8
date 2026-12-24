---
name: address-comments
description: Work through the unresolved review comments on the current task's pull request - change the code where the reviewer is right, answer where they aren't - then push and reply.
argument-hint: "[pull request URL] [reviewer or thread to focus on]"
---

# Address PR comments

## 1. Orient

Read `layer8://here` (MCP server `layer8`): `worktree`, `branch` and `pr` (number, URL, review threads). If `refresh-pr` is listed, call it first so the threads are current:

```json
{"ops":[{"target":"here","action":"refresh-pr"}]}
```

Without thread data in `pr`, list the unresolved threads with `gh api graphql` (`pullRequest.reviewThreads` where `isResolved` is false) or `gh pr view --comments`.

**Which pull request.** Without a URL in the arguments, or when it is `pr.url`, work on `pr` as described here. For another URL, take its entry in `linkedPrs` and use that `pr` wherever this skill says `pr`:

- If its repository is not the one of `origin`, tell the user and stop.
- Work on its `head` branch: in this worktree if it is checked out here, else in the worktree that has it (`git worktree list`), else fetch it and add a temporary one with `git worktree add`, removed at the end.
- Push with `git push origin HEAD:<head>`, not the `push` action, which pushes the task's branch.
- Pass the URL to `gh`: `gh pr view <url> --comments`.

## 2. Triage

Make a table for yourself: `thread | file:line | ask | verdict (change / answer / ask the user)`. Group threads that ask for the same thing. Anything that changes product behaviour or contradicts the plan goes to the user before you touch the code.

## 3. Change

Make the agreed changes in small commits, each mentioning what it addresses. Run the tests. Push with the task's action, or `git push` when it isn't listed (a linked pull request: see step 1):

```json
{"ops":[{"target":"here","action":"push"}]}
```

## 4. Reply

Reply on each thread with `gh`: what changed (with the commit), or why not. Resolve only the threads you fully addressed; leave disagreements open for the reviewer.

## 5. Finish

When the PR is the task's own `pr` and it is merged, set the stage to `Done` (skip it when `set-stage` is not listed on `here` or does not offer that stage):

```json
{"ops":[{"target":"here","action":"set-stage","args":{"stage":"Done"}}]}
```

Give the user the triage table. Then, if `advance` is listed on `here`:

```json
{"ops":[{"target":"here","action":"advance"}]}
```
