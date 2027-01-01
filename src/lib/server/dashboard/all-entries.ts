import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { PAGES } from '../../admin-path.ts';
import { can } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import { listRows } from '../content/entry-list.ts';
import type { EntryRow } from '../content/content-types.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { originOf } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { notFound } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import { readSeo } from '../seo/seo-settings.ts';
import { describePages } from '../seo/seo.ts';
import type { AllRow } from './all-entries-types.ts';

/** `live`: on the site. `unfinished`: has something to publish. */
const allStatuses = [
	'draft',
	'published',
	'unpublished-changes',
	'live',
	'unfinished',
	'awaiting-review',
	'missing',
	'outdated',
	'no-description',
	'duplicate-title',
] as const;
export type AllStatus = (typeof allStatuses)[number];

/** The author who asks. */
export const ME = 'me';
const filtersSchema = z.object({
	search: z.string().catch(''),
	status: z.enum(allStatuses).optional().catch(undefined),
	collection: z.string().optional(),
	locale: z.string().optional(),
	/** Id of an account, or `me`. */
	author: z.string().optional(),
});
const pageSchema = z.object({
	page: z.coerce.number().int().min(1).catch(1),
	size: z.coerce.number().int().min(1).max(100).catch(25),
});
export type AllFilters = Partial<z.infer<typeof filtersSchema>>;

export interface AllEntries {
	/** By collection, the ones changed last first. */
	rows: AllRow[];
	total: number;
	page: number;
	pages: number;
	collections: { handle: string; title: string }[];
	locales: string[];
	/** Of what the person sees, themselves first. */
	authors: { id: string; name: string }[];
	/** Others can ask the person for a review. */
	mayReview: boolean;
}
/** Who asks. */
export interface Viewer {
	project: Project;
	access: Access;
	people: Pick<People, 'account' | 'reviews'>;
	userId: string;
}

const localesOf = ({ config }: Project) => config.sites.map(({ locale }) => locale);
const seenIn = ({ project, access }: Pick<Viewer, 'project' | 'access'>, collection: string) =>
	localesOf(project).filter((locale) => can(access, 'view', collection, locale));

/** Pages first, then the others by name. Only those that the person may see. */
export async function visibleCollections(
	viewer: Pick<Viewer, 'project' | 'access'>,
): Promise<Collection[]> {
	const all = (await listCollections(viewer.project.root)).filter(
		({ handle }) => seenIn(viewer, handle).length > 0,
	);
	const first = ({ handle }: Collection) => Number(handle !== PAGES);
	return all.toSorted((a, b) => first(a) - first(b));
}

const idOf = (collection: string, key: string, locale: string) => `${collection}/${key}.${locale}`;

/**
 * Pages that search engines may show and that lack something. A page that the person may not see
 * is not even compared with the others: the number would give it away.
 */
async function findSeoGaps(
	{ project, access, people }: Viewer,
	status: 'no-description' | 'duplicate-title',
): Promise<Set<string>> {
	const { data: settings } = await readSeo(project.root);
	const described = describePages(project, people, settings);
	const found = new Set<string>();
	const titles = new Map<string, string>();
	for (const { entry, address } of await listLiveEntries(project)) {
		const { collection, key, locale } = entry;
		if (!can(access, 'view', collection, locale)) continue;
		const { visibility, canonical } = await described.indexing(entry);
		// Search engines take the other page instead.
		if (!visibility.index || (canonical !== undefined && canonical !== address)) continue;
		const { title, description } = await described.metadata(entry);
		const id = idOf(collection, key, locale);
		if (status === 'no-description') {
			if (!description) found.add(id);
			continue;
		}
		const same = `${locale} ${title.trim().toLowerCase()}`;
		const other = titles.get(same);
		if (other === undefined) titles.set(same, id);
		else found.add(other).add(id);
	}
	return found;
}

/**
 * Entries of all collections. Widgets count with it too, so a number and the list that it opens
 * cannot differ. What is about translations has a row for each of them, the rest one for an entry.
 */
export async function collectEntries(viewer: Viewer, filters: AllFilters): Promise<AllRow[]> {
	const { project, access, people, userId } = viewer;
	const { status, search = '', locale } = filters;
	const author = filters.author === ME ? userId : filters.author;
	const gaps =
		status === 'no-description' || status === 'duplicate-title'
			? await findSeoGaps(viewer, status)
			: undefined;
	const rows: AllRow[] = [];
	for (const collection of await visibleCollections(viewer)) {
		const { handle, title } = collection;
		if (filters.collection && filters.collection !== handle) continue;
		const seen = seenIn(viewer, handle);
		const list = async (
			more: { status?: 'draft' | 'published' | 'unpublished-changes' | 'missing' | 'outdated' },
			locale: string | undefined,
			only?: (key: string, locale: string) => boolean,
		) => {
			const wanted = { search, page: 1, size: 1e9, locale: locale || undefined, ...more };
			const found = await listRows(
				project,
				collection,
				seen,
				wanted,
				access,
				people,
				undefined,
				only,
			);
			return found.rows;
		};
		const each = async (find: (locale: string) => Promise<EntryRow[]>) => {
			const wanted = seen.filter((one) => !locale || one === locale);
			const found: EntryRow[] = [];
			for (const one of wanted) found.push(...(await find(one)));
			return found.sort((a, b) => b.updated.localeCompare(a.updated));
		};
		let found: EntryRow[];
		if (status === 'outdated') {
			const origin = originOf(project);
			found = await each(async (one) => (one === origin ? [] : list({ status }, one)));
		} else if (gaps) {
			found = await each((one) =>
				list({}, one, (key, l) => l === one && gaps.has(idOf(handle, key, l))),
			);
		} else if (status === 'awaiting-review') {
			const mine = people.reviews
				.pendingIn(handle)
				.filter(
					({ reviewer, locale }) => reviewer === userId && can(access, 'publish', handle, locale),
				);
			const waits = new Set(mine.map(({ key, locale }) => idOf(handle, key, locale)));
			found = await each((one) =>
				list({}, one, (key, l) => l === one && waits.has(idOf(handle, key, l))),
			);
		} else if (status === 'live' || status === 'unfinished') {
			const other = status === 'live' ? 'draft' : 'published';
			found = (await list({}, locale)).filter((row) => row.status !== other);
		} else {
			const isListed = status !== 'no-description' && status !== 'duplicate-title';
			found = await list(status && isListed ? { status } : {}, locale);
		}
		for (const row of found) {
			if (author && row.authorId !== author) continue;
			rows.push({ ...row, collection: handle, collectionTitle: title });
		}
	}
	return rows;
}

/** Answers `GET /admin/api/entries`. */
export async function handleAllEntriesApi({
	project,
	access,
	auth,
	userId,
	request,
	path,
	query,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
	auth: Viewer['people'];
}): Promise<Response> {
	const viewer: Viewer = { project, access, people: auth, userId };
	if (path !== 'entries' || request.method !== 'GET') return notFound();
	const collections = await visibleCollections(viewer);
	if (collections.length === 0) return notFound();
	const params = Object.fromEntries(query);
	const { size, page: wanted } = pageSchema.parse(params);
	const { author, ...filters } = filtersSchema.parse(params);
	const all = await collectEntries(viewer, filters);
	const authors = new Map<string, string>();
	const me = viewer.people.account(viewer.userId);
	if (me) authors.set(me.id, me.name);
	for (const row of all) if (row.authorId) authors.set(row.authorId, row.author!);
	const chosen = author === ME ? viewer.userId : author;
	const rows = chosen ? all.filter(({ authorId }) => authorId === chosen) : all;
	const pages = Math.max(1, Math.ceil(rows.length / size));
	const page = Math.min(wanted, pages);
	const locales = localesOf(viewer.project);
	return json({
		rows: rows.slice((page - 1) * size, page * size),
		total: rows.length,
		page,
		pages,
		collections: collections.map(({ handle, title }) => ({ handle, title })),
		locales: locales.filter((locale) =>
			collections.some(({ handle }) => can(viewer.access, 'view', handle, locale)),
		),
		authors: [...authors].map(([id, name]) => ({ id, name })),
		mayReview: collections.some(({ handle }) =>
			locales.some((locale) => can(viewer.access, 'publish', handle, locale)),
		),
	} satisfies AllEntries);
}
