import type { LiveEntry } from '../content/live-entries.ts';
import type { SiteTermPage } from '../taxonomies/public-terms.ts';
import type { SeoOwner } from './seo-types.ts';

/** A page of an entry or of a term. `address` is not needed: a new one may have none. */
export type SeoSubject =
	| LiveEntry
	| (Pick<SiteTermPage, 'taxonomy' | 'title' | 'texts' | 'locale'> &
			Partial<Pick<SiteTermPage, 'address'>>);

export const ownerOf = (page: SeoSubject): SeoOwner =>
	'taxonomy' in page
		? { kind: 'taxonomies', handle: page.taxonomy }
		: { kind: 'collections', handle: page.collection };
export const isSameOwner = (a: SeoOwner, b: SeoOwner) => a.kind === b.kind && a.handle === b.handle;
