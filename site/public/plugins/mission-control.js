/** Mission control: every live session on one wall, with what it is doing, what it waits for and a box to answer it. */
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;
  const lanes = [
    { title: "Needs you", of: ["waiting"], tone: "var(--wait)" },
    { title: "Working", of: ["starting", "running", "queued"], tone: "var(--ok)" },
    { title: "Your turn", of: ["idle"], tone: "var(--muted-foreground)" },
  ];

  /** Every session of every task that is not archived, watched task by task so a status change shows at once. */
  function useSessions() {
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
    return Object.values(nodes)
      .filter((n) => n.kind === "task" && n.fields.status !== "archived")
      .flatMap((task) => task.children.filter((c) => c.kind === "session").map((s) => ({ ...s, task })));
  }

  function Session({ session, tone }) {
    const node = sdk.useNode(session.addr, 0);
    const [text, setText] = React.useState("");
    const { approvals = [], contextTokens = 0, contextWindow = 0, model } = node?.fields ?? {};
    const used = contextWindow ? Math.round((contextTokens / contextWindow) * 100) : 0;
    const send = async (e) => {
      e.preventDefault();
      const [result] = await sdk.do([{ target: session.addr, action: "say", args: { text } }]);
      result.ok ? setText("") : sdk.notify(result.message, "error");
    };
    return h(ui.Card, { className: "flex flex-col gap-2", style: { borderLeft: `3px solid ${tone}` } },
      h("button", { className: "text-left", onClick: () => sdk.focus(session.addr, session.task.addr) },
        h("span", { className: "block truncate font-medium" }, session.task.title),
        h("span", { className: "font-mono text-[11px] text-muted-foreground" }, [session.title, model].filter(Boolean).join(" · "))),
      approvals.map((a) => h("p", { key: a.id, className: "text-wait" }, a.tool === "AskUserQuestion" ? a.input.questions[0].question : `Wants to run ${a.tool}`)),
      used > 0 && h("div", { className: "bg-muted", style: { height: 4, borderRadius: 4 }, title: `${used}% of the context is used` },
        h("div", { style: { width: `${used}%`, height: 4, borderRadius: 4, background: tone } })),
      h("form", { className: "flex gap-1", onSubmit: send },
        h(ui.Input, { value: text, placeholder: "Reply…", onChange: (e) => setText(e.target.value) })));
  }

  function MissionControl() {
    const sessions = useSessions();
    return h("div", { className: "h-full overflow-auto p-3", style: { display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 16, alignContent: "start" } },
      lanes.map(({ title, of, tone }) => {
        const mine = sessions.filter((s) => of.includes(s.status));
        return h("section", { key: title, className: "flex flex-col gap-2" },
          h("h2", { className: "flex items-center gap-2 font-medium" },
            h("span", { style: { width: 8, height: 8, borderRadius: 8, background: tone } }), title,
            h("span", { className: "font-mono text-[11px] text-muted-foreground" }, mine.length)),
          mine.map((s) => h(Session, { key: s.addr, session: s, tone })));
      }));
  }

  sdk.registerPanel({ id: "mission-control", title: "Mission control", icon: "LayoutDashboard", component: MissionControl, defaultPosition: "center" });
  sdk.registerCommand({ id: "mission-control.show", title: "Show mission control", run: () => sdk.openPanel("mission-control") });
}
