import { readFileSync, writeFileSync } from 'node:fs';

const sdk = readFileSync(new URL('../../internal/ui/sdk.md', import.meta.url), 'utf8');
const frontmatter = `---
title: Plugin SDK
description: The sdk object a panel plugin receives, its members, styling rules and error handling.
editUrl: https://github.com/crashPopeye/layer8/edit/main/internal/ui/sdk.md
---

The same text \`layer8 get ui:plugins\` prints, from \`internal/ui/sdk.md\`. See [Plugins](../../guides/panels.md#plugins) for where plugin files go.
`;
writeFileSync(
	new URL('../src/content/docs/docs/reference/plugin-sdk.md', import.meta.url),
	frontmatter + sdk.replace(/^# .*\n/, ''),
);
