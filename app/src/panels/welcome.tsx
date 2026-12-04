import { Check, ListChecks, ListTree, MessageSquare, PanelsTopLeft, Sparkles, Workflow, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { newSession, openPanel, openSession } from "@/dock/Dock";
import { addProject } from "@/lib/add-project";
import { newTask } from "@/lib/commands";
import { getFocus, taskOf } from "@/lib/focus";
import { useKeys } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import type { Addr, Client } from "@/lib/types";
import { cn } from "@/lib/utils";
import { setSettingsOpen } from "@/shell/Settings";

const dismissedKey = "layer8:welcome-dismissed";
const docsBase = "https://crashpopeye.github.io/layer8/docs/";

/** Starts skill in a new task of project and opens its session; returns the error message, or null once it runs. */
async function startSkill(client: Client, project: Addr, skill: string, title: string, prompt: string): Promise<string | null> {
  const [task] = await client.doOps([{ target: project, action: "create-task", args: { title } }]);
  const [session] = task.ok ? await client.doOps([{ target: task.addr, action: "start-session", args: { skill, title, prompt } }]) : [task];
  if (!session.ok) return session.message ?? `could not start ${skill}`;
  openSession(session.addr, task.addr);
  return null;
}

/** One idea of layer8, with the keys that reach it and a way to try it now. */
interface Concept {
  id: "tasks" | "sessions" | "skills" | "workflows" | "statuses" | "panels";
  icon: LucideIcon;
  title: string;
  line: string;
  keys: string[];
  tryIt: string;
  run: (ctx: { client: Client; project?: Addr }) => Promise<string | null> | void;
  docs: string;
}

const concepts: Concept[] = [
  {
    id: "tasks",
    icon: ListTree,
    title: "Tasks and sub-tasks",
    line: "A task is one piece of work with its own branch and worktree; sub-tasks stack PRs on it.",
    keys: ["new-task", "new-subtask"],
    tryIt: "New task",
    run: ({ client }) => void newTask(client),
    docs: "concepts/#tasks-and-sub-tasks",
  },
  {
    id: "sessions",
    icon: MessageSquare,
    title: "Sessions",
    line: "A session is one agent conversation running inside a task.",
    keys: ["new-session", "quick-session"],
    tryIt: "New session",
    run: ({ client }) => (taskOf(getFocus()) ? newSession() : void newTask(client)),
    docs: "concepts/#sessions",
  },
  {
    id: "skills",
    icon: Sparkles,
    title: "Skills",
    line: "Skills are packaged instructions; type / in the composer to run one.",
    keys: [],
    tryIt: "See the skills",
    run: () => openUrl(docsBase + "guides/workflows/#skills"),
    docs: "guides/workflows/#skills",
  },
  {
    id: "workflows",
    icon: Workflow,
    title: "Workflows",
    line: "A workflow chains skills: research → plan → implement → PR.",
    keys: [],
    tryIt: "Open workflows",
    run: () => openPanel("workflows"),
    docs: "guides/workflows/",
  },
  {
    id: "statuses",
    icon: ListChecks,
    title: "Task statuses",
    line: "Your own status list (Todo → Done) on every task.",
    keys: [],
    tryIt: "Edit statuses",
    run: () => setSettingsOpen(true, "Task statuses"),
    docs: "concepts/#tasks-and-sub-tasks",
  },
  {
    id: "panels",
    icon: PanelsTopLeft,
    title: "Custom panels",
    line: "Describe a panel in plain words and an agent builds it.",
    keys: [],
    tryIt: "Build a panel",
    run: async ({ client, project }) =>
      project ? startSkill(client, project, "layer8:make-panel", "Build a panel", "Interview me about a panel to build") : "Add a project first",
    docs: "guides/panels/#plugins",
  },
];

function Step({ n, title, done, children }: { n: number; title: string; done?: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className={cn("grid size-6 shrink-0 place-items-center rounded-full border text-[12px]", done && "border-foreground")}>{done ? <Check className="size-3.5" /> : n}</span>
      <div className="flex flex-1 flex-col items-start gap-2">
        <h2 className="font-medium">{title}</h2>
        {children}
      </div>
    </li>
  );
}

function ConceptCard({ concept: c, keys, onTry }: { concept: Concept; keys: Record<string, string>; onTry: () => void }) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border bg-card p-3">
      <h3 className="flex items-center gap-2 font-medium">
        <c.icon className="size-4 text-muted-foreground" />
        {c.title}
      </h3>
      <p className="flex-1 text-[13px] text-muted-foreground">{c.line}</p>
      {c.keys.length > 0 && (
        <p className="flex gap-1.5 text-[12px] text-muted-foreground">
          {c.keys.map((id) => (
            <kbd key={id} className="rounded border border-b-2 px-1 font-mono">
              {keys[id]}
            </kbd>
          ))}
        </p>
      )}
      <div className="flex items-center gap-1">
        <Button size="xs" variant="outline" onClick={onTry}>
          {c.tryIt}
        </Button>
        <Button size="xs" variant="link" className="text-muted-foreground" onClick={() => openUrl(docsBase + c.docs)}>
          Learn more
        </Button>
      </div>
    </li>
  );
}

/** Get started in two steps (add a project, let an agent tailor layer8 to you), then the six ideas of layer8, each with a way to try it. */
export function Welcome({ onDismiss }: { onDismiss?: () => void }) {
  const client = useClient();
  const project = useNode("app", 1).node?.children.find((c) => c.kind === "project");
  const keys = useKeys();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function add() {
    const r = await addProject(client);
    if (r) setMessage(r.ok ? null : (r.message ?? "add-project failed"));
  }

  async function tailor() {
    if (!project) return;
    setBusy(true);
    setMessage(await startSkill(client, project.addr, "layer8:setup", "Set up layer8", "Interview me and tailor layer8 to how I work"));
    setBusy(false);
  }

  async function tryIt(c: Concept) {
    setMessage((await c.run({ client, project: project?.addr })) ?? null);
  }

  return (
    <div className="flex h-full overflow-auto">
      <div className="m-auto flex w-full max-w-[720px] flex-col gap-6 px-6 py-10">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome to layer8</h1>
          <p className="text-muted-foreground">Two clicks to an agent working in your repository.</p>
        </header>
        <section className="flex flex-col gap-3">
          <h2 className="text-[12px] font-medium tracking-wide text-muted-foreground uppercase">Get started</h2>
          <ol className="flex flex-col gap-5">
            <Step n={1} title="Add your first project" done={!!project}>
              {project ? (
                <p className="text-muted-foreground">{project.title} is ready.</p>
              ) : (
                <Button size="sm" onClick={add}>
                  Add project
                </Button>
              )}
            </Step>
            <Step n={2} title="Tailor layer8 to how I work">
              <p className="text-muted-foreground">An agent asks you a few questions, then sets up a workflow, session defaults and task statuses to match.</p>
              <Button size="sm" disabled={!project || busy} onClick={tailor}>
                {busy && <Spinner className="text-current" />}
                Tailor layer8
              </Button>
            </Step>
          </ol>
        </section>
        {message && <p className="text-bad">{message}</p>}
        <section className="flex flex-col gap-3">
          <h2 className="text-[12px] font-medium tracking-wide text-muted-foreground uppercase">How layer8 works</h2>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {concepts.map((c) => (
              <ConceptCard key={c.id} concept={c} keys={keys} onTry={() => tryIt(c)} />
            ))}
          </ul>
        </section>
        {onDismiss && (
          <Button size="sm" variant="ghost" className="self-start text-muted-foreground" onClick={onDismiss}>
            Don't show again
          </Button>
        )}
      </div>
    </div>
  );
}

/** The welcome on first run (no project yet, not dismissed), kept while its steps run; children otherwise. */
export function FirstRun({ children }: { children: ReactNode }) {
  const app = useNode("app", 1).node;
  const [dismissed, setDismissed] = useState(() => !!localStorage.getItem(dismissedKey));
  const [welcoming, setWelcoming] = useState(false);
  if (!welcoming && app && !app.children.some((c) => c.kind === "project")) setWelcoming(true);
  if (!welcoming || dismissed) return children;
  return (
    <Welcome
      onDismiss={() => {
        localStorage.setItem(dismissedKey, "1");
        setDismissed(true);
      }}
    />
  );
}
