/** Pages are a collection with a tree. It has its own section and its own right in a role. */
export const PAGES = 'pages';

/**
 * Global sets stand next to collections where things refer to files and terms. The key is the handle
 * of the set. No collection can have this name.
 */
export const GLOBALS = '@globals';
/** The same for menus. */
export const MENUS = '@navigation';
/** The same for templates, whose locale is the handle of a variant. */
export const TEMPLATES = '@templates';

/** The same for shared sections. */
export const SECTIONS = '@sections';

/**
 * The settings of SEO. The key is `settings`, `social`, or the owner of the pages such as
 * `collections/blog`: each is a screen and a right of its own.
 */
export const SEO = '@seo';
/** The section Settings. The key is the tab. */
export const SETTINGS = '@settings';

/** Shared styles. The key is the handle of a variable: only a font names files. */
export const THEME = '@theme';

/** Path after `/admin/` of the list, or of one entry. */
export const adminPath = (collection: string, key?: string) =>
	collection === THEME
		? 'theme'
		: collection === SETTINGS
			? `settings${key ? `/${key}` : ''}`
			: collection === SEO
				? key && key !== 'settings'
					? `seo/${key}`
					: 'seo'
				: ([GLOBALS, MENUS, TEMPLATES, SECTIONS].includes(collection)
						? collection.slice(1)
						: collection === PAGES
							? PAGES
							: `collections/${collection}`) + (key ? `/${key}` : '');

/** What people call an entry of the collection. */
export const thingOf = (collection: string) => (collection === PAGES ? 'page' : 'entry');
export const thingsOf = (collection: string) => (collection === PAGES ? 'pages' : 'entries');
