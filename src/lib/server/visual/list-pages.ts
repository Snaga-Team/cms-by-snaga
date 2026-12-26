import { AsyncLocalStorage } from 'node:async_hooks';
import {
	COLLECTION_LIST,
	elementsIn,
	hasPages,
	isComposition,
	isSearchList,
	own,
	sectionsIn,
} from '../../composition.ts';
import type { CompositionNode } from '../../composition.ts';
import { PAGE_PARAM, QUERY_PARAM } from '../../list-pages.ts';
import { formInside, isStructure, valuesInside } from '../../structure.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import { amountOf, countPages, type ListPlace } from '../content/entry-cards.ts';
import type { EntryData, EntryRef, Project } from '../content/entry-files.ts';
import { findLiveEntries, type LiveEntry, type LiveValues } from '../content/live-entries.ts';
import { addressHere } from '../settings/request-site.ts';
import type { SearchQuestion, SiteSearch } from '../search/site-search-types.ts';
import { listCollections } from '../storage/collections.ts';
import { findSection, layoutOf } from '../templates/templates.ts';
import { editedIn, isPreviewed, nodesIn, previewedAt } from './preview-request.ts';

interface Visit {
	pathname: string;
	/** As it stands in the address. Null without it. */
	page: string | null;
	/** The same. */
	query: string | null;
	search: VisitSearch | undefined;
	/** The page asks for its results in several places. */
	found: Map<string, Promise<Results>>;
}
/** Given by the visit: the search reads pages itself, so this module cannot ask for it. */
interface VisitSearch {
	find: (question: SearchQuestion) => Promise<SiteSearch>;
	/** Only on a canvas: what a list shows there while nobody has searched. */
	sample?: ((question: Omit<SearchQuestion, 'query'>) => Promise<SiteSearch>) | undefined;
}
const visits = new AsyncLocalStorage<Visit>();

/** The page of a list and the query are parts of the address, so everything that answers this visit knows them. */
export const withListPage = <T>(
	{ pathname, searchParams }: URL,
	answer: () => T,
	search?: VisitSearch,
): T =>
	visits.run(
		{
			pathname,
			page: searchParams.get(PAGE_PARAM),
			query: searchParams.get(QUERY_PARAM),
			search,
			found: new Map(),
		},
		answer,
	);

/** What the visitor has searched for on the page at this address. */
export function queryAt(address: string): string {
	const visit = visits.getStore();
	return (visit?.pathname === address.split('?')[0] && visit?.query) || '';
}

/** `asked`: nobody has searched yet. */
export type Results = Omit<SiteSearch, 'status'> & { status: SiteSearch['status'] | 'asked' };
/** What a list of search results shows on this visit. */
export function resultsOf(
	settings: Record<string, unknown> = {},
	{ locale }: ListPlace,
	page = 1,
): Promise<Results> {
	const visit = visits.getStore();
	const query = visit?.query ?? '';
	const none: Results = { status: 'asked', query, results: [], total: 0, page, pages: 1 };
	if (!visit?.search) return Promise.resolve(none);
	const question = { locale, page, limit: amountOf(settings) };
	const name = JSON.stringify(question);
	const { find, sample } = visit.search;
	const answer =
		visit.found.get(name) ??
		(query.trim() ? find({ query, ...question }) : (sample?.(question) ?? Promise.resolve(none)));
	visit.found.set(name, answer);
	return answer;
}

export const TEMPLATE_SCOPE = 'template';
export const sectionScope = (section: string, variant: string | undefined) =>
	`section ${section}/${variant ?? ''}`;
/** Tells lists apart: elements of a template and of an entry can have the same id. */
export const listKey = (scope: string, id: string) => `${scope} ${id}`;

export interface FoundElement {
	key: string;
	node: CompositionNode;
	/** Where the page has it: `editor.<id>`, or `template`. */
	path: string;
}

/** The template of an entry, or what a person makes of it now. */
export async function shownLayout(project: Project, entry: EntryRef & { data: EntryData }) {
	const edit = isPreviewed(entry) ? editedIn('templates') : undefined;
	return edit ? nodesIn(edit) : layoutOf(project.root, entry.collection, entry.data);
}

/** Collection Lists on the page of an entry, those of its template first. */
export const listsOn = (project: Project, entry: EntryRef & { data: EntryData }) =>
	findOn(project, entry, COLLECTION_LIST);

/** Elements of one kind on the page of an entry, with those of its template and shared sections. */
export async function findOn(
	project: Project,
	entry: EntryRef & { data: EntryData },
	component: string,
): Promise<FoundElement[]> {
	const { root } = project;
	const found: FoundElement[] = [];
	const add = (
		scope: string,
		nodes: readonly CompositionNode[],
		pathOf: (id: string) => string,
	) => {
		for (const { node } of elementsIn(nodes)) {
			const key = listKey(scope, node.id);
			// A shared section can stand on a page twice: it is the same element then.
			if (node.component !== component || found.some((one) => one.key === key)) continue;
			found.push({ key, node, path: pathOf(node.id) });
		}
	};
	const visit = async (scope: string, value: unknown, pathOf: (id: string) => string) => {
		if (!isComposition(value)) return;
		add(scope, value, pathOf);
		for (const { node, section, variant } of sectionsIn(value)) {
			const edit = editedIn('sections', section);
			const inside = edit ? nodesIn(edit) : await findSection(root, section, variant);
			if (isComposition(inside)) {
				add(sectionScope(section, variant), inside, () => pathOf(node.id));
			}
		}
	};
	await visit(TEMPLATE_SCOPE, await shownLayout(project, entry), () => TEMPLATE_SCOPE);
	const collection = (await listCollections(root)).find((one) => one.handle === entry.collection);
	if (!collection) return found;
	const visitFields = async (
		fields: readonly Field[],
		values: Record<string, unknown>,
		start: string,
	): Promise<void> => {
		for (const field of fields) {
			const value = own(values, field.handle);
			const path = `${start}${field.handle}`;
			if (field.type === 'visual_editor') {
				await visit(path, value, (id) => `${path}.${id}`);
			} else if (isStructure(field)) {
				for (const [index, inside] of valuesInside(field.type, value).entries()) {
					const place = field.type === 'group' ? path : `${path}.${index}`;
					await visitFields(formInside(field).fields, inside, `${place}.`);
				}
			}
		}
	};
	await visitFields((await readBlueprint(root, collection)).fields, entry.data, '');
	return found;
}

/** The address has one number, so only the first of the lists with pages has them. */
export const pagedOf = (lists: readonly FoundElement[]) =>
	lists.filter(({ node }) => hasPages(node));

/** Undefined for `0`, `02` and what is no number at all. */
const numberOf = (page: string | null) =>
	page === null ? 1 : /^[1-9]\d{0,8}$/.test(page) ? Number(page) : undefined;

const isLiveEntry = (entry: LiveValues): entry is LiveEntry => 'collection' in entry;

/** The lists of this entry. Undefined when it is not the page of the visit. */
async function listsHere(project: Project, entry: LiveValues) {
	const visit = visits.getStore();
	if (!visit || !isLiveEntry(entry)) return undefined;
	const [live] = await findLiveEntries(project, addressHere(project.config, visit.pathname));
	const here = previewedAt(visit.pathname) ?? live;
	const names = ['collection', 'key', 'locale'] as const;
	if (!here || names.some((name) => here[name] !== entry[name])) return undefined;
	return { visit, lists: await listsOn(project, entry) };
}

/** What the address asks of the list of this entry. Undefined when it is not the page of the visit. */
export async function listPageOf(project: Project, entry: LiveValues) {
	const here = await listsHere(project, entry);
	if (!here) return undefined;
	const { visit, lists } = here;
	const [list] = pagedOf(lists);
	return {
		list,
		number: numberOf(visit.page),
		pathname: visit.pathname,
		/** For links to the other pages of the results. */
		query: list && isSearchList(list.node) ? visit.query : null,
	};
}

/** Whether the page answers a query. Without a list of results `q` is not ours. */
export async function hasQuery(project: Project, entry: LiveValues): Promise<boolean> {
	if (typeof visits.getStore()?.query !== 'string') return false;
	const { lists = [] } = (await listsHere(project, entry)) ?? {};
	return lists.some(({ node }) => isSearchList(node));
}

/** Whether the address leads to a page of the list. Without a list with pages the number is not ours. */
export async function hasListPage(project: Project, pathname: string, entry: LiveEntry) {
	const visit = visits.getStore();
	if (!visit || visit.page === null || visit.pathname !== pathname) return true;
	const { list, number } = (await listPageOf(project, entry)) ?? {};
	if (!list || number === 1) return true;
	if (number === undefined) return false;
	if (!isSearchList(list.node))
		return number <= (await countPages(project, list.node.props, entry));
	const { status, pages } = await resultsOf(list.node.props, entry, number);
	// While there is no answer, nobody knows how many pages it has.
	return status === 'preparing' || status === 'limited' || number <= pages;
}

/** The first page has one address, without a number. */
export async function firstPageAddress(project: Project, url: URL): Promise<string | undefined> {
	if (url.searchParams.get(PAGE_PARAM) !== '1') return undefined;
	const [entry] = await findLiveEntries(project, addressHere(project.config, url.pathname));
	if (!entry || !(await listPageOf(project, entry))?.list) return undefined;
	const params = new URLSearchParams(url.searchParams);
	params.delete(PAGE_PARAM);
	return url.pathname + (params.size > 0 ? `?${params}` : '');
}
