import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { PAGES } from '../../admin-path.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { categoriesOf, readBlueprint } from '../blueprints/blueprint-read.ts';
import type { Collection } from '../storage/collections.ts';
import { readOrSkip } from '../storage/files.ts';
import { HOME, listShownEntries, readTree, titleOf } from './entry-files.ts';
import type { Entry, EntryData, Project, Versions } from './entry-types.ts';
import { readAddresses } from './addresses.ts';
import type { People } from './review-api.ts';
import { idOf, listTerms, nameOf } from '../taxonomies/taxonomies.ts';
import { originOnly, outdatedFields } from './translations.ts';
import { ancestorsOf } from './tree.ts';
import { termIds } from '../../taxonomy.ts';
import type { EntryList, EntryRow, LocaleStatus, PagePlace, PageTree } from './content-types.ts';
import type { CollectionContext } from './content-context.ts';

const states = [
	'draft',
	'published',
	'unpublished-changes',
	'awaiting-review',
	'missing',
	'outdated',
] as const;

const listSchema = z.object({
	search: z.string().catch(''),
	status: z.enum(states).optional().catch(undefined),
	category: z.string().optional(),
	locale: z.string().optional(),
	page: z.coerce.number().int().min(1).catch(1),
	size: z.coerce.number().int().min(1).max(100).catch(10),
});

export const current = ({ draft, live }: Versions): EntryData => (draft ?? live)!.data;

export const modified = ({ draft, live }: Versions) =>
	Math.max(draft?.modified ?? 0, live?.modified ?? 0);

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);

export const isoDate = (time: number) => new Date(time).toISOString();

type Pending = ReturnType<People['reviews']['pendingIn']>[number];

/** What the person sees around a page. A page they may not see gives its place to the next one. */
export async function readPlaces(root: string, visible: ReadonlySet<string>) {
	const { tree } = await readTree(root, readOrSkip);
	const above = new Map(
		tree
			.filter(({ key }) => visible.has(key))
			.map(({ key }) => [key, ancestorsOf(tree, key).filter((k) => visible.has(k))]),
	);
	const parents = [...above.values()].map(([parent]) => parent);
	return new Map(
		[...above].map(([key, [parent, ...rest]]): [string, PagePlace] => [
			key,
			{
				parent,
				depth: parent === undefined ? 0 : rest.length + 1,
				nested: parents.filter((other) => other === key).length,
			},
		]),
	);
}

/**
 * The rows of a collection. `only`: entries with such a version, and the row is about that version.
 */
export async function listRows(
	project: Project,
	collection: Collection,
	locales: string[],
	filters: z.infer<typeof listSchema>,
	access: Access,
	people: Pick<People, 'account' | 'reviews'>,
	awaits: (review: Pending) => boolean = () => false,
	only?: (key: string, locale: string) => boolean,
): Promise<
	Omit<EntryList, 'createIn' | 'mayReview' | 'publishIn' | 'mayManage' | 'seesBlueprint'>
> {
	const { root } = project;
	const { handle } = collection;
	const blueprint = await readBlueprint(root, collection);
	const origin = project.config.sites[0]!.locale;
	const originFields = originOnly(blueprint);
	const taxonomy = categoriesOf(blueprint);
	const terms = new Map(
		(taxonomy ? await listTerms(root, taxonomy, origin, readOrSkip) : []).map((term) => [
			idOf(term),
			term,
		]),
	);
	const categoryIds = ({ category }: EntryData) => termIds(category).filter((id) => terms.has(id));
	const used = new Set<string>();
	const pending = people.reviews.pendingIn(handle);

	const byKey = new Map<string, Map<string, Entry>>();
	/** Has a translation that the person may not delete, or not even see. */
	const locked = new Set<string>();
	const fixed = new Set<string>();
	const entries = await listShownEntries(root, handle);
	const addresses = await readAddresses(project, collection, undefined, entries, readOrSkip);
	for (const entry of entries) {
		if (!can(access, 'delete', handle, entry.locale)) locked.add(entry.key);
		if (!can(access, 'edit', handle, entry.locale)) fixed.add(entry.key);
		if (!locales.includes(entry.locale)) continue;
		const versions = byKey.get(entry.key) ?? new Map<string, Entry>();
		byKey.set(entry.key, versions.set(entry.locale, entry));
	}

	const places = handle === PAGES ? await readPlaces(root, new Set(byKey.keys())) : undefined;

	const rows: (EntryRow & { time: number })[] = [];
	const search = filters.search.trim().toLowerCase();
	for (const [key, versions] of byKey) {
		for (const version of versions.values()) {
			for (const id of categoryIds(current(version))) used.add(id);
		}
		// `locales` follows the order of the sites, so the origin comes first when it exists.
		const waiting = pending.filter((review) => review.key === key);
		const mine = locales.find(
			(l) => versions.has(l) && waiting.some((review) => review.locale === l && awaits(review)),
		);
		const outdated = locales.filter(
			(l) => l !== origin && isOutdated(versions.get(l), versions.get(origin), originFields),
		);
		// Both are only about translations.
		const isWanted = (l: string) => l !== origin && (!filters.locale || filters.locale === l);
		const isMissing = locales.some((l) => isWanted(l) && !versions.has(l));
		const late = outdated.find(isWanted);
		const chosen = only && locales.find((l) => versions.has(l) && only(key, l));
		if (only && !chosen) continue;
		if (filters.status === 'awaiting-review' && !mine) continue;
		if (filters.status === 'outdated' && !late) continue;
		if (filters.status === 'missing' && !isMissing) continue;
		// In a queue the row is about the version to look at, which can be a translation.
		const locale =
			chosen ||
			(filters.status === 'awaiting-review' && mine) ||
			(filters.status === 'outdated' && late) ||
			locales.find((l) => versions.has(l))!;
		const main = versions.get(locale)!;
		const data = current(main);
		const address = addresses.planned(main, data.slug);
		const isQueue = ['awaiting-review', 'outdated', 'missing'].includes(filters.status ?? '');
		if (filters.status && !isQueue && main.state !== filters.status) continue;
		if (filters.category && !categoryIds(data).includes(filters.category)) continue;
		if (filters.locale && filters.status !== 'missing' && !versions.has(filters.locale)) continue;
		if (
			search &&
			![...versions.values()].some((version) => {
				const { title, slug } = current(version);
				const path = addresses.planned(version, slug);
				// An address is stored encoded, people search for what they read.
				return [title, slug, path].some((value) => value?.toLowerCase().includes(search));
			})
		) {
			continue;
		}
		const time = Math.max(...[...versions.values()].map(modified));
		const author = people.account(String(data.author ?? ''));
		rows.push({
			key,
			locale,
			title: titleOf(data.title ? main : (versions.get(origin) ?? main)),
			address,
			liveAddress: main.live && addresses.live(main, main.live.data.slug),
			category:
				categoryIds(data)
					.map((id) => nameOf(terms.get(id)!, locale, origin))
					.join(', ') || undefined,
			date: text(data.date),
			updated: isoDate(time),
			status: main.state,
			broken: [...versions.values()].some(({ broken }) => broken),
			inReview: waiting.some((review) => review.locale === locale),
			locales: locales.map((l) => localeStatus(l, versions.get(l), outdated.includes(l))),
			author: author?.name,
			authorId: author?.id,
			mayDelete: !locked.has(key),
			mayMove: places !== undefined && !fixed.has(key),
			place: places?.get(key),
			isHome:
				places !== undefined &&
				[data, ...[...versions.values()].map(current)].some(({ slug }) => slug === HOME),
			time,
		});
	}
	rows.sort((a, b) => b.time - a.time || (a.key < b.key ? -1 : 1));

	const pages = Math.max(1, Math.ceil(rows.length / filters.size));
	const page = Math.min(filters.page, pages);
	return {
		title: collection.title,
		route: collection.route,
		categories:
			taxonomy === undefined
				? undefined
				: [...terms]
						.filter(([id]) => canSection(access, 'taxonomies', 'view') || used.has(id))
						.map(([value, term]) => ({ value, label: nameOf(term, origin, origin) })),
		hasDate: blueprint.fields.some(({ handle }) => handle === 'date'),
		locales,
		rows: rows
			.slice((page - 1) * filters.size, page * filters.size)
			.map(({ time: _, ...row }) => row),
		total: rows.length,
		all: byKey.size,
		page,
		pages,
	};
}

/** Of what the person edits: a draft that follows the origin again is not outdated. */
export const outdatedIn = (
	entry: Versions | undefined,
	origin: Versions | undefined,
	originFields: ReadonlySet<string>,
) => outdatedFields(entry && current(entry), origin?.live?.data, originFields);

export const isOutdated = (...args: Parameters<typeof outdatedIn>) =>
	Object.keys(outdatedIn(...args)).length > 0;

export const localeStatus = (
	locale: string,
	entry: Versions | undefined,
	outdated: boolean,
): LocaleStatus => ({
	locale,
	status: entry?.state,
	outdated,
	seen: { live: entry?.live?.version, draft: entry?.draft?.version },
});

/** `GET …/entries`: a page of the list with the filters of the query. */
export async function answerEntryList({
	project,
	access,
	query,
	userId,
	people,
	collection,
	locales,
	createIn,
	publishIn,
	may,
}: CollectionContext): Promise<Response> {
	const filters = listSchema.parse(Object.fromEntries(query));
	return json({
		...(await listRows(
			project,
			collection,
			locales,
			filters,
			access,
			people,
			(row) => row.reviewer === userId && publishIn.includes(row.locale),
		)),
		...may,
		createIn,
		mayReview: publishIn.length > 0,
		publishIn,
	} satisfies EntryList);
}

/** `GET …/pages/tree`: all pages in their order, or those that a search finds. */
export async function answerPageTree({
	project,
	access,
	query,
	people,
	collection,
	locales,
	createIn,
	publishIn,
	may,
}: CollectionContext): Promise<Response> {
	const search = query.get('search')?.trim() ?? '';
	const list = (search: string) =>
		listRows(project, collection, locales, { search, page: 1, size: 1e9 }, access, people);
	const { title, rows } = await list('');
	const found = search ? new Set((await list(search)).rows.map(({ key }) => key)) : undefined;
	const { tree, version } = await readTree(project.root, readOrSkip);
	const shown = new Set(found);
	for (const key of found ?? []) for (const above of ancestorsOf(tree, key)) shown.add(above);
	const byKey = new Map(rows.map((row) => [row.key, row]));
	return json({
		title,
		version,
		...may,
		createIn,
		publishIn,
		rows: tree.flatMap(({ key }) => {
			const row = byKey.get(key);
			if (!row?.place || (found && !shown.has(key))) return [];
			return { ...row, place: row.place, found: found?.has(key) ?? true };
		}),
		all: rows.length,
	} satisfies PageTree);
}
