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
		post_card: {
			description: 'A post in a Collection List. Bind its values to the fields of the entry.',
			fields: [
				{ handle: 'title', type: 'text', required: true },
				{ handle: 'link', type: 'link' },
				{ handle: 'date', type: 'date' },
				{ handle: 'text', type: 'textarea' },
			],
			styles: { root: 'Root', title: 'Title' },
		},
	},
});
