/** `categories/design`: the taxonomy and the key of the term. It stays when the slug changes. */
export const termIdPattern = /^[a-z0-9_-]+\/[a-z0-9-]+$/;
export const termId = (taxonomy: string, key: string) => `${taxonomy}/${key}`;

/** A term in a field of type `taxonomy`. */
export interface TermUse {
	term: string;
}

/** Reads what it can: an entry file may be edited by hand. */
export function termIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return value.flatMap((item) =>
		typeof item?.term === 'string' && termIdPattern.test(item.term) ? [item.term as string] : [],
	);
}

/** Text by locale. */
export type Texts = Record<string, string>;

/** An empty translation takes the text of the origin locale. */
export const textIn = (texts: Texts | undefined, locale: string, origin: string): string =>
	texts?.[locale] || texts?.[origin] || '';
