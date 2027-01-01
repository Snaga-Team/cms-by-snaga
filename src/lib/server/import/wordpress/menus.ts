import { slugify } from '../../../slug.ts';
import { addressHash, isOnSite } from '../address-keys.ts';
import { plainText } from './old-entries.ts';
import type { WxrItem } from './wxr-read.ts';

/** An item of a menu of WordPress, as it becomes here before the entries exist. */
export interface PlannedItem {
	/** Unique in the menu, and short enough for an id here. */
	id: string;
	label: string;
	/** Hashes of the addresses that the item points to. An entry of the import has one of them. */
	hashes: string[];
	/** The term here that it points to. */
	term?: string | undefined;
	/** The old address: kept when nothing here has it. Without it the item is only a heading. */
	url: string | undefined;
	/** The address is on the old site, so keeping it is worth a word. */
	isOld: boolean;
	children: PlannedItem[];
}
export interface MenuPlan {
	/** Its name in WordPress, and the handle it asks for here. */
	slug: string;
	title: string;
	items: PlannedItem[];
}

const MAX_DEPTH = 5;
const LOOP_LIMIT = 1000;

/** What the lines of a menu point to on the old site. */
export interface MenuSource {
	/** Address of the old site. */
	site: string;
	/** Titles of the entries by their id. A line without a name of its own is shown with it. */
	titles: ReadonlyMap<string, string>;
	/** Terms by `<taxonomy>/<id>`. `here`: the same term in the CMS, when it moves. */
	terms: ReadonlyMap<string, { name: string; here: string | undefined }>;
}

const metaOf = (item: WxrItem, key: string) =>
	item.meta.find((one) => one.key === key)?.value.trim() ?? '';

/** The item as it is kept. Without any address it is a heading for the items inside it. */
function planItem(
	item: WxrItem,
	{ site, titles, terms }: MenuSource,
): Omit<PlannedItem, 'children'> {
	const type = metaOf(item, '_menu_item_type');
	const kind = metaOf(item, '_menu_item_object');
	const object = metaOf(item, '_menu_item_object_id');
	const link = metaOf(item, '_menu_item_url');
	const onSite = (address: string) =>
		URL.canParse(address, site) ? new URL(address, site).href : undefined;
	const id = `wp-${item.id}`;
	const own = plainText(item.title);
	const planned = (url: string | undefined, name?: string) => ({
		id,
		label: own || name || url || 'Untitled',
		hashes: [] as string[],
		url,
		isOld: url !== undefined && isOnSite(url, site),
	});
	if (type === 'post_type' && object) {
		// The address of an entry is the same in a link and here: by the id it had in WordPress.
		const address = onSite(`/?p=${object}`);
		const hash = address && addressHash(address);
		return { ...planned(link || address, titles.get(object)), hashes: hash ? [hash] : [] };
	}
	if (type === 'taxonomy' && object) {
		const term = terms.get(`${kind}/${object}`);
		const address = kind === 'category' ? onSite(`/?cat=${object}`) : undefined;
		return { ...planned(link || address, term?.name ?? kind), term: term?.here };
	}
	if (type === 'post_type_archive' && kind) {
		return planned(link || onSite(`/?${new URLSearchParams({ post_type: kind })}`), kind);
	}
	if (!link || link === '#') return planned(undefined);
	const address = onSite(link);
	// An address with a place on the page gets its new page after the menu is made.
	const hash = address && !new URL(address).hash ? addressHash(address) : undefined;
	return { ...planned(link), hashes: hash ? [hash] : [] };
}

/** `main-menu` is the usual name in WordPress, and a handle here has no hyphens. */
function handleFrom(slug: string): string {
	const handle = slugify(slug).replaceAll('-', '_');
	return /^[a-z]/.test(handle) ? handle : `menu_${handle}`.replace(/_$/, '');
}

/** The menus of the export, each as a tree in the order that people gave it. */
export function menusOf(items: readonly WxrItem[], source: MenuSource): MenuPlan[] {
	const menus = new Map<string, { title: string; items: WxrItem[] }>();
	for (const item of items) {
		if (item.type !== 'nav_menu_item' || item.status !== 'publish') continue;
		const menu = item.terms.find(({ taxonomy }) => taxonomy === 'nav_menu');
		if (!menu) continue;
		const list = menus.get(menu.slug) ?? { title: plainText(menu.name), items: [] };
		list.items.push(item);
		menus.set(menu.slug, list);
	}
	return [...menus].map(([slug, { title, items: found }]) => {
		const own = found.toSorted((a, b) => a.order - b.order);
		const ids = new Set(own.map(({ id }) => id));
		const above = (item: WxrItem) => {
			const parent = metaOf(item, '_menu_item_menu_item_parent');
			// The line above can be deleted in WordPress, and then its lines are at the top.
			return ids.has(parent) ? parent : '0';
		};
		let steps = 0;
		const under = (parent: string, depth: number): PlannedItem[] =>
			own.flatMap((item) => {
				if (above(item) !== parent) return [];
				if (++steps > LOOP_LIMIT) return [];
				const planned = planItem(item, source);
				const children = under(item.id, depth + 1);
				// Deeper ones do not fit here, so they stand next to the last that does.
				return depth < MAX_DEPTH
					? [{ ...planned, children }]
					: [{ ...planned, children: [] }, ...children];
			});
		return { slug: handleFrom(slug), title: title || slug, items: under('0', 1) };
	});
}

/** How many items the menu has, at all levels. */
export const sizeOf = (items: readonly PlannedItem[]): number =>
	items.reduce((sum, item) => sum + 1 + sizeOf(item.children), 0);

/** How many levels the menu has. */
export const depthOf = (items: readonly PlannedItem[]): number =>
	items.reduce((deepest, item) => Math.max(deepest, 1 + depthOf(item.children)), 0);
