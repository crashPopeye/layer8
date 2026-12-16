/** Review queue: every task with an open pull request, across projects, with its checks and the next thing to do. */
export default function setup(sdk) {
  const { React, ui, icons } = sdk;
  const h = React.createElement;
  const tone = { success: "text-ok", failure: "text-bad", pending: "text-wait" };
  const label = { success: "checks passed", failure: "checks failed", pending: "checks running" };

  /** The live nodes of every task and sub-task that is not archived, watched one by one so each change shows at once. */
  function useTasks() {
    const [nodes, setNodes] = React.useState({});
    React.useEffect(() => {
      const watches = new Map();
      const visit = (addr) => {
        if (watches.has(addr)) return;
        watches.set(addr, sdk.watch(addr, 1, (node) => {
          setNodes((old) => ({ ...old, [addr]: node }));
          node.children.filter((c) => c.kind === "project" || (c.kind === "task" && c.status !== "archived")).forEach((c) => visit(c.addr));
        }));
      };
      visit("app");
      return () => watches.forEach((stop) => stop());
    }, []);
    return Object.values(nodes).filter((n) => n.kind === "task" && n.fields.status !== "archived");
  }

  const useQueue = () => useTasks().filter((t) => t.fields.pr?.state === "open");

  async function act(task, action, args) {
    const [result] = await sdk.do([{ target: task.addr, action, args }]);
    sdk.notify(result.message ?? action, result.ok ? "success" : "error");
  }

  function Row({ task }) {
    const { pr, project, stage } = task.fields;
    const can = (name) => task.actions.some((a) => a.name === name);
    const broken = pr.checksState === "failure" || pr.unresolvedThreads > 0;
    return h(ui.Card, { className: "flex flex-col gap-2" },
      h("button", { className: "flex items-center gap-2 text-left", onClick: () => sdk.focus(task.addr) },
        h(icons.GitPullRequest, { className: `size-4 shrink-0 ${tone[pr.checksState] ?? ""}` }),
        h("span", { className: "min-w-0 flex-1 truncate font-medium" }, task.title),
        h("span", { className: "font-mono text-[11px] text-muted-foreground" }, `#${pr.number}`)),
      h("div", { className: "flex items-center gap-2 text-[11px] text-muted-foreground" },
        h("span", { className: "truncate" }, project.replace("project:", "")),
        h("span", { className: tone[pr.checksState] }, label[pr.checksState] ?? "no checks"),
        pr.unresolvedThreads > 0 && h("span", { className: "text-wait" }, `${pr.unresolvedThreads} to answer`)),
      h("div", { className: "flex items-center gap-1" },
        broken && can("run-workflow") && h(ui.Button, { size: "xs", onClick: () => act(task, "run-workflow", { workflow: "pr-care", autopilot: true }) }, "Let an agent fix it"),
        pr.checksState === "success" && !broken && stage !== "Done" && can("set-stage") && h(ui.Button, { size: "xs", onClick: () => act(task, "set-stage", { stage: "Done" }) }, "Mark done"),
        h(ui.Button, { size: "xs", variant: "outline", onClick: () => sdk.openUrl(pr.url) }, "Open on GitHub")));
  }

  function ReviewQueue() {
    const queue = useQueue();
    return h(ui.ScrollArea, { className: "flex h-full flex-col gap-2 p-3" },
      h("p", { className: "text-muted-foreground" }, queue.length ? `Open pull requests: ${queue.length}` : "Nothing to review."),
      queue.map((task) => h(Row, { key: task.addr, task })));
  }

  function Count() {
    const queue = useQueue();
    return queue.length ? h("button", { className: "text-primary", onClick: () => sdk.openPanel("review-queue") }, `${queue.length} to review`) : null;
  }

  function Threads({ addr }) {
    const open = sdk.useNode(addr, 0)?.fields.pr?.unresolvedThreads;
    return open ? h("span", { className: "font-mono text-[11px] text-wait", title: "Review threads to answer" }, `${open}✎`) : null;
  }

  sdk.registerPanel({ id: "review-queue", title: "Review queue", icon: "ListChecks", component: ReviewQueue, defaultPosition: "right" });
  sdk.registerSegment({ id: "count", title: "Review queue", component: Count });
  sdk.registerBadge({ id: "threads", title: "Review threads", on: "task", component: Threads });
  sdk.registerCommand({ id: "review-queue.show", title: "Show the review queue", run: () => sdk.openPanel("review-queue") });
}
