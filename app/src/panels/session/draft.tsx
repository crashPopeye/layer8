import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { draftTab } from "@/dock/content";
import { closeTab, newDraft } from "@/dock/Dock";
import { useClient, useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { Composer } from "./composer";

/** A new task not created yet: optional fields above the composer, whose first message creates the task in project and starts its session. */
export function DraftTask({ project }: { project: Addr }) {
  const client = useClient();
  const projects = useNode("app", 1).node?.children.map((c) => [c.addr, c.title] as const) ?? [];
  const node = useNode(project, 0).node;
  const [title, setTitle] = useState("");
  const [slug, setSlug] = useState("");
  const [base, setBase] = useState("");

  async function create(body: string) {
    const args = { title: title.trim() || body.split("\n")[0].slice(0, 60) || "Task", ...(slug.trim() && { slug: slug.trim() }), ...(base.trim() && { base: base.trim() }) };
    const [r] = await client.doOps([{ target: project, action: "create-task", args }]);
    return r;
  }

  function switchTo(other: Addr) {
    if (other === project) return;
    newDraft(other);
    closeTab(draftTab(project).id);
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 text-muted-foreground">
        <p>New task in {node?.title ?? project}</p>
        <p className="text-[12px]">Your first message creates the task and starts the agent. Nothing is created until you send it.</p>
      </div>
      <div className="mx-3 flex flex-wrap gap-1.5">
        <Select aria-label="Project" className="h-7 w-40 text-[12px]" value={project} options={projects} onValueChange={(v) => switchTo(v as Addr)} />
        <Input aria-label="Title" className="h-7 w-56 text-[12px]" placeholder="Title (from the message)" value={title} onChange={(e) => setTitle(e.target.value)} />
        <Input aria-label="Slug" className="h-7 w-40 font-mono text-[12px]" placeholder="slug (generated)" value={slug} onChange={(e) => setSlug(e.target.value)} />
        <Input
          aria-label="Base branch"
          className="h-7 w-32 font-mono text-[12px]"
          placeholder={String(node?.fields?.defaultBranch ?? "base")}
          value={base}
          onChange={(e) => setBase(e.target.value)}
        />
      </div>
      <Composer task={project} session={null} sessions={[]} create={create} />
    </div>
  );
}
