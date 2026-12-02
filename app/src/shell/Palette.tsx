import { Command } from "cmdk";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ActionForm } from "@/components/action-form";
import { flushLayout, openPanel, show } from "@/dock/Dock";
import { usePanels } from "@/dock/registry";
import { useFocus } from "@/lib/focus";
import { actionTitle, buildPalette, commands, paletteNodes, rank, scopeOf, type Item } from "@/lib/palette";
import { useClient } from "@/lib/react";
import { runAction } from "@/lib/run-action";
import { fieldsOf } from "@/lib/schema";
import { usePrefersDark } from "@/lib/theme";
import type { Addr, Node } from "@/lib/types";
import { toast } from "./Toasts";

type Page = "archived" | { addr: Addr; action: string };

let state: { open: boolean; page?: Page } = { open: false };
const subscribers = new Set<() => void>();
const setState = (next: typeof state) => {
  state = next;
  subscribers.forEach((s) => s());
};
const subscribe = (s: () => void) => {
  subscribers.add(s);
  return () => subscribers.delete(s);
};

/** Opens or closes the ⌘K palette. */
export function setPaletteOpen(open: boolean) {
  setState({ open });
}

/** Toggles the ⌘K palette. */
export function togglePalette() {
  setPaletteOpen(!state.open);
}

/** Opens the palette on one action of addr, asking for its args in place. */
export function openAction(addr: Addr, action: string) {
  setState({ open: true, page: { addr, action } });
}

const row = "flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 data-[selected=true]:bg-accent";
const groupClass =
  "[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:text-muted-foreground";
const inputClass = "h-11 w-full border-b bg-transparent px-3 text-[13px] outline-none placeholder:text-muted-foreground";

/** The ⌘K palette: everything the window can do, built from the tree around the focused node; actions that need input ask for it here. */
export function Palette() {
  const { open, page } = useSyncExternalStore(subscribe, () => state);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState("");
  useEffect(() => setSearch(""), [open, page]);

  const back = () => setState({ open: true });
  return (
    <Command.Dialog
      open={open}
      onOpenChange={setPaletteOpen}
      label="Command palette"
      filter={rank}
      value={selected}
      onValueChange={setSelected}
      onKeyDown={(e) => {
        if (page && !search && e.key === "Backspace") back();
      }}
      overlayClassName="fixed inset-0 z-50 bg-black/40"
      contentClassName="fixed top-[14%] left-1/2 z-50 w-[560px] -translate-x-1/2 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-xl"
    >
      {typeof page === "object" ? (
        <ActionPage key={page.addr + page.action} {...page} search={search} setSearch={setSearch} back={back} />
      ) : (
        <Rows page={page} search={search} setSearch={setSearch} selected={selected} />
      )}
    </Command.Dialog>
  );
}

function Rows({ page, search, setSearch, selected }: { page?: "archived"; search: string; setSearch: (s: string) => void; selected: string }) {
  const client = useClient();
  const focus = useFocus();
  const panels = usePanels();
  const prefersDark = usePrefersDark();
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    let live = true;
    paletteNodes(client, focus).then((nodes) => {
      if (!live) return;
      setItems(
        buildPalette(
          { ...nodes, prefersDark, panels, commands: commands() },
          {
            focus: show,
            act: (addr, a) => runAction(client, addr, a),
            openPanel,
            run: (op) =>
              client.doOps([op]).then(([r]) => !r.ok && toast("error", r.message ?? `${op.action} failed`)),
            savePreset: () => flushLayout().then(() => openAction("ui:layout", "save-preset")),
            deletePreset: () => openAction("ui:layout", "delete-preset"),
          },
        ),
      );
    });
    return () => {
      live = false;
    };
  }, [client, focus, panels, prefersDark]);

  const visible = items.filter((i) => i.page === page);
  const archived = items.filter((i) => i.page === "archived").length;
  const groups = [...new Set(visible.map((i) => i.group))];
  const current = visible.find((i) => i.id === selected);
  const pick = (run: () => void) => {
    setPaletteOpen(false);
    run();
  };
  return (
    <div
      onKeyDown={(e) => {
        if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || !current?.alt) return;
        e.preventDefault();
        pick(current.alt.run);
      }}
    >
      <Command.Input
        autoFocus
        value={search}
        onValueChange={setSearch}
        placeholder={page ? "Search archived tasks… (⌫ to go back)" : "Type a command or search…"}
        className={inputClass}
      />
      <Command.List className="max-h-[50vh] overflow-auto p-1 text-[13px]">
        <Command.Empty className="p-3 text-muted-foreground">Nothing matches.</Command.Empty>
        {groups.map((g) => (
          <Command.Group key={g} heading={g} className={groupClass}>
            {visible
              .filter((i) => i.group === g)
              .map((i) => (
                <Command.Item key={i.id} value={i.id} keywords={[i.title, g, i.help ?? ""]} onSelect={() => pick(i.run)} className={row}>
                  <span className="truncate">{i.title}</span>
                  {i.hint && <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">{i.hint}</span>}
                </Command.Item>
              ))}
          </Command.Group>
        ))}
        {!page && archived > 0 && (
          <Command.Item value="archived" keywords={["archived tasks"]} onSelect={() => setState({ open: true, page: "archived" })} className={row}>
            <span className="truncate">Archived tasks…</span>
            <span className="ml-auto text-[11px] text-muted-foreground">{archived}</span>
          </Command.Item>
        )}
      </Command.List>
      <Footer help={current?.help} keys={[["↵", "run"], ...(current?.alt ? [["⌘↵", current.alt.label]] : [])]} />
    </div>
  );
}

function ActionPage({
  addr,
  action: name,
  search,
  setSearch,
  back,
}: {
  addr: Addr;
  action: string;
  search: string;
  setSearch: (s: string) => void;
  back: () => void;
}) {
  const client = useClient();
  const [node, setNode] = useState<Node | null>();
  useEffect(() => {
    client.getNode(addr, 0).then(setNode, () => setNode(null));
  }, [client, addr]);

  const action = node?.actions.find((a) => a.name === name);
  const fields = fieldsOf(action?.args);
  const [only] = fields;
  const choices = fields.length !== 1 ? null : only.kind === "enum" ? only.options! : only.kind === "boolean" ? [true, false] : null;

  async function run(args: Record<string, unknown>) {
    const [r] = await client.doOps([{ target: addr, action: name, args }]);
    if (!r.ok) return r.message ?? `${name} failed`;
    setPaletteOpen(false);
    if (r.addr !== addr) show(r.addr);
    return null;
  }

  return (
    <>
      <div className="flex items-baseline gap-2 border-b px-3 py-2.5 text-[13px]">
        <button type="button" onClick={back} className="text-muted-foreground hover:text-foreground" aria-label="Back">
          ←
        </button>
        <span className="font-medium">{actionTitle(name)}</span>
        {node && <span className="truncate text-[11px] text-muted-foreground">{scopeOf(node)}</span>}
      </div>
      {node !== undefined && !action && (
        <p className="p-3 text-[12px] text-bad">
          {addr} offers no {name} right now.
        </p>
      )}
      {action && choices && (
        <>
          <Command.Input autoFocus value={search} onValueChange={setSearch} placeholder={`Choose ${only.name}… (⌫ to go back)`} className={inputClass} />
          <Command.List className="max-h-[50vh] overflow-auto p-1 text-[13px]">
            <Command.Empty className="p-3 text-muted-foreground">Nothing matches.</Command.Empty>
            {choices.map((c) => (
              <Command.Item
                key={String(c)}
                value={`choice:${String(c)}`}
                keywords={[String(c)]}
                onSelect={() => run({ [only.name]: c }).then((err) => err && toast("error", err))}
                className={row}
              >
                {typeof c === "boolean" ? (c ? "On" : "Off") : String(c)}
              </Command.Item>
            ))}
          </Command.List>
        </>
      )}
      {action && !choices && (
        <div className="p-3" onKeyDown={(e) => e.key !== "Escape" && e.stopPropagation()}>
          <ActionForm action={action} onSubmit={run} />
        </div>
      )}
      <Footer help={action?.help} keys={choices ? [["↵", "choose"], ["⌫", "back"]] : [["↵", "run"], ["esc", "close"]]} />
    </>
  );
}

function Footer({ help, keys }: { help?: string; keys: string[][] }) {
  return (
    <div className="flex items-center gap-3 border-t px-3 py-1.5 text-[11px] text-muted-foreground">
      <span className="min-w-0 flex-1 truncate" title={help}>
        {help}
      </span>
      {keys.map(([k, label]) => (
        <span key={k} className="shrink-0">
          <kbd className="font-sans text-foreground">{k}</kbd> {label}
        </span>
      ))}
    </div>
  );
}
