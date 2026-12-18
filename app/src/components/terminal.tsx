import { FitAddon } from "@xterm/addon-fit";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal, type ITheme } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { NotFound } from "@/lib/client";
import { useAction, useClient, useNode } from "@/lib/react";
import { whenInSight } from "@/lib/sight";
import type { Addr } from "@/lib/types";

/** Builds an xterm theme from the app's CSS tokens, with a translucent primary as the selection. */
export function terminalTheme(css: Pick<CSSStyleDeclaration, "getPropertyValue">): ITheme {
  const v = (name: string) => css.getPropertyValue(`--${name}`).trim();
  const primary = v("primary");
  return {
    background: v("background"),
    foreground: v("foreground"),
    cursor: primary,
    cursorAccent: v("background"),
    selectionBackground: /^#[0-9a-f]{6}$/i.test(primary) ? `${primary}55` : primary,
  };
}

/** The terminal font stack: Nerd Fonts first so prompt glyphs render, then the app's monospace stack. */
export function terminalFont(mono: string): string {
  return `"MesloLGS NF", "JetBrainsMono Nerd Font", "Symbols Nerd Font Mono", ${mono}`;
}

/** A live daemon terminal: attaches over WebSocket, replays its scrollback, and reattaches while it runs; onClosed runs once when the terminal is gone (its process ended or it was closed), actions lead its header. */
export function TerminalView({ addr, onClosed, actions }: { addr: Addr; onClosed?: () => void; actions?: ReactNode }) {
  const client = useClient();
  const host = useRef<HTMLDivElement>(null);
  const { node, error } = useNode(addr, 0);
  const { run } = useAction(addr);
  const exists = node !== null;
  const gone = !!client.socket && error instanceof NotFound;
  const closed = useRef(onClosed);
  closed.current = onClosed;

  useEffect(() => {
    if (gone) closed.current?.();
  }, [gone]);

  useEffect(() => {
    const el = host.current;
    if (!el || !client.socket || !exists) return;
    const css = getComputedStyle(document.documentElement);
    const term = new Terminal({
      fontFamily: terminalFont(css.getPropertyValue("--mono").trim()),
      fontSize: 12,
      cursorBlink: true,
      theme: terminalTheme(css),
      allowProposedApi: true,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = "11";
    term.open(el);
    fit.fit();
    const encoder = new TextEncoder();
    let ws: WebSocket;
    let stopped = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const send = (data: string | Uint8Array<ArrayBuffer>) => ws.readyState === WebSocket.OPEN && ws.send(data);
    const size = () => JSON.stringify({ cols: term.cols, rows: term.rows });
    const connect = () => {
      term.reset();
      ws = client.socket!(`/api/terminals/${addr.slice("terminal:".length)}/ws`);
      ws.binaryType = "arraybuffer";
      ws.onopen = () => {
        fit.fit();
        ws.send(size());
      };
      ws.onmessage = (m) => term.write(new Uint8Array(m.data as ArrayBuffer));
      ws.onclose = (e) => {
        if (stopped || e.code === 1000) return;
        client.getNode(addr, 0).then(
          (n) => !stopped && n.fields?.status === "running" && (retry = setTimeout(connect, 1000)),
          () => {},
        );
      };
    };
    const input = term.onData((d) => send(encoder.encode(d)));
    const resized = term.onResize(() => send(size()));
    const observer = new ResizeObserver(() => el.offsetWidth > 0 && fit.fit());
    observer.observe(el);
    connect();
    whenInSight(el, () => !stopped && term.focus());
    return () => {
      stopped = true;
      clearTimeout(retry);
      ws.close();
      observer.disconnect();
      input.dispose();
      resized.dispose();
      term.dispose();
    };
  }, [client, addr, exists]);

  const bar = "flex h-8 shrink-0 items-center gap-2 border-b px-3 text-[11px] text-muted-foreground";
  const notice = !client.socket ? "Terminals need the layer8 daemon." : error ? "This terminal has been closed." : null;
  if (notice)
    return (
      <div className="flex h-full flex-col">
        {actions && <div className={bar}>{actions}</div>}
        <p className="p-3 text-muted-foreground">{notice}</p>
      </div>
    );
  const f = node?.fields ?? {};
  return (
    <div className="flex h-full flex-col">
      <div className={bar}>
        {actions}
        <span className="truncate font-mono" title={String(f.cwd ?? "")}>
          {String(f.cwd ?? "")}
        </span>
        <span className="flex-1" />
        {f.status === "exited" && <span>exited with code {String(f.exitCode)}</span>}
        <Button variant="ghost" size="icon-xs" title="Close terminal" onClick={() => void run("close")}>
          <X />
        </Button>
      </div>
      <div ref={host} className="min-h-0 flex-1 p-1.5" style={{ background: "var(--background)" }} />
    </div>
  );
}
