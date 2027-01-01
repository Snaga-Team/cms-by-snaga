import type { EntryData, EntryRef, Entry, Project, Versions } from './entry-types.ts';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { stringify } from 'yaml';
import { z } from 'zod';
import type { SnagaConfig } from '../../index.ts';
import { PAGES } from '../../admin-path.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import {
	isBrokenFile,
	listFiles,
	logBrokenFile,
	readYaml,
	readYamlCached,
	writeFileAtomic,
} from '../storage/files.ts';
import { hiddenLocales } from '../settings/hidden-locales.ts';
import { BASES, withoutBases } from './translations.ts';
import { buildTree, serializeTree, treeSchema, type Placed, type Tree } from './tree.ts';
import { EntryNotFoundError } from './entry-errors.ts';

/** Shared by all locales. One file, so moving a whole branch is one write. */
export const TREE_PATH = `content/${PAGES}/tree.yaml`;

/** Slug of the page behind the address of the site itself. */
export const HOME = '/';

/** Minimum any entry file must satisfy. Field rules come from the blueprint, not from here. */
export const entryDataSchema = z.looseObject({
	title: z.string().optional(),
	slug: z.string().optional(),
}) satisfies z.ZodType<EntryData>;

/** `<key>.<locale>.yaml` is the live version, `<key>.<locale>.draft.yaml` the working one. */
export function parseEntryFileName(file: string) {
	const match = /^([a-z0-9-]+)\.([a-z]{2}(?:-[A-Z]{2})?)(\.draft)?\.yaml$/.exec(file);
	if (!match) return undefined;
	return { key: match[1]!, locale: match[2]!, draft: match[3] !== undefined };
}

/** A collection keeps its entries side by side, a deleted entry has a folder of its own. */
export function contentFolder(
	root: string,
	{ collection, key, deleted }: Omit<EntryRef, 'locale'>,
): string {
	return deleted
		? join(root, 'content/.deleted', collection, key)
		: join(root, 'content', collection);
}

export function entryPath(root: string, ref: EntryRef, version: 'live' | 'draft'): string {
	const suffix = version === 'draft' ? '.draft.yaml' : '.yaml';
	return join(contentFolder(root, ref), `${ref.key}.${ref.locale}${suffix}`);
}

/** Undefined when there is neither file. */
export async function loadVersions(
	path: (version: 'live' | 'draft') => string,
	read: typeof readYaml = readYaml,
): Promise<Versions | undefined> {
	// Draft first: publishing moves it to live, so the opposite order could miss both.
	const draft = await read(path('draft'), entryDataSchema);
	const live = await read(path('live'), entryDataSchema);
	if (!live) return draft && { state: 'draft', draft };
	if (!draft) return { state: 'published', live };
	const isSame = isDeepStrictEqual(withoutBases(live.data), withoutBases(draft.data));
	return { state: isSame ? 'published' : 'unpublished-changes', live, draft };
}

/** Expects a checked reference: names from a request go through `readEntry`. */
export async function loadEntry(
	root: string,
	ref: EntryRef,
	read: typeof readYaml = readYaml,
): Promise<Entry | undefined> {
	const versions = await loadVersions((version) => entryPath(root, ref, version), read);
	const { collection, key, locale, deleted } = ref;
	return versions && { collection, key, locale, ...(deleted && { deleted }), ...versions };
}

/**
 * Of the entries in the collection, or of one deleted entry. `all`: also translations of a deleted
 * language. They go along with changes of the whole entry, but nobody sees them.
 */
export async function listRefs(
	root: string,
	collection: string,
	deletedKey?: string,
	{ all = false } = {},
): Promise<EntryRef[]> {
	const hidden = all ? undefined : hiddenLocales(root);
	const refs = new Map<string, EntryRef>();
	const deleted = deletedKey === undefined ? {} : { deleted: true };
	const folder = contentFolder(root, { collection, key: deletedKey ?? '', ...deleted });
	for (const file of await listFiles(folder)) {
		const name = parseEntryFileName(file);
		if (!name || hidden?.has(name.locale)) continue;
		const { key, locale } = name;
		refs.set(`${key}.${locale}`, { collection, key, locale, ...deleted });
	}
	return [...refs.values()];
}

export const listDeletedKeys = async (root: string, collection: string) =>
	(await listFiles(join(root, 'content/.deleted', collection))).filter((name) =>
		/^[a-z0-9-]+$/.test(name),
	);

/**
 * `collection` must come from `listCollections`, not directly from a request. Stops at a file that
 * cannot be read, so it is right for checks before a change. For a list take `listShownEntries`.
 */
export async function listEntries(root: string, collection: string): Promise<Entry[]> {
	return loadEntries(root, await listRefs(root, collection));
}

/** For screens: an entry with a file that cannot be read is among the others, with a mark. */
export const listShownEntries = async (root: string, collection: string): Promise<Entry[]> =>
	loadEntries(root, await listRefs(root, collection), loadShownEntry);

/**
 * What the address of an entry depends on: a page needs the pages above it, another entry only its
 * own locales. For screens, as `listShownEntries`.
 */
export const listNearEntries = async (
	root: string,
	collection: string,
	key: string,
): Promise<Entry[]> =>
	collection === PAGES
		? listShownEntries(root, collection)
		: loadEntries(
				root,
				(await listRefs(root, collection)).filter((ref) => ref.key === key),
				loadShownEntry,
			);

/** All locales of one entry. */
export const listVersionsOf = async (
	root: string,
	{ collection, key }: Pick<EntryRef, 'collection' | 'key'>,
): Promise<Entry[]> =>
	loadEntries(
		root,
		(await listRefs(root, collection)).filter((ref) => ref.key === key),
	);

export async function loadShownEntry(root: string, ref: EntryRef): Promise<Entry | undefined> {
	try {
		return await loadEntry(root, ref, readYamlCached);
	} catch (error) {
		logBrokenFile(error);
	}
	const read = async (version: 'live' | 'draft') => {
		const path = entryPath(root, ref, version);
		try {
			return { file: await readYamlCached(path, entryDataSchema) };
		} catch (error) {
			if (!isBrokenFile(error)) throw error;
			const { mtimeMs } = await stat(path);
			return { empty: { data: {}, version: '', modified: mtimeMs } };
		}
	};
	const [draft, live] = [await read('draft'), await read('live')];
	const isThere = ({ file, empty }: typeof live) => (file ?? empty) !== undefined;
	const { collection, key, locale } = ref;
	const files = { live: live.file, draft: draft.file };
	// One of the two is always there.
	if (!files.live && !files.draft) {
		if (live.empty) files.live = live.empty;
		else files.draft = draft.empty;
	}
	return {
		collection,
		key,
		locale,
		state: !isThere(live) ? 'draft' : isThere(draft) ? 'unpublished-changes' : 'published',
		...(files.live && { live: files.live }),
		...(files.draft && { draft: files.draft }),
		broken: true,
	};
}

export async function loadEntries(
	root: string,
	refs: EntryRef[],
	load = (root: string, ref: EntryRef) => loadEntry(root, ref, readYamlCached),
): Promise<Entry[]> {
	const entries: (Entry | undefined)[] = [];
	// In parts: opening thousands of files at once can hit the limit of the system.
	for (let start = 0; start < refs.length; start += 100) {
		const part = refs.slice(start, start + 100);
		entries.push(...(await Promise.all(part.map((ref) => load(root, ref)))));
	}
	return entries.filter((entry) => entry !== undefined);
}

/** Checks names before they become a path. */
export async function requireCollection(
	{ root, config }: Project,
	{ collection, locale }: Omit<EntryRef, 'key'>,
): Promise<Collection> {
	const found = (await listCollections(root)).find(({ handle }) => handle === collection);
	if (!found || !config.sites.some((site) => site.locale === locale)) {
		throw new EntryNotFoundError('Entry not found');
	}
	return found;
}

export async function requireNames(project: Project, ref: EntryRef): Promise<Collection> {
	if (!/^[a-z0-9-]+$/.test(ref.key)) throw new EntryNotFoundError('Entry not found');
	return requireCollection(project, ref);
}

export async function readEntry(project: Project, ref: EntryRef): Promise<Entry | undefined> {
	await requireNames(project, ref);
	return loadEntry(project.root, ref);
}

/** What people call the entry: from the draft, if there is one. */
export function titleOf({ key, draft, live }: Entry): string {
	const { title } = (draft ?? live)!.data;
	return typeof title === 'string' && title ? title : key;
}

/** The tree of pages. `version` is undefined while there is no file. */
export async function readTree(
	root: string,
	read: typeof readYaml = readYaml,
): Promise<{ tree: Placed[]; version: string | undefined }> {
	const file = await read(join(root, TREE_PATH), treeSchema);
	const keys = (await listRefs(root, PAGES)).map(({ key }) => key);
	return { tree: buildTree(file?.data ?? [], new Set(keys)), version: file?.version };
}

export const writeTree = (root: string, tree: Tree) =>
	writeFileAtomic(join(root, TREE_PATH), serializeTree(tree));

export const sameRef = (a: EntryRef, b: EntryRef) =>
	a.collection === b.collection && a.key === b.key && a.locale === b.locale;

/** The same data always gives the same text: title, slug, the rest by name, notes of the CMS. */
export function serialize(data: EntryData): string {
	const { title, slug, [BASES]: bases, ...rest } = data;
	const sorted = Object.entries(rest).sort(([a], [b]) => (a < b ? -1 : 1));
	const head = Object.entries({ title, slug }).filter(([, value]) => value !== undefined);
	const tail = bases === undefined ? [] : [[BASES, bases]];
	return stringify(Object.fromEntries([...head, ...sorted, ...tail]), { lineWidth: 0 });
}

export const originOf = ({ config }: Project) => config.sites[0]!.locale;

export const authorsOf = ({ live, draft }: Entry) => [live?.data.author, draft?.data.author];

/** With deleted entries and languages: they can come back, and need an author then. */
async function listAllEntries(root: string): Promise<Entry[]> {
	const lists = [];
	for (const { handle } of await listCollections(root)) {
		const all = { all: true };
		lists.push(await loadEntries(root, await listRefs(root, handle, undefined, all)));
		for (const key of await listDeletedKeys(root, handle)) {
			lists.push(await loadEntries(root, await listRefs(root, handle, key, all)));
		}
	}
	return lists.flat();
}

/** Translations of one entry count once. */
export async function countEntriesBy(root: string, author: string): Promise<number> {
	const own = (await listAllEntries(root)).filter((entry) => authorsOf(entry).includes(author));
	return new Set(own.map(({ collection, key }) => `${collection}/${key}`)).size;
}

/**
 * Runs inside the write queue. Repeating it after a failure continues where it stopped: files that
 * already have the new author are skipped.
 */
export async function reassignEntries(root: string, from: string, to: string): Promise<void> {
	for (const entry of await listAllEntries(root)) {
		for (const version of ['live', 'draft'] as const) {
			if (entry[version]?.data.author !== from) continue;
			const path = entryPath(root, entry, version);
			const file = await readYaml(path, entryDataSchema);
			if (file) await writeFileAtomic(path, serialize({ ...file.data, author: to }));
		}
	}
}
