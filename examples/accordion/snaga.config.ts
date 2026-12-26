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
		accordion: {
			description: 'Questions with answers that open one by one.',
			fields: [{ handle: 'single', type: 'toggle', label: 'Only one open at a time' }],
			slots: {
				children: {
					label: 'Items',
					accepts: ['accordion_item'],
					// A new accordion starts with these.
					defaults: [
						{ component: 'accordion_item', props: { title: 'First question', open: true } },
						{ component: 'accordion_item', props: { title: 'Second question' } },
					],
				},
			},
			styles: { root: 'Root' },
		},
		accordion_item: {
			// It is nothing on its own, so the editor offers it only inside an accordion.
			parents: ['accordion'],
			fields: [
				{ handle: 'title', type: 'text', required: true, default: 'New question' },
				{ handle: 'open', type: 'toggle', label: 'Open at the start' },
			],
			slots: {
				children: {
					label: 'Answer',
					defaults: [{ component: 'paragraph', props: { text: 'The answer.' } }],
				},
			},
			styles: { root: 'Root', title: 'Title', content: 'Content' },
		},
	},
});
