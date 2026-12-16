---
title: Plugins
description: Install plugins from a source, update and remove them, connect outside services, and publish your own.
---

A plugin adds panels, sidebar badges, status bar segments and ⌘K commands. Install one from a **source**, a GitHub repository that lists plugins, in **Settings › Plugins**. To write your own, see [Build a panel](build-a-panel.md).

## Install a plugin

1. Open **Settings › Plugins** (⌘,).
2. Enter `crashPopeye/layer8-plugins` and click **Add**.
3. Click **Install** next to a plugin.
4. Press ⌘K and type the plugin's name to open its panel.

![Settings, Plugins section: a source with its plugins and Install buttons](../../../../assets/shots/plugins.png)

That source offers two plugins today:

| Plugin | What it does | Needs |
|---|---|---|
| `linear` | Your open Linear issues and search. Starts a task from an issue, linked to it, with the issue saved as `01-ticket.md` | A Linear sign-in |
| `task-board` | A board of every task and sub-task across projects, in columns by workflow step or status | Nothing |

![The task-board plugin: tasks as cards in columns](../../../../assets/shots/task-board.png)

From the command line, read the plugin's id, then install it:

```sh
layer8 do ui:marketplace add-source source=crashPopeye/layer8-plugins
layer8 get ui:marketplace
layer8 do ui:marketplace install source=crashPopeye/layer8-plugins id=988198b3-0965-4512-b176-2e6cbe8f9357
```

```text
ok ui:marketplace: installed task-board 1.0.1
```

The file is saved as `~/.layer8/plugins/<id>.js`, and the window loads it.

A file you put in that folder yourself is a plugin too. It needs no source. Its id is its file name.

## Update and remove

| You want to | Do this |
|---|---|
| Check for new versions | Click **Refresh** in **Settings › Plugins** |
| Update | Click **Update**. It appears when the listed version differs from yours. Nothing updates by itself |
| Remove a plugin | Click **Remove**. If it has a connection, this also signs out of the service and deletes the credential |
| Remove a source | Click **remove source**. Plugins installed from it stay |
| Remove your own file | Delete it from `~/.layer8/plugins/` |
| See why one failed | Open the **Plugins** panel from ⌘K |

## Connections

A connection is a service that layer8 signs in to for a plugin. The plugin shows a **Connect** button, you approve in your browser, and layer8 keeps the credential in the macOS Keychain.

![Settings, Connections section: GitHub and the services plugins use](../../../../assets/shots/connections.png)

```mermaid
sequenceDiagram
  participant P as Plugin
  participant D as layer8 daemon
  participant K as Keychain
  participant L as api.linear.app
  P->>D: connection().fetch("/graphql", …)
  D->>K: credential, read when the daemon starts
  D->>L: the same request + Authorization: Bearer …
  L-->>D: issues
  D-->>P: issues
```

The plugin never sees the token, because the daemon adds it to the request. If the token is about to expire, layer8 refreshes it first. If the service refuses it, the connection asks you to sign in again.

| State | What you see | What to do |
|---|---|---|
| `disconnected` | Not connected | **Connect** |
| `connecting` | Finish in your browser | Approve in the browser within 10 minutes |
| `connected` | Connected | **Disconnect** deletes the credential and, when the listing has a `revokeUrl`, revokes it |
| `reconnect` | Sign in again | **Reconnect** |

**Settings › Connections** lists every service, where you sign in and which plugins use it. Agents can read that list but can't connect or disconnect anything.

**GitHub** is always there. It is layer8's own connection for pull requests, and it uses your `gh` login. Plugins can't use it: a plugin reaches only the connection in its own listing.

## Publish your own

A source is a repository with a `layer8-plugins.json` at its root.

```text
acme-plugins/
├─ layer8-plugins.json
└─ plugins/
   └─ deploys/index.js
```

```json
{
  "name": "Acme plugins",
  "plugins": [
    {
      "id": "0b9c5f0e-7a44-4a0e-9d0b-3f1f6a2c8e51",
      "name": "deploys",
      "description": "Deploys of the branch you have open",
      "version": "1.0.0",
      "file": "plugins/deploys/index.js",
      "connection": {
        "title": "Acme",
        "api": "https://api.acme.example",
        "oauth": {
          "clientId": "acme-layer8",
          "authorizeUrl": "https://acme.example/oauth/authorize",
          "tokenUrl": "https://api.acme.example/oauth/token",
          "revokeUrl": "https://api.acme.example/oauth/revoke",
          "scopes": "read"
        }
      }
    }
  ]
}
```

| Field | Required | Rule |
|---|---|---|
| `id` | yes | A lowercase UUID. Run `uuidgen \| tr A-Z a-z` once and never change it: the file name, the installed version and the connection depend on it |
| `name` | yes | Lowercase letters, digits and `-` |
| `file` | yes | Path relative to the index, or a URL. Served over https, 1 MB at most |
| `version` | recommended | Any text. **Update** appears when it changes |
| `description` | no | Shown in Settings |
| `connection` | no | Only for a service with a sign-in |
| `connection.title`, `connection.api` | `api` | The service's name, and the base URL of its API |
| `connection.oauth` | `clientId`, `authorizeUrl`, `tokenUrl` | `revokeUrl` and `scopes` are optional |

Every URL in `connection` must start with `https://`. layer8 checks these rules when someone installs the plugin.

Push the repository, then add it as a source. These forms work:

| Source | Reads |
|---|---|
| `acme/acme-plugins` | The default branch |
| `acme/acme-plugins@v2` | A branch or tag |
| `https://acme.example/layer8-plugins.json` | That file |

layer8 downloads without a GitHub sign-in, so a GitHub source must be a public repository.

### Add a sign-in

1. Create an OAuth app with the service. It must be a public client that supports PKCE, because a listing has no place for a client secret.
2. Register the redirect URI `http://127.0.0.1:7979/oauth/callback/<id>`, with your plugin's `id`. The port is layer8's own, 7979 unless you [changed it](../reference/configuration.md).
3. Add the `connection` to the listing.
4. Use it in the plugin:

```js
export default function setup(sdk) {
  const { React, ui } = sdk;
  const h = React.createElement;
  const acme = sdk.connection();

  function Deploys() {
    const { state, title } = acme.use();
    const [deploys, setDeploys] = React.useState([]);
    const [error, setError] = React.useState(null);
    React.useEffect(() => {
      if (state !== "connected") return;
      acme.fetch("/deploys")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${title} answered ${r.status}`))))
        .then(setDeploys, (e) => setError(e.message));
    }, [state]);

    if (state !== "connected")
      return h("div", { className: "p-3" }, h(ui.Button, { size: "sm", onClick: acme.connect }, `Connect ${title}`));
    if (error) return h("p", { className: "p-3 text-bad" }, error);
    return h("div", { className: "grid gap-1 p-3" }, deploys.map((d) => h("p", { key: d.id }, d.name)));
  }

  sdk.registerPanel({ id: "deploys", title: "Deploys", icon: "Rocket", component: Deploys });
}
```

A hand-made file has no listing, so it has no connection. To test a sign-in, install the plugin from a source. A branch works: `acme/acme-plugins@try-sign-in`.

Requests through a connection can send up to 10 MB. layer8 passes on the method, the body and the `Content-Type` and `Accept` headers.

To share with everyone, propose your plugin to [crashPopeye/layer8-plugins](https://github.com/crashPopeye/layer8-plugins/blob/main/CONTRIBUTING.md).

## Security

A plugin is code that runs in the layer8 window. **There is no sandbox.** Install plugins as you would install an editor extension: from people you trust, after a look at the file.

| layer8 does | layer8 doesn't |
|---|---|
| Keep service credentials out of the plugin API | Review the plugins of a source |
| Refuse one plugin's use of another's connection | Limit which layer8 actions a plugin applies |
| Refuse approvals answered by a plugin | Limit which sites a plugin calls with `fetch` |
| Record each action a plugin applies through `sdk.do` under the plugin's id | Isolate plugins from each other or from the window |
| Contain crashes, so an error doesn't take the window down | Update a plugin without your click |

A plugin can start sessions, and sessions can change code. Read what it passes to `sdk.do`.
