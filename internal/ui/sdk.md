# layer8 plugin SDK

A plugin is one ES module, `<dir>/<id>.js` (`dir` is a field of `ui:plugins`; a source installs it under its listing `id`, a hand-made file's id is its name: letters, digits, `-` and `_`). No build step and no imports: everything comes from the `sdk` argument. The window loads every plugin at start and reloads one as soon as its file changes.

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;

  function Hello() {
    const app = sdk.useNode("app", 2);
    const projects = (app?.children ?? []).filter((c) => c.kind === "project");
    return h(ui.ScrollArea, { className: "h-full p-2" },
      projects.map((p) => h(ui.Button, { key: p.addr, variant: "ghost", onClick: () => sdk.focus(p.addr) }, p.title)));
  }

  sdk.registerPanel({ id: "hello", title: "Hello", icon: "Hand", component: Hello, defaultPosition: "right" });
  sdk.registerCommand({ id: "hello.open", title: "Open the Hello panel", run: () => sdk.openPanel("hello") });
}
```

## sdk

| Member | What it is |
|---|---|
| `id` | The plugin's id: its listing `id` when a source installed it, its file name otherwise |
| `name` | The plugin's display name: its listing `name`, or its file name |
| `React` | The window's React 19. Use `React.createElement` (JSX needs a build step) and hooks such as `React.useState` |
| `ui` | shadcn components: `Button` (`variant`: default, outline, secondary, ghost, destructive, link; `size`: default, sm, xs, icon, icon-sm), `Input`, `Textarea`, `Select` (`value`, `onValueChange`, `options`: strings or `[value, label]` pairs, `placeholder`), `NativeSelect` (same picker, `<option>` children and `onChange`), `Badge`, `Card`, `ScrollArea`, `Dialog`, `DialogContent`, `DialogTitle`, `DialogDescription` |
| `icons` | Every lucide icon component by name, e.g. `icons.GitPullRequest` |
| `get(addr, depth = 1)` | Reads a node: `Promise<Node>` |
| `watch(addr, depth, onNode)` | Calls `onNode(node)` now and whenever the node changes; returns the function that stops watching |
| `useNode(addr, depth = 1)` | React hook: the node, or `null` while it loads or when it fails, re-rendered on change |
| `do(ops)` | Runs actions: `ops` is `[{target, action, args?}]`, returns `Promise<[{ok, addr, message?, data?}]>`. Recorded as actor `plugin:<id>` |
| `focus(addr, task?)` / `useFocus()` | Goes to a node: opens the task's tab, showing the session, artifact or terminal inside it; focuses anything else (pass a session's task with it) / React hook returning the focused address |
| `registerPanel({id, title, icon?, component, defaultPosition?, areas?})` | Adds a panel the workspace opens as a tab. `icon` is a lucide name or component; `defaultPosition` is `right` (default) or `right-bottom` to open it in the right column, `center` or `left` to open it in the center; `areas` lists the areas it may sit in, `"center"` and `"right"`, any when absent: an opener, a menu or a drag that would put it elsewhere uses the first allowed area instead |
| `registerCommand({id, title, group?, run})` | Adds a ⌘K command |
| `registerSegment({id, title, component})` | Adds a status bar segment, saved as `<plugin>:<id>`. It starts hidden; the user shows it in Settings › Status bar. `component` renders `null` when it has nothing to show |
| `registerBadge({id, title, on, component})` | Adds a badge to the right of every sidebar row of kind `on` (`task` or `session`), after the built-in ones such as the task's PR. `component` receives `{addr}` and renders `null` when it has nothing to show; call `e.stopPropagation()` in its click handlers so the row isn't opened too |
| `openPanel(id)` | Shows a panel |
| `openUrl(url)` | Opens an https link in the default browser |
| `notify(text, level = "info")` | Shows a toast; `level` is info, success, warning or error |
| `theme.mode()` / `theme.token(name)` | The current colour scheme (`dark` or `light`) / the current value of a CSS token such as `primary` |
| `connection()` | Returns the plugin's own connection, the one its listing declares (see Connections below), as `{fetch(path, init?), use(), connect()}`. Call it in `setup`; any argument is ignored, so a plugin can never reach another plugin's connection. `fetch` calls the service's API through layer8, which adds the credential: `path` is relative to the API, such as `/graphql`. `use()` is a React hook returning `{state, account?, title, host}` (`host` is where the user signs in), `state` being `disconnected`, `connecting`, `connected` or `reconnect`. `connect()` opens the browser sign-in |

`Node` is `{addr, kind, title, fields, children: [{addr, kind, title, status?, children?}], actions: [{name, help, args}]}`, the same JSON as `layer8://` resources. With depth 2, `app` lists projects with their tasks; a `task` node has `branch`, `status`, `pr` (`{number, title, head, url, state, checks…}` once opened), `prs` (the sub-tasks' pull requests, `[{addr, title, pr}]`), `linkedPrs` (other pull requests opened by its sessions, same shape), `link` (`{url, label}`, set with the task's `set-link` action), `shortcuts` (`[{label, url?, panel?}]` pinned with `add-shortcut`) and `worktree` fields.

## Connections

A plugin never holds a token. Its listing in `layer8-plugins.json` declares the service, and layer8 signs the user in to it as `connection:<id>`:

```json
{"id": "<a UUID you choose once and never change>", "name": "issues", "version": "1.0.0", "file": "plugins/issues.js",
 "connection": {"title": "Acme", "api": "https://api.acme.example",
  "oauth": {"clientId": "<public client id>", "authorizeUrl": "https://acme.example/oauth/authorize",
   "tokenUrl": "https://api.acme.example/oauth/token", "revokeUrl": "https://api.acme.example/oauth/revoke", "scopes": "read"}}}
```

`id` is required and is the plugin's identity; `name` is only a label. Every URL must be `https://`. Register `http://127.0.0.1:<port>/oauth/callback/<id>` as the redirect URI of the OAuth app (PKCE, no secret). Hand-made plugins without a listing get no connection.

The plugin asks layer8 to call the service, and shows a sign-in button until the user has connected it:

```js
const acme = sdk.connection();
function Issues() {
  const { state, title, host } = acme.use();
  const [issues, setIssues] = React.useState(null);
  React.useEffect(() => {
    if (state !== "connected") return;
    acme.fetch("/issues").then((r) => r.json()).then(setIssues);
  }, [state]);
  if (state !== "connected") return h(ui.Button, { onClick: acme.connect }, `${state === "reconnect" ? "Reconnect" : "Connect"} ${title} (${host})`);
  return h("ul", null, (issues ?? []).map((i) => h("li", { key: i.id }, i.title)));
}
```

A call while the service is not connected answers 409 with `{"error", "state"}`. Settings › Connections lists each service, where the user signs in, its account and the plugins that use it.

## Styling

Use Tailwind classes with the theme tokens (`bg-card`, `text-muted-foreground`, `border`, `text-primary`, `text-ok`, `text-wait`, `text-bad`), never hard-coded colours, so the panel follows the user's theme. Fill the panel with `h-full`.

## Errors

A plugin that throws while loading, or a panel that throws while rendering, shows an error card in its place; a status bar segment that throws shows ⚠ in the bar, its error in the tooltip. The rest of the window keeps working. The `plugins` field of `ui:plugins` gives each plugin's `status` (`pending`, `loaded` or `failed`), its `error`, and the `panels` and `commands` it registered. Plugins register panels, ⌘K commands, status bar segments and sidebar badges only; they cannot add node actions.
