import { LoaderCircle, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAction, useNode } from "@/lib/react";
import type { Addr } from "@/lib/types";
import { toast } from "./Toasts";

interface Fields {
  title: string;
  host?: string;
  state: "disconnected" | "connecting" | "connected" | "reconnect";
  account?: string;
  usedBy?: string[];
  via?: string;
  hint?: string;
}

/** One service: its title and sign-in host, state, account and the plugins using it, with the action its state allows. */
function Row({ addr }: { addr: Addr }) {
  const f = useNode(addr, 0).node?.fields as Fields | undefined;
  const { run: act, busy } = useAction(addr);
  if (!f) return null;
  const run = (action: string) => act(action).then((r) => !r.ok && toast("error", r.message ?? `${action} failed`));
  const button = (action: string, label: string, variant: "default" | "ghost" = "default") => (
    <Button size="xs" variant={variant} disabled={busy !== null} onClick={() => run(action)}>
      {label}
    </Button>
  );

  const status = f.via
    ? f.state === "connected"
      ? <span>Connected via {f.via}{f.account && ` as ${f.account}`}</span>
      : <span className="text-muted-foreground">{f.hint}</span>
    : {
        disconnected: <span className="text-muted-foreground">Not connected</span>,
        connecting: (
          <span className="flex items-center gap-1 text-muted-foreground">
            <LoaderCircle className="size-3 animate-spin" /> Finish in your browser
          </span>
        ),
        connected: <span>Connected{f.account && ` as ${f.account}`}</span>,
        reconnect: (
          <span className="flex items-center gap-1 text-wait">
            <TriangleAlert className="size-3" /> Sign in again
          </span>
        ),
      }[f.state];

  const actions = f.via
    ? null
    : {
        disconnected: button("connect", "Connect"),
        connecting: button("cancel", "Cancel", "ghost"),
        connected: button("disconnect", "Disconnect", "ghost"),
        reconnect: (
          <>
            {button("connect", "Reconnect")}
            {button("disconnect", "Disconnect", "ghost")}
          </>
        ),
      }[f.state];

  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border px-2 py-1.5">
      <span className="grid min-w-0 gap-0.5">
        <span className="truncate">
          <span className="font-medium">{f.title}</span>
          {f.host && <span className="text-muted-foreground"> · {f.host}</span>}
        </span>
        {status}
        {!!f.usedBy?.length && <span className="truncate text-muted-foreground">Used by {f.usedBy.join(", ")}</span>}
      </span>
      <span className="flex gap-1">{actions}</span>
    </div>
  );
}

/** The services layer8 signs in to on the user's behalf, so plugins call them without holding a token. */
export function Connections() {
  const rows = useNode("connections").node?.children ?? [];
  return (
    <div className="grid content-start gap-2 text-[12px]">
      <p className="text-muted-foreground">layer8 keeps these credentials in your Keychain; plugins call the service through layer8 and never see the token.</p>
      {rows.map((c) => (
        <Row key={c.addr} addr={c.addr} />
      ))}
    </div>
  );
}
