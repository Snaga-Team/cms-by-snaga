import { defineConfig } from '@snaga/cms';

export default defineConfig({
	name: 'My site',
	/** The first one is the original, the others are translated from it. */
	sites: [
		{ locale: 'en', prefix: '' },
		{ locale: 'de', prefix: '/de' },
	],
	/** What designers can use and change in the CMS. The site has it as `var(--snaga-ink)`. */
	theme: {
		variables: {
			ink: { group: 'colors', value: '#1c1c1a', dark: '#f4f4f0' },
			paper: { group: 'colors', value: '#ffffff', dark: '#1c1c1a' },
			gap: { group: 'spacing', value: '16px' },
		},
	},
	components: {
		card: {
			description:
				'A picture, a title and a short text that lead to a page. Put cards into a Grid.',
			examples: [
				{
					label: 'Without a picture',
					props: {
						title: 'About us',
						text: 'Who we are and how we work.',
						link: [{ url: '/about' }],
					},
				},
			],
			fields: [
				{ handle: 'title', type: 'text', required: true },
				{ handle: 'text', type: 'textarea', max_length: 200 },
				{ handle: 'image', type: 'assets', container: 'images', max: 1 },
				{ handle: 'link', type: 'link' },
				{
					handle: 'level',
					type: 'select',
					label: 'Heading level',
					options: [
						{ value: '2', label: 'Heading 2' },
						{ value: '3', label: 'Heading 3' },
					],
					default: '2',
				},
			],
			styles: { root: 'Root', title: 'Title' },
		},
	},
});
