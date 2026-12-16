import { readFileSync, writeFileSync } from 'node:fs';

const sdk = readFileSync(new URL('../../internal/ui/sdk.md', import.meta.url), 'utf8');
const frontmatter = `---
title: Plugin SDK
description: The sdk object a panel plugin receives, its members, styling rules and error handling.
editUrl: https://github.com/crashPopeye/layer8/edit/main/internal/ui/sdk.md
---

The same text \`layer8 get ui:plugins\` prints, from \`internal/ui/sdk.md\`. To write your first plugin, see [Build a panel](../guides/build-a-panel.md). To install or publish one, see [Plugins](../guides/plugins.md).
`;
writeFileSync(
	new URL('../src/content/docs/docs/reference/plugin-sdk.md', import.meta.url),
	frontmatter + sdk.replace(/^# .*\n/, ''),
);
