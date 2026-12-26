import { entrySorts, MOST_CARDS, type EntrySort } from '../../components.ts';
import { own } from '../../composition.ts';
import { collectionHandles } from '../../relations.ts';
import { formInside, isStructure, valuesInside } from '../../structure.ts';
import { termIds } from '../../taxonomy.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections } from '../storage/collections.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { EntryRef, Project } from './entry-files.ts';
import { listLiveIn, type LiveEntry, type LiveValues } from './live-entries.ts';

const textOf = (value: unknown) => (typeof value === 'string' ? value : '');

/** `date`: the field that tells which entry is newer. The order is always the same one. */
export function sortEntries(
	entries: readonly LiveEntry[],
	sort: EntrySort,
	date: string | undefined,
	locale: string,
): LiveEntry[] {
	const { compare } = new Intl.Collator(locale, { numeric: true });
	const byKey = (a: LiveEntry, b: LiveEntry) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
	const byTitle = (a: LiveEntry, b: LiveEntry) =>
		compare(textOf(a.data.title), textOf(b.data.title)) || byKey(a, b);
	if (sort === 'title_desc') return entries.toSorted((a, b) => byTitle(b, a));
	if (sort === 'title' || date === undefined) return entries.toSorted(byTitle);
	const way = sort === 'oldest' ? 1 : -1;
	return entries.toSorted((a, b) => {
		const [one, two] = [textOf(own(a.data, date)), textOf(own(b.data, date))];
		if (one === two) return byTitle(a, b);
		// One without a date is the last in both orders.
		if (!one || !two) return one ? -1 : 1;
		return one < two ? -way : way;
	});
}

/** Orders of the same entries, which stay the same until a file changes. */
const sorted = new WeakMap<readonly LiveEntry[], Map<string, readonly LiveEntry[]>>();
function sortedEntries(
	entries: readonly LiveEntry[],
	sort: EntrySort,
	date: string | undefined,
	locale: string,
): readonly LiveEntry[] {
	const known = sorted.get(entries) ?? new Map<string, readonly LiveEntry[]>();
	sorted.set(entries, known);
	const name = `${sort} ${date ?? ''}`;
	const found = known.get(name) ?? sortEntries(entries, sort, date, locale);
	known.set(name, found);
	return found;
}

type Settings = Record<string, unknown>;
/** The settings can come from a file edited by hand. */
export const amountOf = ({ limit }: Settings) =>
	Math.min(typeof limit === 'number' && limit >= 1 ? Math.floor(limit) : MOST_CARDS, MOST_CARDS);

/** The page that shows the list. Without a key it is no entry, such as a global set. */
export type ListPlace = Pick<LiveValues, 'locale'> & Partial<EntryRef>;

/** A term in the field of a taxonomy, also in a group or a row. A link to its page is not one. */
const hasTerm = (
	fields: readonly Field[],
	values: Record<string, unknown>,
	wanted: ReadonlySet<string>,
): boolean =>
	fields.some((field) => {
		const value = own(values, field.handle);
		if (field.type === 'taxonomy') return termIds(value).some((id) => wanted.has(id));
		return (
			isStructure(field) &&
			valuesInside(field.type, value).some((inside) =>
				hasTerm(formInside(field).fields, inside, wanted),
			)
		);
	});

/** All entries of the list in its order. Undefined while no collection is chosen. */
async function entriesOf(project: Project, settings: Settings, place: ListPlace) {
	const [handle] = collectionHandles(settings.collection);
	if (handle === undefined) return undefined;
	const collection = (await listCollections(project.root)).find((one) => one.handle === handle);
	if (!collection) return { entries: [], fields: [], hasPages: false };
	const { fields } = await readBlueprint(project.root, collection);
	const date = fields.find(({ type }) => type === 'date' || type === 'datetime')?.handle;
	const order = entrySorts.find((one) => one === settings.sort) ?? 'newest';
	const all = await listLiveIn(project, handle, place.locale);
	const terms = new Set(termIds(settings.terms));
	const current =
		settings.skip_current === true && place.collection === handle ? place.key : undefined;
	const sorted = sortedEntries(all, order, date, place.locale);
	const entries =
		terms.size === 0 && current === undefined
			? sorted
			: sorted.filter(
					({ key, data }) => key !== current && (terms.size === 0 || hasTerm(fields, data, terms)),
				);
	return { entries, fields, hasPages: collection.route !== undefined };
}

/** An empty list has one page too. */
export async function countPages(project: Project, settings: Settings = {}, place: ListPlace) {
	const { entries = [] } = (await entriesOf(project, settings, place)) ?? {};
	return Math.max(1, Math.ceil(entries.length / amountOf(settings)));
}

export interface Cards {
	entries: readonly LiveEntry[];
	/** Of the collection. */
	fields: readonly Field[];
	hasPages: boolean;
}
/**
 * Entries for the cards of a Collection List, as its settings say. `page`: which part of them, from
 * 1. Undefined while no collection is chosen.
 */
export async function listCards(
	project: Project,
	settings: Settings = {},
	place: ListPlace,
	page = 1,
): Promise<Cards | undefined> {
	const found = await entriesOf(project, settings, place);
	const amount = amountOf(settings);
	return found && { ...found, entries: found.entries.slice((page - 1) * amount, page * amount) };
}
