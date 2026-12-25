import { linkIn } from './relations.ts';

/** What search engines may do with a page. */
export interface Visibility {
	index: boolean;
	follow: boolean;
	image_index: boolean;
	snippets: boolean;
	image_preview: ImagePreview;
}
/** How large a picture next to a result can be. The last one is used until people choose. */
export const imagePreviews = ['none', 'standard', 'large'] as const;
export type ImagePreview = (typeof imagePreviews)[number];

/** Parts of the settings that the environment decides while it is locked. */
export const visibilitySettings = [
	'index',
	'follow',
	'image_index',
	'snippets',
	'image_preview',
] as const satisfies readonly (keyof Visibility)[];
/** All parts of the settings on the tab Indexing. They have a right of their own. */
export const indexSettings = [
	...visibilitySettings,
	'hreflang',
	'default_locale',
	'hreflang_exclude',
	'sitemap',
	'sitemap_exclude',
	'robots',
] as const;
export const isIndexSetting = (name: string): name is (typeof indexSettings)[number] =>
	(indexSettings as readonly string[]).includes(name);
/** For `default_locale`: no version is for the other languages. */
export const NO_DEFAULT = 'none';

/** The section of an entry with its canonical URL and visibility. */
export const ADVANCED = '@advanced';
/**
 * Fields of an entry in that section. An empty switch is on. Only a translation says `true`: its
 * origin is closed then, and it is not.
 */
export const indexHandles = ['canonical', 'seo_index', 'seo_follow'] as const;
export const isIndexField = (handle: string) =>
	(indexHandles as readonly string[]).includes(handle);

/** For the metatag `robots`, and for the header `X-Robots-Tag`. */
export const robotsContent = (visibility: Visibility): string =>
	[
		visibility.index ? 'index' : 'noindex',
		visibility.follow ? 'follow' : 'nofollow',
		...(visibility.index
			? [
					!visibility.image_index && 'noimageindex',
					!visibility.snippets && 'nosnippet',
					`max-image-preview:${visibility.image_preview}`,
				]
			: []),
	]
		.filter(Boolean)
		.join(', ');
/** While the environment is locked. */
export const CLOSED = 'noindex, nofollow';

export type Canonical = { entry: string } | { url: string };
/** What people chose instead of the address of the page. A link to the page itself says the same as none. */
export function canonicalIn(value: unknown): Canonical | undefined {
	const { entry, url } = linkIn(value) ?? {};
	return entry !== undefined ? { entry } : url !== undefined ? { url } : undefined;
}
export function canonicalProblem(url: string): string | undefined {
	const parsed = /^https?:\/\/[^/\s]/i.test(url) ? URL.parse(url) : null;
	if (!parsed || /\s/.test(url)) return 'Enter an absolute URL including https://';
	if (parsed.username || parsed.password) return 'Remove the name and the password from the URL';
	return parsed.hash || url.endsWith('#') ? 'Remove the part after #' : undefined;
}
