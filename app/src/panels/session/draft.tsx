import { ChevronDown, Ellipsis, GitBranch, Workflow } from "lucide-react";
import { forwardRef, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { AutopilotSwitch } from "@/components/autopilot-switch";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { draftTab } from "@/dock/content";
import { closeTab, newDraft } from "@/dock/Dock";
import { arm, useArmed } from "@/lib/armed";
import { greeting } from "@/lib/greetings";
import type { UiSettings } from "@/lib/keymap";
import { useClient, useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { cn } from "@/lib/utils";
import { quickProject } from "@/panels/tasks/tree";
import { WorkflowMenu } from "@/panels/tasks/workflow-menu";
import { Composer } from "./composer";

const Chip = forwardRef<HTMLButtonElement, ComponentProps<"button"> & { icon: ReactNode; label: string; set?: boolean }>(function Chip(
  { icon, label, set, children, className, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type="button"
      className={cn(
        "flex h-7 max-w-72 items-center gap-1.5 rounded-full border bg-card px-2.5 text-[12px] text-muted-foreground transition-colors outline-none hover:border-ring/40 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:border-ring/50 data-[state=open]:text-foreground [&_svg]:size-3.5 [&_svg]:shrink-0",
        className,
      )}
      {...props}
    >
      {icon}
      <span>{label}</span>
      <span className={cn("truncate", set ? "font-medium text-foreground" : "text-foreground/80")}>{children}</span>
      <ChevronDown className="opacity-60" />
    </button>
  );
});

function Field({ label, hint, ...props }: ComponentProps<typeof Input> & { label: string; hint: string }) {
  return (
    <label className="flex flex-col gap-1 text-[12px]">
      <span className="font-medium">{label}</span>
      <Input aria-label={label} className="h-7 text-[12px]" {...props} />
      <span className="text-[11px] text-muted-foreground">{hint}</span>
    </label>
  );
}

/** The workflow name setup gives a project's own workflow: its name lowercased, with dashes. */
export const workflowName = (project: string) => project.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** A new task not created yet: a start screen whose composer's first message creates the task in project, then starts its session or the picked workflow. */
export function DraftTask({ project }: { project: Addr }) {
  const client = useClient();
  const app = useNode("app", 1).node;
  const projects = app?.children.filter((c) => c.kind === "project" && c.addr !== quickProject) ?? [];
  const quick = project === quickProject;
  const node = useNode(project, 0).node;
  const settings = useNode("ui:settings", 0).node;
  const armed = useArmed(project);
  const prearmed = useRef(false);
  const [greet] = useState(() => greeting());
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [base, setBase] = useState("");
  const defaultBranch = String(node?.fields?.defaultBranch ?? "main");

  useEffect(() => {
    if (prearmed.current || quick || !app || !node || !settings) return;
    prearmed.current = true;
    const workflow = workflowName(node.title);
    if (armed || !app.children.some((c) => c.addr === `workflow:${workflow}` && c.status !== "invalid")) return;
    arm(project, { workflow, autopilot: (settings.fields as UiSettings | undefined)?.defaults?.autopilot === "true" });
  }, [app, node, settings, quick, armed, project]);

  async function create(body: string) {
    const args = { ...(title.trim() && { title: title.trim() }), prompt: body, ...(slug.trim() && { slug: slug.trim() }), ...(base.trim() && { base: base.trim() }) };
    const [r] = await client.doOps([quick ? { target: "app", action: "quick-task", args } : { target: project, action: "create-task", args }]);
    return r;
  }

  function switchTo(other: string) {
    if (other === project) return;
    newDraft(other as Addr);
    closeTab(draftTab(project).id);
  }

  return (
    <div className="flex h-full flex-col overflow-auto">
      <div className="m-auto flex w-full max-w-[720px] flex-col gap-2 py-10">
        <header className="px-4 pb-2">
          <h1 className="text-2xl font-semibold tracking-tight">{greet}</h1>
          <p className="flex items-center gap-1 text-muted-foreground">
            New task in
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Project"
                  className="flex items-center gap-0.5 rounded px-1 font-medium text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-accent"
                >
                  {quick ? "No project (quick)" : (node?.title ?? project)}
                  <ChevronDown className="size-3.5 opacity-60" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start">
                <DropdownMenuRadioGroup value={project} onValueChange={switchTo}>
                  {projects.map((p) => (
                    <DropdownMenuRadioItem key={p.addr} value={p.addr}>
                      {p.title}
                    </DropdownMenuRadioItem>
                  ))}
                  <DropdownMenuRadioItem value={quickProject}>No project (quick)</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </p>
        </header>
        <Composer task={project} session={null} sessions={[]} create={create} />
        <div className="-mt-1 flex flex-wrap items-center gap-1.5 px-3">
          {!quick && (
            <Popover>
              <PopoverTrigger asChild>
                <Chip icon={<GitBranch />} label="from" set={!!base.trim()} title="Branch the task starts from">
                  {base.trim() || defaultBranch}
                </Chip>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-64">
                <Field label="Base branch" hint={`Defaults to ${defaultBranch}, the project's default branch.`} placeholder={defaultBranch} value={base} onChange={(e) => setBase(e.target.value)} />
              </PopoverContent>
            </Popover>
          )}
          <WorkflowMenu task={project}>
            <Chip icon={<Workflow />} label="Workflow:" set={!!armed} title="Run a workflow from your first message">
              {armed?.workflow ?? "none"}
            </Chip>
          </WorkflowMenu>
          {armed && <AutopilotSwitch on={armed.autopilot} onToggle={() => arm(project, { ...armed, autopilot: !armed.autopilot })} />}
          <Popover>
            <PopoverTrigger asChild>
              <Chip icon={<Ellipsis />} label="Options" set={!!(title.trim() || slug.trim())} title="Title and slug">
                {[title.trim() && "title", slug.trim() && "slug"].filter(Boolean).join(", ")}
              </Chip>
            </PopoverTrigger>
            <PopoverContent align="start" className="flex w-72 flex-col gap-3">
              <Field label="Title" hint="Leave empty to name it from your message." placeholder="From your first message" value={title} onChange={(e) => setTitle(e.target.value)} />
              <Field
                label="Slug"
                hint="Names the branch and worktree. Leave empty to generate them, such as fix/invoice-rounding-k3vq."
                placeholder="Generated"
                className="h-7 font-mono text-[12px]"
                value={slug}
                onChange={(e) => setSlug(e.target.value)}
              />
            </PopoverContent>
          </Popover>
        </div>
        <p className="px-4 pt-3 text-[12px] text-muted-foreground">Nothing is created until you send. Your first message creates the task and starts the agent{armed ? ` on the ${armed.workflow} workflow` : ""}.</p>
      </div>
    </div>
  );
}
