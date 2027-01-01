import { assetIdPattern } from '../../asset-types.ts';
import { imageOf, type RichTextNode } from '../../rich-text.ts';
import { collectionHandles, entryIds, formIds } from '../../relations.ts';
import { termIds } from '../../taxonomy.ts';

/** The file of a picture in a formatted text. */
function pictureOf(value: unknown): string[] | undefined {
	const image = imageOf(value as RichTextNode);
	return image && [image.asset];
}

/** How a list in a field names other things. */
const kinds = {
	asset: (value: unknown) => [
		...((Array.isArray(value) ? undefined : pictureOf(value)) ?? []),
		...(Array.isArray(value) ? value : []).flatMap((item) =>
			typeof item?.asset === 'string' && assetIdPattern.test(item.asset)
				? [item.asset as string]
				: [],
		),
	],
	term: termIds,
	entry: entryIds,
	/** A place where a form stands, by the id of the form. */
	form: formIds,
	entries_of: collectionHandles,
};

type Kind = keyof typeof kinds;

function idsIn(kind: Kind, data: unknown, found = new Set<string>()): Set<string> {
	if (typeof data !== 'object' || data === null) return found;
	for (const id of kinds[kind](data)) found.add(id);
	for (const value of Object.values(data)) idsIn(kind, value, found);
	return found;
}

/** Files that data refers to, in fields of any depth, also in those the blueprint does not have. */
export const assetIdsIn = (data: unknown) => idsIn('asset', data);

export const termIdsIn = (data: unknown) => idsIn('term', data);

export const entryIdsIn = (data: unknown) => idsIn('entry', data);

export const formIdsIn = (data: unknown) => idsIn('form', data);

/** Collections that lists of entries show. */
export const collectionsIn = (data: unknown) => idsIn('entries_of', data);

/** A crop was made for the former picture. */
function swapped({ crop: _, ...item }: Record<string, unknown>, kind: Kind, to: string) {
	return { ...item, [kind]: to };
}

/** The same data with another file or term. The text written for the place stays. */
export function swapReference(kind: Kind, data: unknown, from: string, to: string): unknown {
	if (typeof data !== 'object' || data === null) return data;
	if (!Array.isArray(data)) {
		if (kind === 'asset' && pictureOf(data)?.[0] === from) {
			const { attrs } = data as RichTextNode;
			return { ...data, attrs: { ...attrs, asset: to } };
		}
		return Object.fromEntries(
			Object.entries(data).map(([key, value]) => [key, swapReference(kind, value, from, to)]),
		);
	}
	const idOf = (item: unknown) => kinds[kind]([item])[0];
	// A list names a thing once. An item of a menu stays: it has a label and items of its own.
	const has = data.some((item) => idOf(item) === to && !item.id);
	return data
		.filter((item) => !has || idOf(item) !== from)
		.map((item) =>
			idOf(item) === from ? swapped(item, kind, to) : swapReference(kind, item, from, to),
		);
}
