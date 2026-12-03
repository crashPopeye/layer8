import { icons, Puzzle, type LucideIcon } from "lucide-react";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Area } from "@/dock/columns";
import { openPanel, show } from "@/dock/Dock";
import { registerPanel, type Slot } from "@/dock/registry";
import { useFocus } from "@/lib/focus";
import { registerCommand } from "@/lib/palette";
import { useNode } from "@/lib/react";
import { registerBadge, type Badge } from "@/panels/tasks/badges";
import { openUrl } from "@/lib/tauri";
import { token } from "@/lib/theme";
import type { Addr, Client, Depth, Node, Op, Result } from "@/lib/types";
import { cn } from "@/lib/utils";
import { registerSegment } from "@/shell/statusbar/registry";
import { toast } from "@/shell/Toasts";

function Badge({ className, ...props }: React.ComponentProps<"span">) {
  return <span className={cn("inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-medium", className)} {...props} />;
}

function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("rounded-lg border bg-card p-3 text-card-foreground", className)} {...props} />;
}

function ScrollArea({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("overflow-auto", className)} {...props} />;
}

/** Plugin-facing `<select>` with `<option>` children, rendered as the app's Select. */
function NativeSelect({
  value,
  onChange,
  children,
  ...props
}: Omit<React.ComponentProps<"button">, "value" | "onChange"> & {
  value: string;
  onChange: (e: { target: { value: string } }) => void;
}) {
  const options = React.Children.toArray(children)
    .filter(React.isValidElement<{ value?: string; children?: React.ReactNode }>)
    .map(({ props: o }) => [String(o.value ?? o.children), String(o.children ?? o.value)] as const);
  return <Select value={value} options={options} onValueChange={(v) => onChange({ target: { value: v } })} {...props} />;
}

const ui = { Button, Input, Textarea, Select, NativeSelect, Badge, Card, ScrollArea, Dialog, DialogContent, DialogTitle, DialogDescription };

export interface PluginPanel {
  id: string;
  title: string;
  icon?: string | LucideIcon;
  component: React.FunctionComponent;
  defaultPosition?: Slot;
  areas?: Area[];
}

export interface PluginSegment {
  id: string;
  title: string;
  component: React.FunctionComponent;
}

export type PluginBadge = Omit<Badge, "plugin">;

export interface PluginCommand {
  id: string;
  title: string;
  group?: string;
  run: () => void;
}

export type ConnectionState = "disconnected" | "connecting" | "connected" | "reconnect";

/** A service the plugin calls through layer8, which holds the credential. */
export interface Connection {
  /** Calls the provider through layer8; path is relative to its API, such as "/graphql". */
  fetch(path: string, init?: RequestInit): Promise<Response>;
  /** React hook: the connection's state, account, title and sign-in host, re-rendered on change. */
  use(): { state: ConnectionState; account?: string; title?: string; host?: string };
  /** Starts the browser sign-in. */
  connect(): Promise<void>;
}

/** What a plugin's default export receives. Documented for agents in the `sdk` field of ui:plugins. */
export interface SDK {
  id: string;
  name: string;
  React: typeof React;
  ui: typeof ui;
  icons: typeof icons;
  get(addr: Addr, depth?: Depth): Promise<Node>;
  watch(addr: Addr, depth: Depth, onNode: (n: Node) => void): () => void;
  useNode(addr: Addr, depth?: Depth): Node | null;
  do(ops: Op[]): Promise<Result[]>;
  focus(addr: Addr, task?: Addr): void;
  useFocus(): Addr;
  registerPanel(p: PluginPanel): void;
  registerCommand(c: PluginCommand): void;
  registerSegment(s: PluginSegment): void;
  registerBadge(b: PluginBadge): void;
  openPanel(id: string): void;
  openUrl(url: string): void;
  notify(text: string, level?: string): void;
  theme: { mode(): string; token(name: string): string };
  /** Returns the handle of the connection this plugin's listing declares; any argument is ignored. Call it in setup. */
  connection(name?: string): Connection;
}

/** A plugin's SDK, with the ids it registered and the function that removes them and stops its watches. */
export interface Sandbox {
  sdk: SDK;
  panels: string[];
  commands: string[];
  connections: string[];
  dispose(): void;
}

/** Returns a fresh SDK for the plugin with this id and display name, acting on the daemon as `plugin:<id>`. */
export function createSandbox(id: string, name: string, client: Client): Sandbox {
  const cleanups: (() => void)[] = [];
  const actor = `plugin:${id}`;
  const box: Sandbox = {
    panels: [],
    commands: [],
    connections: [],
    dispose: () => cleanups.splice(0).forEach((c) => c()),
    sdk: {
      id,
      name,
      React,
      ui,
      icons,
      get: (addr, depth = 1) => client.getNode(addr, depth),
      watch(addr, depth, onNode) {
        const load = () => client.getNode(addr, depth).then(onNode, () => {});
        load();
        const off = client.subscribe((e) => e.type === "node" && e.data.addrs.includes(addr) && load());
        cleanups.push(off);
        return off;
      },
      useNode: (addr, depth = 1) => useNode(addr, depth).node,
      do: (ops) => client.doOps(ops, actor),
      focus: show,
      useFocus,
      registerPanel(p) {
        const icon = typeof p.icon === "string" ? icons[p.icon as keyof typeof icons] : p.icon;
        cleanups.push(
          registerPanel({ ...p, icon: icon ?? Puzzle, defaultPosition: p.defaultPosition ?? "right", plugin: name }),
        );
        box.panels.push(p.id);
      },
      registerCommand(c) {
        cleanups.push(registerCommand({ ...c, plugin: name }));
        box.commands.push(c.id);
      },
      registerSegment(s) {
        cleanups.push(registerSegment({ ...s, id: `${name}:${s.id}`, plugin: name }));
      },
      registerBadge(b) {
        cleanups.push(registerBadge({ ...b, id: `${name}:${b.id}`, plugin: name }));
      },
      openPanel: (id) => openPanel(id),
      openUrl,
      notify: (text, level = "info") => toast(level, text),
      theme: { mode: () => document.documentElement.dataset.theme ?? "dark", token },
      connection() {
        if (!box.connections.includes(id)) box.connections.push(id);
        const addr = `connection:${id}`;
        return {
          fetch: (path, init) =>
            client.fetch
              ? client.fetch(`/api/connections/${id}/${path.replace(/^\//, "")}`, init, actor)
              : Promise.reject(new Error("connections need the daemon")),
          use() {
            const f = useNode(addr, 0).node?.fields as
              | { state?: ConnectionState; account?: string; title?: string; host?: string }
              | undefined;
            return { state: f?.state ?? "disconnected", account: f?.account || undefined, title: f?.title, host: f?.host };
          },
          async connect() {
            const [r] = await client.doOps([{ target: addr, action: "connect" }], actor);
            if (!r.ok) throw new Error(r.message ?? `connect ${name} failed`);
          },
        };
      },
    },
  };
  return box;
}
