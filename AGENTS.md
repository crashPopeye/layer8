# layer8

## Commits and pull requests

Use [Conventional Commits](https://www.conventionalcommits.org/) for every commit message and every pull request title:

```
<type>(<optional scope>)!: <imperative summary, lower case, no trailing period>
```

- `type` is one of `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`, `style`, `revert`.
- `scope` names the area touched, such as `connections`, `app`, `tauri`, `mcp`, `site`, `plugin`.
- `!` marks a breaking change; explain it in a `BREAKING CHANGE:` footer.
- Keep the summary under 70 characters; the body says what changed and why.

Pull requests are squash-merged with their title as the commit message, so CI checks the title.

Examples: `feat(connections): style the OAuth callback page`, `fix(app): keep the sidebar width after a reload`, `ci: check pull request titles`.
