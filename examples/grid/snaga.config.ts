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
		columns: {
			description: 'Two to four equal columns. For any other layout use Grid.',
			fields: [
				{
					handle: 'count',
					type: 'select',
					label: 'Columns on a wide screen',
					options: [
						{ value: '2', label: 'Two' },
						{ value: '3', label: 'Three' },
						{ value: '4', label: 'Four' },
					],
					default: '2',
				},
			],
			slots: {
				children: {
					label: 'Columns',
					accepts: ['div', 'link_block'],
					min: 2,
					defaults: [{ component: 'div' }, { component: 'div' }],
				},
			},
			styles: { root: 'Root' },
		},
	},
});
