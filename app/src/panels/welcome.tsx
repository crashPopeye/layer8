import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { openPanel, openSession } from "@/dock/Dock";
import { panel } from "@/dock/registry";
import { addProject } from "@/lib/add-project";
import { newTask } from "@/lib/commands";
import { useClient, useNode } from "@/lib/react";
import { openUrl } from "@/lib/tauri";
import { cn } from "@/lib/utils";

const dismissedKey = "layer8:welcome-dismissed";
const quickStart = "https://crashpopeye.github.io/layer8/docs/start/quick-start/";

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

/** Three steps from an empty window to a running agent: add a project, let layer8 set itself up there, then where to go next. */
export function Welcome({ onDismiss }: { onDismiss?: () => void }) {
  const client = useClient();
  const project = useNode("app", 1).node?.children.find((c) => c.kind === "project");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function add() {
    const r = await addProject(client);
    if (r) setMessage(r.ok ? null : (r.message ?? "add-project failed"));
  }

  async function setUp() {
    if (!project) return;
    setBusy(true);
    const [task] = await client.doOps([{ target: project.addr, action: "create-task", args: { title: "Set up layer8" } }]);
    const [session] = task.ok ? await client.doOps([{ target: task.addr, action: "start-session", args: { skill: "layer8:setup", title: "Set up layer8" } }]) : [task];
    setBusy(false);
    setMessage(session.ok ? null : (session.message ?? "could not start the setup session"));
    if (session.ok) openSession(session.addr, task.addr);
  }

  return (
    <div className="flex h-full overflow-auto">
      <div className="m-auto flex w-full max-w-[560px] flex-col gap-6 px-6 py-10">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome to layer8</h1>
          <p className="text-muted-foreground">Two clicks to an agent working in your repository.</p>
        </header>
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
          <Step n={2} title="Let layer8 set itself up">
            <p className="text-muted-foreground">An agent reads the repository and writes a workflow and session defaults tuned to it.</p>
            <Button size="sm" disabled={!project || busy} onClick={setUp}>
              {busy && <Spinner className="text-current" />}
              Set up layer8
            </Button>
          </Step>
          <Step n={3} title="What next">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!project} onClick={() => newTask(client)}>
                New task
              </Button>
              {panel("workflows") && (
                <Button size="sm" variant="outline" onClick={() => openPanel("workflows")}>
                  Workflows
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => openUrl(quickStart)}>
                Quick start
              </Button>
            </div>
          </Step>
        </ol>
        {message && <p className="text-bad">{message}</p>}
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
