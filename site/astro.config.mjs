import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import mermaid from 'astro-mermaid';
import relativeLinks from 'astro-rehype-relative-markdown-links';

const repo = 'https://github.com/crashPopeye/layer8';

export default defineConfig({
	site: 'https://crashpopeye.github.io',
	base: '/layer8',
	trailingSlash: 'always',
	markdown: {
		rehypePlugins: [
			[relativeLinks, { contentPath: 'src/content/docs', collectionBase: false, base: '/layer8', trailingSlash: 'always' }],
		],
	},
	integrations: [
		mermaid({ autoTheme: true }),
		starlight({
			title: 'layer8',
			description: 'The missing layer between your agents and you.',
			logo: { dark: './src/assets/mark-dark.svg', light: './src/assets/mark-light.svg', alt: 'layer8' },
			favicon: '/favicon.svg',
			head: [
				{ tag: 'link', attrs: { rel: 'icon', href: '/layer8/favicon-32.png', sizes: '32x32' } },
				{ tag: 'link', attrs: { rel: 'apple-touch-icon', href: '/layer8/apple-touch-icon.png' } },
			],
			social: [{ icon: 'github', label: 'GitHub', href: repo }],
			editLink: { baseUrl: `${repo}/edit/main/site/` },
			customCss: ['./src/styles/docs.css'],
			sidebar: [
				{ label: 'Start here', items: ['docs', 'docs/start/install', 'docs/start/quick-start'] },
				'docs/concepts',
				{ label: 'Guides', items: ['docs/guides/workflows', 'docs/guides/panels', 'docs/guides/contributing'] },
				{
					label: 'Reference',
					items: ['docs/reference/cli', 'docs/reference/configuration', 'docs/reference/plugin-sdk'],
				},
			],
		}),
	],
});
