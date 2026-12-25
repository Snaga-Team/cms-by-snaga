import type { Field } from './server/blueprints/blueprint-schema.ts';

/**
 * An item of a menu. At most one of the targets is there: without any the item is a section, a
 * heading for the items inside it. The order and the links are the same in all locales. Texts are
 * not here: they are fields named `<id>.label`, so they are translated as any other field.
 */
export interface MenuItem {
	id: string;
	/** `pages/about`: the collection and the key. It stays when the address changes. */
	entry?: string | undefined;
	/** `categories/design`. */
	term?: string | undefined;
	url?: string | undefined;
	/** A group of the newest entries of this collection. */
	collection?: string | undefined;
	/** Only of a group. */
	limit?: number | undefined;
	items?: MenuItem[] | undefined;
}

/** The field of the origin locale that holds the tree. */
export const ITEMS = 'items';
export const MAX_LIMIT = 20;

export const fieldOf = (id: string, name: string) => `${id}.${name}`;
/** `[id, name]`. Undefined for a field that belongs to no item. */
export const partsOf = (handle: string) => {
	const at = handle.indexOf('.');
	return at < 0 ? undefined : ([handle.slice(0, at), handle.slice(at + 1)] as const);
};

/** The tree itself, as a field that only the origin locale has. */
export const treeField: Field = {
	handle: ITEMS,
	label: 'Items',
	required: false,
	localizable: false,
	type: 'unsupported',
	originalType: 'menu',
};
export const UNTITLED = 'Untitled item';
/** Fields of all items. `labelOf` names the item in messages. */
export const fieldsOf = (
	items: readonly MenuItem[],
	itemFields: readonly Field[],
	labelOf: (id: string) => string,
): Field[] =>
	placed(items).flatMap(({ key }) =>
		itemFields.map((field) => ({
			...field,
			handle: fieldOf(key, field.handle),
			label: `${labelOf(key)} · ${field.label}`,
		})),
	);

/** A link that a browser follows without running code. `\` counts as `/` there. */
export const isMenuUrl = (url: string) =>
	/^(https?:\/\/[^\s/\\]|mailto:|tel:|#|\/(?![/\\]))[^\s\\]*$/i.test(url);

export interface PlacedItem {
	key: string;
	item: MenuItem;
	place: { parent: string | undefined; depth: number };
	/** Nothing can be put inside: its entries come from the collection. */
	leaf: boolean;
}

/** In the order on the screen, a parent first. */
export const placed = (items: readonly MenuItem[], parent?: string, depth = 0): PlacedItem[] =>
	items.flatMap((item) => [
		{ key: item.id, item, place: { parent, depth }, leaf: item.collection !== undefined },
		...placed(item.items ?? [], item.id, depth + 1),
	]);

/** Levels that the items take. The entries of a group are one level too. */
export const heightOf = (items: readonly MenuItem[]): number =>
	Math.max(0, ...items.map((item) => 1 + (item.collection ? 1 : heightOf(item.items ?? []))));

const withItems = ({ items: _, ...item }: MenuItem, items: MenuItem[]): MenuItem =>
	items.length > 0 ? { ...item, items } : item;

export const withoutItem = (items: readonly MenuItem[], id: string): MenuItem[] =>
	items
		.filter((item) => item.id !== id)
		.map((item) => withItems(item, withoutItem(item.items ?? [], id)));

/** Under `parent` in front of `before`, or last. */
export function withItem(
	items: readonly MenuItem[],
	added: MenuItem,
	parent?: string,
	before?: string,
): MenuItem[] {
	if (parent !== undefined) {
		return items.map((item) =>
			item.id === parent
				? withItems(item, withItem(item.items ?? [], added, undefined, before))
				: withItems(item, withItem(item.items ?? [], added, parent, before)),
		);
	}
	const at = items.findIndex(({ id }) => id === before);
	return items.toSpliced(at < 0 ? items.length : at, 0, added);
}

/** The same place and the same items inside, another link. */
export const withLink = (items: readonly MenuItem[], next: MenuItem): MenuItem[] =>
	items.map((item) =>
		item.id === next.id
			? withItems(next, item.items ?? [])
			: withItems(item, withLink(item.items ?? [], next)),
	);
