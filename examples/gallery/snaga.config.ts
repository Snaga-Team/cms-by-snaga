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
		gallery: {
			description: 'Pictures in even cells. For one picture use Image.',
			fields: [
				{
					handle: 'images',
					type: 'assets',
					container: 'images',
					required: true,
					min: 2,
					max: 12,
				},
			],
			styles: { root: 'Root', image: 'Image' },
		},
	},
});
