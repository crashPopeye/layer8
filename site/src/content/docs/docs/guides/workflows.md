---
title: Workflows & skills
description: The built-in workflows and skills, autopilot, the workflow editor, fan-out, and the YAML format.
---

A **skill** is a set of instructions for one kind of job: research the code, write a plan, open the pull request. A **workflow** chains skills on a task. Each step starts a fresh session with one skill, and the next step reads the artifacts the previous ones wrote. layer8 comes with 4 workflows and 19 skills, and you can write your own.

![A task card with workflow steps, one of them fanned out over two sub-tasks](../../../../assets/shots/workflow.png)

## Built-in workflows

| Workflow | Steps | Use it to |
|---|---|---|
| `quick-fix` | implement → describe-pr | make a small change and open its pull request |
| `feature` | research → plan → implement\* → describe-pr\* | split a bigger change into stacked pull requests |
| `product-feature` | research → prd → tdd → plan → implement\* → describe-pr\* | do the same, with the product and technical design written first |
| `pr-care` | fix-ci → address-comments | get an open pull request green, then answer its reviews |

\* runs once per sub-task: see [fan-out](#fan-out).

## Run a workflow

Pick it from **Workflow:** in a new task's draft, or from **Run a workflow…** on the task card. It starts with your next message, which goes to the first step. Later steps work from the artifacts.

You can also choose **Run quick-fix** and the like in ⌘K, which starts at once without a message. Or from a terminal:

```sh
layer8 do task:fix-invoice-rounding run-workflow workflow=quick-fix prompt="Round half-even"
```

A task keeps one run at a time. Starting another workflow after the first has ended replaces it on the card; its sessions stay.

### Autopilot

| Autopilot | When a step finishes |
|---|---|
| off (default) | layer8 waits. Read what the step wrote, comment on it, then click **Next ▸** |
| on | the next step starts right away |

Switch it at any time on the task card. Autopilot doesn't answer approvals: a session that needs one still waits for you. For unattended runs, choose a more permissive mode in **Settings → Defaults**.

### When a step doesn't finish

A step is finished when its session says so, by calling `advance`. If a session stops without doing it, ask it to continue, or mark the step finished yourself:

```sh
layer8 do task:fix-invoice-rounding advance
```

The square on the task card stops the workflow; its sessions keep running.

## Fan-out

A fanned-out step runs on every active sub-task instead of on the task, in stack order. A sub-task stacked on another starts when that one is done; independent ones run in parallel. Without sub-tasks, the step runs on the task itself.

In `feature`, the `plan` step creates one sub-task per pull request:

```mermaid
flowchart LR
  R[research] --> P[plan]
  P -->|creates pr1, pr2 on pr1, docs| I1[implement pr1]
  P --> I3[implement docs]
  I1 --> I2[implement pr2]
  I2 --> D[describe-pr on each]
  I3 --> D
```

The next step starts once every sub-task has finished. The card shows the progress as `1/3`. Pull requests of sub-tasks target the task's branch, so a stack needs [one last pull request](review.md#stacked-pull-requests) into `main`.

## Skills

Type `/` in the composer to run any skill on its own, for example `/layer8:review`. Codex knows them as `layer8-<skill>`, and layer8 translates `/layer8:<skill>` for it.

| Skill | What it does | Writes |
|---|---|---|
| **Understand** | | |
| `research-questions` | turns a task into the factual questions to answer about the code | `NN-research-questions-<slug>.md` |
| `research` | documents how the relevant code works today, with file and line references | `NN-research-<slug>.md` |
| `grind-research` | goes over the research again by itself: fills gaps and checks every claim | the same file |
| `show-me` | explains the current topic with diagrams, sketches or a small HTML page | sometimes an HTML file |
| **Design** | | |
| `prd` | writes the product requirements: the problem, who has it, what success is | `NN-prd-<slug>.md` |
| `design-discussion` | works through the design decisions with you, with options for each open question | `NN-design-discussion-<slug>.md` |
| `grind-design-discussion` | reviews that discussion by itself: hidden assumptions, missing options | the same file |
| `tdd` | writes the technical design: architecture, contracts, data model | `NN-tdd-<slug>.md` |
| `html-mockups` | builds a rough mockup of a screen in your product's style | `NN-mockup-<slug>.html` |
| `plan` | splits the work into reviewable pull requests and creates a sub-task for each | `NN-plan-<slug>.md` |
| **Build and ship** | | |
| `implement` | implements the plan, runs the project's checks and commits | code |
| `review` | reviews the changes against the base branch and the plan | `NN-review-<slug>.md` |
| `review-comments` | addresses the comments you left in layer8 and resolves each one | code or artifacts |
| `describe-pr` | writes the description and opens the pull request | `pr-description.md`, or `pr-description-<sub-task name>.md` for a sub-task |
| `fix-ci` | makes the pull request's checks pass | code |
| `address-comments` | works through the reviewers' unresolved comments on GitHub and replies | code |
| **layer8 itself** | | |
| `setup` | asks a few questions and tailors layer8 to you; started by **Tailor layer8** | a workflow and settings |
| `make-panel` | [builds a panel](build-a-panel.md) from a description | a plugin |
| `layer8` | teaches an agent to [read and drive layer8](agents.md) | |

`tdd` stands for technical design document, not test-driven development. `NN` is the next free number in the folder.

## The workflow editor

Open **Workflows** in the sidebar, or **Edit workflows…** in any workflow menu. Pick a workflow, or click **New workflow**.

![The workflow editor with the list of workflows, the steps of one, and its YAML](../../../../assets/shots/workflow-editor.png)

For each step, give a name and choose **skill** or **action**. A skill step can set its harness, model and effort; **Run on each sub-task** fans it out. The YAML below follows your edits. **Save** writes it to `~/.layer8/workflows/<name>.yaml`.

Saving a built-in keeps a copy of yours in its place. **Delete** removes your copy, and the built-in comes back.

A workflow with the same name as a project (lowercase, with dashes) is picked for you in that project's new tasks.

## The YAML format

You can also write the file yourself. The file name is the workflow's name, and layer8 picks up changes within a few seconds.

```yaml
# ~/.layer8/workflows/reviewed-fix.yaml
description: Implement a small change, review it with Codex, then open the PR
steps:
  - name: implement
    skill: layer8:implement
  - name: review
    skill: layer8:review
    harness: codex
  - name: describe-pr
    skill: layer8:describe-pr
    model: haiku
```

| Field | Required | Value |
|---|---|---|
| `description` | no | shown in the workflow menu |
| `steps[].name` | yes | lowercase letters, digits and dashes; unique in the workflow |
| `steps[].skill` | this or `action` | a skill or slash command, such as `layer8:plan` or your own |
| `steps[].action` | this or `skill` | a task [action](../reference/actions.md), run without a session, such as `done` |
| `steps[].args` | no | the action's arguments |
| `steps[].harness` | no | `claude` or `codex`; your default harness when absent |
| `steps[].model`, `steps[].effort` | no | passed to the harness; your defaults when absent and the harness is your default one |
| `steps[].fanout` | no | `subtasks` |

An unknown field is an error. A file that doesn't parse is marked **invalid** in the editor, and `layer8 get workflow:<name>` prints why.

### Action steps

An action step is finished as soon as its action succeeds. If the action fails, the step shows `✕` and the workflow goes no further. This closes the task at the end:

```yaml
steps:
  - name: implement
    skill: layer8:implement
  - name: describe-pr
    skill: layer8:describe-pr
  - name: close
    action: done
```

The actions that drive workflows (`run-workflow`, `advance`, `next-step`, `set-autopilot`, `stop-workflow`) can't be steps. Neither can `remove`, which deletes the task the step runs on.

### Use your own skill

End your skill with the call that finishes the step, or the workflow waits. Tell the agent to send this with the layer8 `do` tool:

```json
{"ops":[{"target":"here","action":"advance"}]}
```
