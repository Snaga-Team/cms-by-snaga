/** Words and addresses of what `global-changes.ts` on the server treats alike. */
export const setKinds = {
	globals: {
		section: 'Globals',
		title: 'Global set' as const,
		thing: 'global set',
		things: 'global sets',
		/** After `this` or `Delete`. */
		short: 'set',
		publish: (title: string) => `Publish changes to ${title}?`,
		nothingLive: 'Nothing in this set is on the site.',
		gone: 'The site stops showing these values',
		/** After the number of pages. */
		fallback: 'fall back to the text written in the code of the site',
	},
	navigation: {
		section: 'Navigation',
		title: 'Menu' as const,
		thing: 'menu',
		things: 'menus',
		short: 'menu',
		publish: (title: string) => `Publish ${title} menu?`,
		nothingLive: 'This menu is not on the site.',
		gone: 'The place of the menu stays empty',
		fallback: 'can lose their links',
	},
};
export type SetArea = keyof typeof setKinds;
