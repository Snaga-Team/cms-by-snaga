import { formIdPattern } from './form-fields.ts';
import { isMenuUrl } from './menu.ts';

/** `blog/first`: the collection and the key. It stays when the address changes. */
export const entryIdPattern = /^[a-z0-9_-]+\/[a-z0-9-]+$/;
export const entryId = (collection: string, key: string) => `${collection}/${key}`;

/** An entry in a field of type `entries`. */
export interface EntryUse {
	entry: string;
}
/** An account in a field of type `users`. Only the id: names are personal data and stay out of Git. */
export interface UserUse {
	user: string;
}
/** A form in a field of type `forms`, by its id: its handle can change. */
export interface FormUse {
	form: string;
}

/** Reads what it can: an entry file may be edited by hand. */
export function entryIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) =>
		typeof item?.entry === 'string' && entryIdPattern.test(item.entry)
			? [item.entry as string]
			: [],
	);
}
export function userIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) => (typeof item?.user === 'string' ? [item.user as string] : []));
}
export function formIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) =>
		typeof item?.form === 'string' && formIdPattern.test(item.form) ? [item.form as string] : [],
	);
}

/**
 * The collection in a field of type `collection`. A handle alone would look like any other text, and
 * the server has to find it in every edit: a person chooses only what they may see.
 */
export interface CollectionUse {
	entries_of: string;
}
export const collectionPattern = /^[a-z0-9_-]+$/;
export function collectionHandles(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) =>
		typeof item?.entries_of === 'string' && collectionPattern.test(item.entries_of)
			? [item.entries_of as string]
			: [],
	);
}
/** The name of a collection among names of other things, whose ids look different. */
export const collectionName = (handle: string) => `entries_of:${handle}`;

export const linkKinds = [
	'page',
	'entry',
	'term',
	'asset',
	'url',
	'email',
	'phone',
	'anchor',
] as const;
export type LinkKind = (typeof linkKinds)[number];

/**
 * The value of a field of type `link` is a list with one of these, so that files and terms in it are
 * found, replaced and counted the same way as in other fields. Exactly one target is there.
 */
export interface LinkUse {
	entry?: string | undefined;
	term?: string | undefined;
	asset?: string | undefined;
	/** Also `mailto:`, `tel:` and `#part`. */
	url?: string | undefined;
	label?: string | undefined;
	new_tab?: boolean | undefined;
	nofollow?: boolean | undefined;
	sponsored?: boolean | undefined;
}

export const linkIn = (value: unknown): LinkUse | undefined =>
	Array.isArray(value) && typeof value[0] === 'object' && value[0] !== null
		? (value[0] as LinkUse)
		: undefined;

/** Undefined when it has no target yet. */
export function kindOfLink({ entry, term, asset, url }: LinkUse): LinkKind | undefined {
	if (entry !== undefined) return entry.startsWith('pages/') ? 'page' : 'entry';
	if (term !== undefined) return 'term';
	if (asset !== undefined) return 'asset';
	if (url === undefined) return undefined;
	if (/^mailto:/i.test(url)) return 'email';
	if (/^tel:/i.test(url)) return 'phone';
	return url.startsWith('#') ? 'anchor' : 'url';
}

/** Why a browser should not follow the address. Undefined when it is fine. */
export function urlProblem(url: string): string | undefined {
	if (!isMenuUrl(url)) return 'needs a web address, /path, #part, mailto: or tel:';
	if (/^mailto:/i.test(url) && !/^mailto:[^\s@]+@[^\s@]+$/i.test(url)) {
		return 'needs an email address';
	}
	if (/^(tel|mailto):$/i.test(url) || url === '#') return 'has no address';
	return undefined;
}
