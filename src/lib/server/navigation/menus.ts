import { z } from 'zod';
import { PAGES } from '../../admin-path.ts';
import {
	fieldOf,
	fieldsOf,
	isMenuUrl,
	ITEMS,
	MAX_LIMIT,
	partsOf,
	placed,
	treeField,
	UNTITLED,
	type MenuItem,
	type PlacedItem,
} from '../../menu.ts';
import { termIdPattern } from '../../taxonomy.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { readMenuBlueprint } from '../blueprints/blueprint-read.ts';
import { type Field } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../../field-types.ts';
import { listCollections } from '../storage/collections.ts';
import { listShownEntries, originOf, titleOf } from '../content/entry-files.ts';
import type { EntryData, Project } from '../content/entry-types.ts';
import { listLiveEntries, type LiveValues } from '../content/live-entries.ts';
import { readAddresses } from '../content/addresses.ts';
import { readOrSkip, readPublic } from '../storage/files.ts';
import {
	dataOf,
	listVersions,
	visitedOf,
	readSet,
	shownIn,
	type SetKind,
} from '../globals/globals.ts';
import type { SetChange } from '../globals/global-impact-types.ts';
import {
	idOf,
	listTaxonomies,
	listTerms,
	nameOf,
	readTermPages,
	termAddress,
} from '../taxonomies/taxonomies.ts';
import type { MenuSource, MenuTarget } from './menus-types.ts';

const itemSchema: z.ZodType<MenuItem> = z
	.strictObject({
		id: z.string().regex(/^[a-z0-9-]{1,40}$/),
		entry: z
			.string()
			.regex(/^[a-z0-9_-]+\/[a-z0-9-]+$/)
			.optional(),
		term: z.string().regex(termIdPattern).optional(),
		url: z.string().max(2000).optional(),
		collection: z
			.string()
			.regex(/^[a-z0-9_-]+$/)
			.optional(),
		limit: z.number().int().min(1).max(MAX_LIMIT).optional(),
		items: z.lazy(() => z.array(itemSchema)).optional(),
	})
	.refine(
		({ entry, term, url, collection }) =>
			[entry, term, url, collection].filter((target) => target !== undefined).length <= 1,
		'An item has one link',
	)
	.refine(({ collection, limit }) => (limit === undefined) === (collection === undefined))
	.refine(({ collection, items }) => !collection || !items?.length, 'A group fills itself');
const treeSchema = z.array(itemSchema).refine((items) => {
	const ids = placed(items).map(({ key }) => key);
	return new Set(ids).size === ids.length;
}, 'Two items have the same id');

export const BROKEN_ITEMS = 'The items of the menu are broken';

/** The tree of the menu. A broken one throws, as a file with a syntax error does. */
export function itemsOf(data: EntryData): MenuItem[] {
	const value = Object.hasOwn(data, ITEMS) ? data[ITEMS] : undefined;
	const result = treeSchema.safeParse(value ?? []);
	if (!result.success) throw new Error(`Invalid menu items\n${z.prettifyError(result.error)}`);
	return result.data;
}

const textOf = (data: EntryData, id: string, name: string) => {
	const value = data[fieldOf(id, name)];
	return typeof value === 'string' ? value : '';
};
const labelIn = (data: EntryData, id: string) => textOf(data, id, 'label') || UNTITLED;

/**
 * A menu as a set of values: the tree, and for each item the fields of the blueprint under the name
 * `<id>.<field>`. So a text of an item is a field like any other, and the tree is one that only the
 * origin locale has.
 */
async function readFields(root: string, handle: string, data: EntryData[]) {
	const { title, itemFields } = await readMenuBlueprint(root, handle);
	const fields = new Map<string, Field>();
	for (const values of data) {
		// The tree is in the origin, so its own label comes first.
		const labelOf = (id: string) =>
			[values, ...data].map((other) => textOf(other, id, 'label')).find(Boolean) ?? UNTITLED;
		// What a request sends is not checked yet: `check` tells what is wrong with it.
		const items = treeSchema.safeParse(values[ITEMS] ?? []).data ?? [];
		for (const field of fieldsOf(items, itemFields, labelOf)) {
			if (!fields.has(field.handle)) fields.set(field.handle, field);
		}
	}
	// Left in a translation after the item was removed: it counts for nothing.
	for (const name of data.flatMap(Object.keys)) {
		if (partsOf(name) && !fields.has(name)) {
			fields.set(name, { ...treeField, handle: name, label: name });
		}
	}
	return { title, fields: [treeField, ...fields.values()] };
}

async function check(root: string, handle: string, data: EntryData): Promise<FieldError[]> {
	const value = Object.hasOwn(data, ITEMS) ? data[ITEMS] : undefined;
	const parsed = treeSchema.safeParse(value ?? []);
	if (!parsed.success) return [{ handle: ITEMS, message: BROKEN_ITEMS }];
	const { maxDepth } = await readMenuBlueprint(root, handle);
	return placed(parsed.data).flatMap(({ key, item, place }) => {
		const name = labelIn(data, key);
		if (item.url !== undefined && !isMenuUrl(item.url)) {
			const message = `${name}: use a web address, /path, #part, mailto: or tel:`;
			return [{ handle: fieldOf(key, 'link'), message }];
		}
		// The nested ones say it for themselves, but nobody sees the entries of a group.
		const deepest = place.depth + (item.collection ? 2 : 1);
		if (deepest <= maxDepth) return [];
		const what = item.collection ? 'the entries of this group are' : 'it is';
		const message = `${name}: ${what} at level ${deepest}, and this menu has ${maxDepth}`;
		return [{ handle: fieldOf(key, 'link'), message }];
	});
}

/** What the person may see of what the site has in this locale. */
export async function listTargets(
	project: Project,
	access: Access,
	locale: string,
): Promise<{ targets: MenuTarget[]; sources: MenuSource[] }> {
	const { root, config } = project;
	const origin = originOf(project);
	const targets: MenuTarget[] = [];
	const sources: MenuSource[] = [];
	const live = new Map(
		(await listLiveEntries(project))
			.filter(({ entry }) => entry.locale === locale)
			.map(({ entry, address }) => [`${entry.collection}/${entry.key}`, address]),
	);
	for (const collection of await listCollections(root)) {
		const { handle, title, route } = collection;
		const isVisible = (at: string) => can(access, 'view', handle, at);
		if (!route || !config.sites.some((site) => isVisible(site.locale))) continue;
		if (handle !== PAGES) sources.push({ handle, title });
		const all = await listShownEntries(root, handle);
		const { planned } = await readAddresses(project, collection, undefined, all, readOrSkip);
		const visible = Map.groupBy(
			all.filter((entry) => isVisible(entry.locale)),
			({ key }) => key,
		);
		for (const [key, entries] of visible) {
			const entry =
				entries.find((own) => own.locale === locale) ??
				entries.find((own) => own.locale === origin) ??
				entries[0]!;
			const id = `${handle}/${key}`;
			const slug = (entry.draft ?? entry.live)!.data.slug;
			targets.push({
				id,
				kind: handle === PAGES ? 'page' : 'entry',
				group: title,
				title: titleOf(entry),
				address: live.get(id) ?? planned(entry, slug),
				isLive: live.has(id),
			});
		}
	}
	if (canSection(access, 'taxonomies', 'view')) {
		for (const taxonomy of await listTaxonomies(root)) {
			if (!taxonomy.route) continue;
			for (const term of await listTerms(root, taxonomy.handle, origin, readOrSkip)) {
				const address = termAddress(config, taxonomy, term, locale);
				targets.push({
					id: idOf(term),
					kind: 'term',
					group: taxonomy.title,
					title: nameOf(term, locale, origin),
					address,
					isLive: address !== undefined,
				});
			}
		}
	}
	targets.sort((a, b) => a.group.localeCompare(b.group, 'en') || a.title.localeCompare(b.title));
	return { targets, sources };
}
type Known = Awaited<ReturnType<typeof listTargets>>;

const targetOf = ({ targets }: Pick<Known, 'targets'>, { entry, term }: MenuItem) =>
	targets.find(({ id, kind }) => (kind === 'term' ? id === term : id === entry));

/**
 * Items that lead to something the person does not see, unless the menu had this link before. It is
 * the same for what does not exist: the answer must not tell the two apart.
 */
export function findUnknown(known: Known, items: MenuItem[], before: MenuItem[]): PlacedItem[] {
	const had = (key: 'entry' | 'term' | 'collection', value: string | undefined) =>
		placed(before).some(({ item }) => item[key] === value);
	return placed(items).filter(({ item }) => {
		const { entry, term, collection } = item;
		if (entry) return !targetOf(known, item) && !had('entry', entry);
		if (term) return !targetOf(known, item) && !had('term', term);
		if (!collection) return false;
		return (
			!known.sources.some(({ handle }) => handle === collection) && !had('collection', collection)
		);
	});
}

function linkText(known: Known, item: MenuItem): string {
	if (item.url) return item.url;
	if (item.collection) {
		const title = known.sources.find(({ handle }) => handle === item.collection)?.title;
		return `${title ?? 'A collection you cannot open'} · ${item.limit} newest by date`;
	}
	if (!item.entry && !item.term) return 'No link';
	const target = targetOf(known, item);
	if (!target) return 'Something you cannot open';
	return target.address ? decodeURI(target.address) : target.title;
}

const ABSENT = 'Not in the menu';

/** The tree as one value says nothing to people, so its changes are told item by item. */
async function describe(
	project: Project,
	access: Access,
	locale: string,
	before: EntryData,
	after: EntryData,
	changes: SetChange[],
): Promise<SetChange[]> {
	const [was, now] = [before, after].map((data) => ({
		data,
		rows: new Map(placed(itemsOf(data)).map((row) => [row.key, row])),
	})) as [Side, Side];
	const stays = (id: string | undefined) =>
		id === undefined || (was.rows.has(id) && now.rows.has(id));
	const texts = changes.filter(({ handle }) => {
		const id = partsOf(handle)?.[0];
		return id !== undefined && stays(id);
	});
	if (!changes.some(({ handle }) => handle === ITEMS)) return texts;

	const known = await listTargets(project, access, locale);
	const found: SetChange[] = [];
	for (const [id, { item, place }] of now.rows) {
		const old = was.rows.get(id);
		const label = labelIn(after, id);
		const link = linkText(known, item);
		if (!old) {
			const value = `${placeText(now, place.parent)} · ${link}`;
			found.push({ handle: id, label, before: ABSENT, after: value });
			continue;
		}
		const change = (name: string, from: string, to: string) =>
			found.push({ handle: `${id}.${name}`, label: `${label} · ${name}`, before: from, after: to });
		const isSame = (['entry', 'term', 'url', 'collection', 'limit'] as const).every(
			(key) => old.item[key] === item[key],
		);
		if (!isSame) change('Link', linkText(known, old.item), link);
		if (old.place.parent !== place.parent) {
			change('Place', placeText(was, old.place.parent), placeText(now, place.parent));
		}
	}
	for (const [id, { place }] of was.rows) {
		if (now.rows.has(id)) continue;
		const value = placeText(was, place.parent);
		found.push({ handle: id, label: labelIn(before, id), before: value, after: ABSENT });
	}
	for (const parent of new Set([...now.rows.values()].map(({ place }) => place.parent))) {
		if (!stays(parent)) continue;
		const inside = (side: Side) =>
			[...side.rows.values()].filter(({ place }) => place.parent === parent).map(({ key }) => key);
		const [old, next] = [inside(was), inside(now)];
		const from = old.filter((id) => next.includes(id));
		const to = next.filter((id) => old.includes(id));
		if (from.join() === to.join()) continue;
		found.push({
			handle: parent === undefined ? 'order' : `${parent}.order`,
			label: parent === undefined ? 'Order' : `${labelIn(after, parent)} · Order`,
			before: from.map((id) => labelIn(before, id)).join(', '),
			after: to.map((id) => labelIn(after, id)).join(', '),
		});
	}
	return [...found, ...texts];
}
interface Side {
	data: EntryData;
	rows: Map<string, PlacedItem>;
}
const placeText = ({ data }: Side, parent: string | undefined) =>
	parent === undefined ? 'Top level' : `Under ${labelIn(data, parent)}`;

export const MENUS_KIND: SetKind = {
	area: 'navigation',
	file: 'menu.yaml',
	thing: 'menu',
	readBlueprint: readFields,
	check,
	describe,
};

/**
 * An item as the site shows it. `data` has the fields of the item, such as `description`, and the
 * item itself goes to `findImages`, `findFiles` and `findTerms`.
 */
export interface SiteMenuItem extends LiveValues {
	label: string;
	/** Undefined for a heading: a section or a group of entries. */
	href: string | undefined;
	items: SiteMenuItem[];
}
export interface SiteMenu {
	handle: string;
	locale: string;
	items: SiteMenuItem[];
}

/** The newest first. Entries without a date go last, and the key decides between equal ones. */
function newest(entries: { entry: LiveValues & { key: string }; address: string }[]) {
	const dateOf = ({ data }: LiveValues) => (typeof data.date === 'string' ? data.date : '');
	return entries.sort(({ entry: a }, { entry: b }) => {
		const [x, y] = [dateOf(a), dateOf(b)];
		if (x !== y) return x < y ? 1 : -1;
		return a.key < b.key ? -1 : 1;
	});
}

/**
 * The live menu. A link follows the address of its page. An item whose page is not published in
 * this locale is left out with everything inside it, and so is a heading with nothing under it.
 */
export async function findMenu(
	project: Project,
	handle: string,
	locale: string,
): Promise<SiteMenu | undefined> {
	const { root, config } = project;
	if (!config.sites.some((site) => site.locale === locale)) return undefined;
	if (!(await readSet(root, MENUS_KIND, handle, readPublic))) return undefined;
	const versions = await listVersions(root, MENUS_KIND, handle, readPublic);
	const visited = visitedOf(MENUS_KIND, handle, versions);
	const data = [...dataOf(versions), ...visited.values()];
	const blueprint = await MENUS_KIND.readBlueprint(root, handle, data);
	const shown = shownIn(project, blueprint, visited, locale);
	if (!shown) return undefined;
	const tree = itemsOf(shown.data);

	const live = (await listLiveEntries(project)).filter(({ entry }) => entry.locale === locale);
	const addresses = new Map(
		live.map(({ entry, address }) => [`${entry.collection}/${entry.key}`, address]),
	);
	const terms = new Map<string, string>();
	if (placed(tree).some(({ item }) => item.term)) {
		for (const [address, page] of await readTermPages(root, config, readPublic)) {
			if (page.locale === locale) terms.set(idOf(page.term), address);
		}
	}

	const valuesOf = (id: string): LiveValues => {
		const own = <T>(entries: [string, T][]) =>
			entries.flatMap(([name, value]): [string, T][] => {
				const parts = partsOf(name);
				return parts?.[0] === id ? [[parts[1], value]] : [];
			});
		return {
			locale,
			data: Object.fromEntries(own(Object.entries(shown.data))),
			inherited: own(shown.inherited.map((name) => [name, true])).map(([name]) => name),
		};
	};
	const show = (item: MenuItem): SiteMenuItem[] => {
		const { id, entry, term, url, collection, limit } = item;
		const values = valuesOf(id);
		const label = typeof values.data.label === 'string' ? values.data.label : '';
		const items = collection
			? newest(live.filter(({ entry }) => entry.collection === collection))
					.slice(0, limit)
					.map(({ entry: { key, data }, address }): SiteMenuItem => {
						const title = data.title || key;
						return {
							label: title,
							href: address,
							items: [],
							locale,
							data: { label: title },
							inherited: [],
						};
					})
			: (item.items ?? []).flatMap(show);
		// Checked again: the file may be edited by hand.
		const href = entry
			? addresses.get(entry)
			: term
				? terms.get(term)
				: url && isMenuUrl(url)
					? url
					: undefined;
		const isHeading = !entry && !term && !url;
		if (isHeading ? items.length === 0 : !href) return [];
		return [{ label, href, items, ...values }];
	};
	return { handle, locale, items: tree.flatMap(show) };
}
