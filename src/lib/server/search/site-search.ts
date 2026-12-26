import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import type { Project } from '../content/entry-files.ts';
import { listLiveEntries, stampOf, type LiveEntry } from '../content/live-entries.ts';
import { createLimit } from '../forms/public-forms.ts';
import { errorLog } from '../log.ts';
import { readSeo } from '../seo/seo-settings.ts';
import { visibilityOf } from '../seo/site-index.ts';
import { readSettings } from '../settings/project-settings.ts';
import { listCollections } from '../storage/collections.ts';
import { changeMark, readPublic } from '../storage/files.ts';
import { componentsOf } from '../visual/components.ts';
import { findPageText } from '../visual/public-composition.ts';
import {
	openSearchStore,
	removeSearchFile,
	type IndexedMark,
	type IndexedText,
	type SearchStore,
} from './search-store.ts';
import type { ExcerptPart, SearchQuestion, SearchResult, SiteSearch } from './site-search-types.ts';
import { wordReader, type FoundWord, type ReadWords } from './stems.ts';

const logError = errorLog('Search');

/** What the texts of all entries depend on, besides the entries. */
const SHARED_FOLDERS = [
	'collections',
	'blueprints',
	'fieldsets',
	'sections',
	'templates',
	'globals',
	'taxonomies',
];
/** How long a change of them past the CMS can stay unseen. */
const TRUSTED = 1000;
/** So many changed entries are read before the answer. More of them would keep the visitor waiting. */
const AT_ONCE = 50;
/** Texts in one write. Between the writes the site answers others. */
const PART = 20;
/** After a failure, such as a full disk. */
const RETRY = 30_000;
const LONGEST_QUERY = 200;
const MOST_WORDS = 10;
const MOST_RESULTS = 100;
const PER_MINUTE = 60;

interface Wanted {
	entry: LiveEntry;
	address: string;
	/** Of the values of the entry. */
	data: string;
}
interface Index {
	/** Changes go one after another. */
	last: Promise<unknown>;
	store: SearchStore | undefined;
	/** What the file has. */
	marks: Map<string, IndexedMark>;
	/** What it should have. */
	wanted: ReadonlyMap<string, Wanted>;
	common: { stamp: string; at: number; mark: number | undefined };
	/** What `wanted` was made from. */
	source: { places: unknown; choice: string } | undefined;
	/** For this source and this stamp nothing is left to do. */
	settled: { source: unknown; stamp: string } | undefined;
	/** Brings the rest up to date. */
	worker: Promise<void> | undefined;
	isClosed: boolean;
	/** The last update failed, so it is not known what the site has. */
	isBroken: boolean;
	failedAt: number;
}
const indexes = new Map<string, Index>();

const pathOf = (root: string) => join(root, 'data/search.db');
const hash = (text: string) => createHash('sha1').update(text).digest('base64');

/**
 * The index is the same for everybody. A preview reads drafts and a visit keeps an older list of
 * entries, so nothing here may run inside of them: this is the context in which the module was loaded.
 */
const outside = AsyncLocalStorage.snapshot();

function indexOf(root: string): Index {
	const known = indexes.get(root);
	if (known) return known;
	const index: Index = {
		last: Promise.resolve(),
		store: undefined,
		marks: new Map(),
		wanted: new Map(),
		common: { stamp: '', at: -Infinity, mark: undefined },
		source: undefined,
		settled: undefined,
		worker: undefined,
		isClosed: false,
		isBroken: false,
		failedAt: -Infinity,
	};
	indexes.set(root, index);
	return index;
}

function dropStore(index: Index): void {
	try {
		index.store?.close();
	} catch {
		// It is damaged, and nobody needs it any more.
	}
	index.store = undefined;
	index.marks = new Map();
	index.settled = undefined;
}

/** Closes the file. The next search opens it again. */
export async function closeSearch(root: string): Promise<void> {
	const index = indexes.get(root);
	if (!index) return;
	indexes.delete(root);
	index.isClosed = true;
	await index.last.catch(() => undefined);
	await index.worker;
	dropStore(index);
}

/** Throws away a file that cannot be used and starts with an empty one. */
function openStore(index: Index, path: string): SearchStore {
	try {
		index.store = openSearchStore(path);
		index.marks = index.store.marks();
	} catch (error) {
		logError(error);
		dropStore(index);
		removeSearchFile(path);
		index.store = openSearchStore(path);
	}
	return index.store;
}

const isOfStore = (error: unknown) =>
	error instanceof Error && 'code' in error && error.code === 'ERR_SQLITE_ERROR';

/**
 * After a failure of the file it is made again, but not over and over on a full disk. When a file of
 * the site cannot be read, the index is fine and only waits until somebody repairs that one.
 */
function fail(index: Index, root: string, error: unknown): void {
	logError(error);
	index.isBroken = true;
	index.source = undefined;
	index.settled = undefined;
	if (!isOfStore(error)) return;
	dropStore(index);
	try {
		removeSearchFile(pathOf(root));
	} catch (error) {
		logError(error);
	}
	index.failedAt = performance.now();
}

async function readCommon(root: string, index: Index): Promise<string> {
	const mark = changeMark();
	const at = performance.now();
	const { common } = index;
	if (mark !== undefined && common.mark === mark && at - common.at < TRUSTED) return common.stamp;
	const { stamp, newest } = await stampOf(root, SHARED_FOLDERS);
	// Two edits in one tick of the file system clock look the same, so a fresh state is not the last.
	const isFresh = Date.now() - newest <= TRUSTED;
	const all = hash(`${stamp}\n${JSON.stringify(componentsOf(root))}`) + (isFresh ? ' fresh' : '');
	index.common = { stamp: all, at, mark };
	return all;
}

/** Entries that visitors can find. A page that is closed to search engines is not one of them. */
async function readWanted(project: Project, index: Index): Promise<void> {
	const { root } = project;
	const { data: settings } = await readSettings(root, readPublic);
	const chosen = new Set(settings.search?.collections);
	const collections = (await listCollections(root)).filter(({ handle }) => chosen.has(handle));
	const { data: seo } = await readSeo(root, readPublic);
	const defaults = new Map(collections.map(({ handle, seo }) => [handle, seo]));
	const places = collections.length > 0 ? await listLiveEntries(project) : [];
	const choice = JSON.stringify([...defaults]);
	if (
		index.source?.choice === choice &&
		(index.source.places === places || collections.length === 0)
	) {
		return;
	}
	const wanted = new Map<string, Wanted>();
	for (const [count, { entry, address }] of places.entries()) {
		if (count % 100 === 99) await nextTurn();
		const { collection, key, locale, data } = entry;
		if (!defaults.has(collection)) continue;
		// The whole site can be closed to search engines while its own search works.
		if (!visibilityOf({ ...seo, index: true }, defaults.get(collection), data).index) continue;
		wanted.set(`${collection}/${key}.${locale}`, {
			entry,
			address,
			data: hash(JSON.stringify(data)),
		});
	}
	index.wanted = wanted;
	index.source = { places, choice };
}

const isDone = (index: Index, name: string): boolean => {
	const mark = index.marks.get(name);
	return (
		mark?.data === index.wanted.get(name)?.data &&
		mark !== undefined &&
		mark.common === index.common.stamp
	);
};

const readers = new Map<string, Promise<ReadWords>>();
function wordsOf(locale: string): Promise<ReadWords> {
	const known = readers.get(locale) ?? wordReader(locale);
	readers.set(locale, known);
	return known;
}
const joined = (words: readonly FoundWord[]) => words.map(({ stem }) => stem).join(' ');

/** Reads the pages of these entries and writes their texts. */
async function put(project: Project, index: Index, names: readonly string[]): Promise<void> {
	const common = index.common.stamp;
	const texts: { text: IndexedText; from: Wanted }[] = [];
	for (const name of names) {
		const from = index.wanted.get(name);
		if (!from) continue;
		const { entry, data } = from;
		const read = await wordsOf(entry.locale);
		const title = typeof entry.data.title === 'string' ? entry.data.title : '';
		let isRead = true;
		const page = await findPageText(project, entry).catch((error: unknown) => {
			// One broken page must not stop the others. It is still found by its title.
			logError(error);
			isRead = false;
			return '';
		});
		const text = page.replace(/\s+/g, ' ').trim();
		const [titleWords, textWords] = [joined(read(title)), joined(read(text))];
		const { locale } = entry;
		// Without the mark a page that could not be read is tried again after the next start.
		const own = { data, common: isRead ? common : '' };
		texts.push({ from, text: { name, locale, title, text, titleWords, textWords, ...own } });
	}
	// Meanwhile the entry could have changed or left the site.
	const ready = texts.filter(({ text, from }) => index.wanted.get(text.name)?.data === from.data);
	if (ready.length === 0 || !index.store) return;
	index.store.put(ready.map(({ text }) => text));
	for (const { text } of ready) index.marks.set(text.name, { data: text.data, common });
}

/** Everything that is left, in parts. Ends when nothing is. */
async function work(project: Project, index: Index): Promise<void> {
	for (;;) {
		await nextTurn();
		if (index.isClosed || !index.store) return;
		// New ones first: they cannot be found at all.
		const left = [...index.wanted.keys()].filter((name) => !isDone(index, name));
		if (left.length === 0) return;
		left.sort((a, b) => Number(index.marks.has(a)) - Number(index.marks.has(b)));
		for (let start = 0; start < left.length; start += PART) {
			if (index.isClosed || !index.store) return;
			const part = left.slice(start, start + PART).filter((name) => !isDone(index, name));
			await put(project, index, part);
			await nextTurn();
		}
	}
}

async function update(project: Project, index: Index): Promise<void> {
	const { root } = project;
	const path = pathOf(root);
	if (index.isClosed || performance.now() - index.failedAt < RETRY) return;
	try {
		await readWanted(project, index);
		index.isBroken = false;
		if (index.wanted.size > 0) await readCommon(root, index);
		// Somebody deleted it. An open file would still answer, but be gone after a restart.
		if (index.store && !existsSync(path)) dropStore(index);
		if (!index.store) {
			if (index.wanted.size === 0 && !existsSync(path)) return;
			openStore(index, path);
		}
		const { source, common, settled } = index;
		if (settled?.source === source && settled?.stamp === common.stamp) return;
		const gone = [...index.marks.keys()].filter((name) => !index.wanted.has(name));
		for (let start = 0; start < gone.length; start += 500) {
			const part = gone.slice(start, start + 500);
			index.store!.remove(part);
			for (const name of part) index.marks.delete(name);
			await nextTurn();
		}
		const changed: string[] = [];
		let isLeft = false;
		for (const [name, { data }] of index.wanted) {
			if (index.marks.get(name)?.data !== data) changed.push(name);
			else isLeft ||= !isDone(index, name);
		}
		if (changed.length <= AT_ONCE) await put(project, index, changed);
		else isLeft = true;
		if (!isLeft) index.settled = { source, stamp: common.stamp };
		if (isLeft && !index.worker) {
			const worker = work(project, index)
				.catch((error: unknown) => fail(index, root, error))
				.finally(() => (index.worker = undefined));
			index.worker = worker;
		}
	} catch (error) {
		fail(index, root, error);
	}
}

/** Compares the index with the site. What changed a moment ago is in it afterwards. */
export function updateSearch(project: Project): Promise<void> {
	const index = indexOf(project.root);
	const next = index.last.then(() => outside(() => update(project, index)));
	index.last = next;
	return next;
}

/** For tests: until all entries are in the index. */
export async function finishSearch(project: Project): Promise<void> {
	await updateSearch(project);
	await indexOf(project.root).worker;
}

const BEFORE = 80;
const LENGTH = 240;
/** A piece of the text with whole words. */
export function excerptOf(
	text: string,
	read: ReadWords,
	stems: ReadonlySet<string>,
): ExcerptPart[] {
	if (!text) return [];
	const matches = read(text).filter(({ stem }) => stems.has(stem));
	const first = matches[0]?.start ?? 0;
	let start = Math.max(0, first - BEFORE);
	if (start > 0) {
		const space = text.indexOf(' ', start);
		start = space >= 0 && space < first ? space + 1 : first;
	}
	let end = Math.min(text.length, start + LENGTH);
	if (end < text.length) {
		const space = text.lastIndexOf(' ', end);
		if (space > (matches[0]?.end ?? start)) end = space;
	}
	const parts: ExcerptPart[] = [];
	const add = (text: string, isMatch: boolean) => void (text && parts.push({ text, isMatch }));
	let at = start;
	add(start > 0 ? '…' : '', false);
	for (const match of matches) {
		if (match.end > end) break;
		add(text.slice(at, match.start), false);
		add(text.slice(match.start, match.end), true);
		at = match.end;
	}
	add(text.slice(at, end) + (end < text.length ? '…' : ''), false);
	return parts;
}

interface Visitor {
	address: string | undefined;
	/** One page can ask the same thing in several places. */
	asked: Set<string>;
}
const visitors = new AsyncLocalStorage<Visitor>();
/** Searches in `answer` count as those of this address. */
export const withVisitor = <T>(address: string | undefined, answer: () => T): T =>
	visitors.run({ address, asked: new Set() }, answer);
const take = createLimit();

function isLimited(question: string): boolean {
	const visitor = visitors.getStore();
	if (!visitor || visitor.asked.has(question)) return false;
	if (!take('search', visitor.address, PER_MINUTE)) return true;
	visitor.asked.add(question);
	return false;
}

const whole = (value: number | undefined, usual: number, most: number) =>
	value !== undefined && value >= 1 ? Math.min(Math.floor(value), most) : usual;

/** SQLite did not take the query, and the file is fine. */
const isRefused = (error: unknown) =>
	error instanceof Error && 'errcode' in error && error.errcode === 1;

function resultOf({ entry, address }: Wanted, excerpt: ExcerptPart[]): SearchResult {
	// The entry is shared and frozen, and a site can add something of its own to what it gets.
	const own = { ...entry, data: { ...entry.data }, inherited: [...entry.inherited] };
	return { entry: own, title: String(entry.data.title || entry.key), address, excerpt };
}

/** Published entries with all words of the query, for visitors. */
export async function searchSite(
	project: Project,
	{ query: asked, locale, page: wantedPage, limit: wantedLimit }: SearchQuestion,
): Promise<SiteSearch> {
	const query = asked.slice(0, LONGEST_QUERY).replace(/\s+/g, ' ').trim();
	const page = whole(wantedPage, 1, 1_000_000);
	const limit = whole(wantedLimit, 10, MOST_RESULTS);
	const empty: SiteSearch = { status: 'found', query, results: [], total: 0, page, pages: 1 };
	const read = await wordsOf(locale);
	const stems = [...new Set(read(query).map(({ stem }) => stem))].slice(0, MOST_WORDS);
	if (stems.length === 0) return empty;
	if (isLimited(JSON.stringify([stems, locale]))) return { ...empty, status: 'limited' };
	await updateSearch(project);
	const index = indexOf(project.root);
	const { wanted, marks, store } = index;
	if (index.isBroken) return { ...empty, status: 'preparing' };
	if (!store) return wanted.size === 0 ? empty : { ...empty, status: 'preparing' };
	const missing = wanted.size - marks.size;
	const isPreparing = (total: number) => missing > 0 && (total === 0 || missing > wanted.size / 10);
	try {
		const { found, total } = store.find(stems, locale, limit, (page - 1) * limit);
		if (isPreparing(total)) return { ...empty, status: 'preparing' };
		const all = new Set(stems);
		const results = found.flatMap(({ name, text }): SearchResult[] => {
			const place = wanted.get(name);
			if (!place) return [];
			return [resultOf(place, excerptOf(text, read, all))];
		});
		return { ...empty, results, total, pages: Math.max(1, Math.ceil(total / limit)) };
	} catch (error) {
		if (isRefused(error)) {
			logError(error);
			return empty;
		}
		fail(index, project.root, error);
		index.failedAt = -Infinity;
		// Makes it again. The visitor does not wait for that.
		void updateSearch(project);
		return { ...empty, status: 'preparing' };
	}
}

/**
 * Entries that can be found, for a canvas without a query. They look like an answer: the first word
 * of each text is the one that was found.
 */
export async function sampleSearch(
	project: Project,
	{ locale, page: wantedPage, limit: wantedLimit }: Omit<SearchQuestion, 'query'>,
): Promise<SiteSearch> {
	const page = whole(wantedPage, 1, 1_000_000);
	const limit = whole(wantedLimit, 10, MOST_RESULTS);
	const read = await wordsOf(locale);
	await updateSearch(project);
	const places = [...indexOf(project.root).wanted.values()].filter(
		({ entry }) => entry.locale === locale,
	);
	const results = await outside(() =>
		Promise.all(
			places.slice((page - 1) * limit, page * limit).map(async (place) => {
				const text = await findPageText(project, place.entry);
				const [first] = read(text.slice(0, LENGTH));
				return resultOf(place, excerptOf(text, read, new Set(first && [first.stem])));
			}),
		),
	);
	const total = places.length;
	const pages = Math.max(1, Math.ceil(total / limit));
	return { status: 'found', query: '', results, total, page, pages };
}
