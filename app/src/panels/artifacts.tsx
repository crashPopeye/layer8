import { FileCode, FileImage, FileText, Globe, MessageSquarePlus } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { openArtifact } from "@/dock/Dock";
import { Button } from "@/components/ui/button";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { Loading } from "@/components/ui/spinner";
import { commentsOf, marksOf } from "@/comments/model";
import { CommentBox, CommentList, SendComments, useCShortcut } from "@/comments/ui";
import { sessionOf, taskOf, useFocus } from "@/lib/focus";
import { useClient, useNode } from "@/lib/react";
import { runAction } from "@/lib/run-action";
import type { Addr, ArtifactFile } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Viewer, type TextSelection } from "@/viewers/viewer";

const icons = { md: FileText, html: Globe, htm: Globe, png: FileImage, jpg: FileImage, svg: FileImage, gif: FileImage };

function iconOf(name: string) {
  return icons[name.split(".").pop()!.toLowerCase() as keyof typeof icons] ?? FileCode;
}

/** Shows one artifact with its comments: select text, then press C or click Comment, to comment on it. */
function ArtifactView({ addr, task }: { addr: Addr; task: Addr }) {
  const client = useClient();
  const { node, error } = useNode(addr, 0);
  const box = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<TextSelection | null>(null);
  const [writing, setWriting] = useState<"selection" | "artifact" | null>(null);
  const open = () => setWriting("selection");
  useCShortcut(!!sel && !writing, open, box);
  const comments = useMemo(() => commentsOf(node), [node]);
  const marks = useMemo(() => marksOf(comments), [comments]);
  if (error) return <p className="p-3 text-bad">{error.message}</p>;
  if (!node) return <Loading className="p-3" />;
  if (!node.fields?.url) return null;

  const pick = (s: TextSelection | null) => {
    if (writing) return;
    setSel(s);
    if (s?.open) open();
  };
  const close = () => {
    setSel(null);
    setWriting(null);
  };
  async function save(body: string) {
    const at = writing === "selection" && sel ? { quote: sel.quote, ...sel.lines } : {};
    const [r] = await client.doOps([{ target: addr, action: "add-comment", args: { body, ...at } }]);
    if (r.ok) {
      close();
      getSelection()?.removeAllRanges();
    }
  }
  const frame = box.current?.getBoundingClientRect();
  const at = sel && frame && { top: sel.rect.bottom - frame.top + 4, left: Math.max(0, Math.min(sel.rect.left - frame.left, frame.width - 290)) };

  return (
    <>
      <div ref={box} className="relative flex min-h-0 flex-1 flex-col">
        <Viewer src={node.fields.url as string} name={node.title} version={node.fields.modified} marks={marks} onSelectText={pick} />
        {at && !writing && (
          <Button size="xs" className="absolute z-20" style={at} onMouseDown={(e) => e.preventDefault()} onClick={open}>
            <MessageSquarePlus />
            Comment <kbd className="opacity-60">C</kbd>
          </Button>
        )}
        {writing && (
          <CommentBox
            className="absolute z-20 w-72"
            style={writing === "selection" && at ? at : { top: 8, right: 8 }}
            quote={writing === "selection" ? sel?.quote : undefined}
            onSave={save}
            onCancel={close}
          />
        )}
      </div>
      <div className="flex max-h-[35%] shrink-0 flex-col gap-1.5 overflow-auto border-t p-2">
        <div className="flex items-center gap-2">
          <span className="font-semibold">Comments</span>
          <Button variant="ghost" size="icon-xs" title="Comment on the whole artifact" onClick={() => setWriting("artifact")}>
            <MessageSquarePlus />
          </Button>
          <span className="ml-auto">
            <SendComments task={task} />
          </span>
        </div>
        {comments.length === 0 && <p className="text-muted-foreground">Select text and press C to comment for the agent.</p>}
        <CommentList comments={comments} />
      </div>
    </>
  );
}

/** An artifact tab: the artifact's viewer above its comments. */
export function ArtifactTab({ addr, task }: { addr: Addr; task: Addr }) {
  return (
    <div className="flex h-full flex-col">
      <ArtifactView addr={addr} task={task} />
    </div>
  );
}

/** One artifact of the list, with its number of open comments. */
function ArtifactRow({ file, comments }: { file: ArtifactFile; comments?: number }) {
  const client = useClient();
  const focused = useFocus() === file.addr;
  const Icon = iconOf(file.title);
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <button
          data-nav-item
          tabIndex={-1}
          aria-current={focused || undefined}
          onClick={() => openArtifact(file.addr)}
          className={cn(
            "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted outline-none focus-visible:ring-1 focus-visible:ring-ring",
            focused && "bg-muted font-semibold",
          )}
        >
          <Icon className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="truncate">{file.title}</span>
          {comments && <span className="ml-auto rounded-full bg-primary/15 px-1.5 text-[11px] text-primary">{comments}</span>}
        </button>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => openArtifact(file.addr)}>Open</ContextMenuItem>
        <ContextMenuItem onSelect={() => runAction(client, file.addr, { name: "reveal" })}>Reveal in Finder</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** The focused task tree's artifacts with their open comment counts, those the focused session wrote first; a click opens one as a tab, a right click offers to reveal it in Finder. */
export function ArtifactList() {
  const focus = useFocus();
  const task = taskOf(focus);
  const session = sessionOf(focus);
  const { node } = useNode(task ?? "app", 0);
  if (!task) return <p className="p-3 text-muted-foreground">Focus a task to see its artifacts.</p>;
  if (node?.addr !== task)
    return (
      <div className="p-1.5">
        <Loading />
      </div>
    );

  const files = (node.fields?.artifactFiles ?? []) as ArtifactFile[];
  const counts = new Map<Addr, number>();
  for (const c of commentsOf(node)) {
    if (c.artifact && c.status !== "resolved") counts.set(c.artifact, (counts.get(c.artifact) ?? 0) + 1);
  }
  const rows = (list: ArtifactFile[]) => list.map((f) => <ArtifactRow key={f.addr} file={f} comments={counts.get(f.addr)} />);
  const wrote = (f: ArtifactFile) => !!session && !!f.sessions?.includes(session);
  const own = files.filter(wrote);
  const rest = files.filter((f) => !wrote(f));

  return (
    <div className="h-full overflow-auto p-1.5">
      {session && (
        <section aria-label="This session">
          <h3 className="px-2 py-1 text-[11px] text-muted-foreground">This session</h3>
          {rows(own)}
          {own.length === 0 && <p className="px-2 py-1 text-muted-foreground">Nothing recorded for this session yet.</p>}
        </section>
      )}
      {session && rest.length > 0 && (
        <section aria-label="Rest of the task" className="mt-2">
          <h3 className="px-2 py-1 text-[11px] text-muted-foreground">Rest of the task</h3>
          {rows(rest)}
        </section>
      )}
      {!session && rows(files)}
      {!session && files.length === 0 && <p className="p-1.5 text-muted-foreground">No artifacts yet.</p>}
    </div>
  );
}
