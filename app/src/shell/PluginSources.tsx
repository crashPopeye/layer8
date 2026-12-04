import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { openPanel } from "@/dock/Dock";
import { useAction, useNode } from "@/lib/react";
import { toast } from "./Toasts";

type Source = { source: string; name: string; error: string };
type Listing = { source: string; id: string; name: string; description: string; version: string; installed: boolean; installedVersion: string };

/** Plugin sources and the plugins they offer, with install, update and remove. */
export function PluginSources() {
  const fields = useNode("ui:marketplace", 0).node?.fields as { sources?: Source[]; plugins?: Listing[] } | undefined;
  const { run: act, busy } = useAction("ui:marketplace");
  const [draft, setDraft] = useState("");
  const run = async (action: string, args: unknown) => {
    const r = await act(action, args);
    if (!r.ok) toast("error", r.message ?? `${action} failed`);
    return r.ok;
  };
  const add = () => draft.trim() && run("add-source", { source: draft.trim() }).then((ok) => ok && setDraft(""));

  return (
    <div className="grid content-start gap-4 text-[12px]">
      <p className="text-muted-foreground">
        A source is a GitHub repository (<code>owner/repo</code> or <code>owner/repo@ref</code>) with a <code>layer8-plugins.json</code>, or the https URL of one.{" "}
        <button type="button" className="underline" onClick={() => openPanel("plugins")}>
          Plugins panel
        </button>{" "}
        shows what loaded.
      </p>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="crashPopeye/layer8-plugins" aria-label="Plugin source" />
        <Button size="sm" type="submit" disabled={!draft.trim() || busy !== null}>
          Add
        </Button>
        <Button size="sm" variant="ghost" type="button" disabled={busy !== null} onClick={() => run("refresh", {})}>
          Refresh
        </Button>
      </form>
      {fields?.sources?.map((s) => (
        <section key={s.source} className="grid gap-1">
          <div className="flex items-center gap-2">
            <span className="font-medium">{s.name || s.source}</span>
            <span className="truncate text-muted-foreground">{s.source}</span>
            <Button size="xs" variant="ghost" className="ml-auto" disabled={busy !== null} onClick={() => run("remove-source", { source: s.source })}>
              remove source
            </Button>
          </div>
          {s.error && <p className="text-bad">{s.error}</p>}
          {fields.plugins
            ?.filter((p) => p.source === s.source)
            .map((p) => (
              <div key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-md border px-2 py-1.5">
                <span className="truncate">
                  {p.name} <span className="text-muted-foreground">{p.version}</span>
                  {p.description && <span className="text-muted-foreground"> · {p.description}</span>}
                </span>
                <span className="flex gap-1">
                  {(!p.installed || p.installedVersion !== p.version) && (
                    <Button size="xs" disabled={busy !== null} onClick={() => run("install", { source: p.source, id: p.id })}>
                      {p.installed ? "Update" : "Install"}
                    </Button>
                  )}
                  {p.installed && (
                    <Button size="xs" variant="ghost" disabled={busy !== null} onClick={() => run("uninstall", { id: p.id })}>
                      Remove
                    </Button>
                  )}
                </span>
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}
