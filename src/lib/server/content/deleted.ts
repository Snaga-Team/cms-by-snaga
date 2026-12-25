import { randomUUID } from 'node:crypto';
import { access, mkdir, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { z } from 'zod';
import type { Cleanup } from '../cleanup.ts';
import { PAGES } from '../../admin-path.ts';
import { checkFields } from '../blueprints/field-checks.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { checkAddresses, readAddresses } from './addresses.ts';
import {
	contentFolder,
	entryPath,
	listDeletedKeys,
	listRefs,
	loadEntry,
	parseEntryFileName,
	readTree,
	requireNames,
	serialize,
	writeTree,
	type Entry,
	type EntryRef,
	type Project,
} from './entry-files.ts';
import { EntryConflictError, EntryNotFoundError, InvalidFieldsError } from './entry-errors.ts';
import { findLiveEntries } from './live-entries.ts';
import type { SeenVersions } from './entry-types.ts';
import { inWriteQueue, listFiles, readYaml, writeFileAtomic } from '../storage/files.ts';
import { placePage, withoutPage, type Tree } from './tree.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Deleted');

/**
 * A deleted entry is a folder `content/.deleted/<collection>/<key>` with the files of the entry and
 * a note about the deletion. The note is written last and removed first, so a folder without it is
 * a move that was cut off: its files belong back in the collection.
 */
const NOTE = 'deleted.yaml';
export const DAY = 24 * 60 * 60 * 1000;
export const KEPT_DAYS = 30;

/** Where a page was in the tree. */
const placeSchema = z.strictObject({
	parent: z.string().optional(),
	/** Among the pages of the same parent. */
	index: z.number().int().min(0),
});
const noteSchema = z.strictObject({
	deleted: z.iso.datetime(),
	by: z.string().optional(),
	place: placeSchema.optional(),
});
type Place = z.infer<typeof placeSchema>;

type Target = Pick<EntryRef, 'collection' | 'key'>;
/**
 * Throws when the person may not do this to every locale of the entry, or to the live pages that
 * get another address because of it.
 */
type Guard = (locales: string[], moved?: EntryRef[]) => void;

export interface DeletedEntry extends Target {
	deletedAt: string;
	expires: string;
	/** Id of the person. */
	by: string | undefined;
	/** One for each locale. */
	versions: Entry[];
	place: Place | undefined;
}

/** The name is in use: by a deleted entry when deleting, by a file made by hand when restoring. */
export class KeyTakenError extends Error {
	override name = 'KeyTakenError';
}

export interface TakenAddress {
	locale: string;
	slug: string;
	address: string;
}

export class AddressesTakenError extends Error {
	override name = 'AddressesTakenError';
	readonly taken: TakenAddress[];
	constructor(taken: TakenAddress[]) {
		super(taken.map(({ address }) => `${address} is already used`).join('. '));
		this.taken = taken;
	}
}

const folderOf = (root: string, { collection, key }: Target) =>
	contentFolder(root, { collection, key, deleted: true });

const exists = (path: string) =>
	access(path).then(
		() => true,
		() => false,
	);

const filesOf = async (folder: string, key: string) =>
	(await listFiles(folder)).filter((file) => parseEntryFileName(file)?.key === key);

const refsOf = async (root: string, { collection, key }: Target, deleted: boolean) =>
	(await listRefs(root, collection, deleted ? key : undefined)).filter((ref) => ref.key === key);

const loadAll = async (root: string, refs: EntryRef[]) =>
	(await Promise.all(refs.map((ref) => loadEntry(root, ref)))).filter((v) => v !== undefined);

/** Undefined for an unknown name, an unfinished move and an entry whose time is over. */
export async function readDeleted(
	root: string,
	target: Target,
	now = Date.now(),
): Promise<DeletedEntry | undefined> {
	if (!/^[a-z0-9-]+$/.test(target.key)) return undefined;
	const note = await readYaml(join(folderOf(root, target), NOTE), noteSchema);
	if (!note) return undefined;
	const expires = Date.parse(note.data.deleted) + KEPT_DAYS * DAY;
	if (expires <= now) return undefined;
	const versions = await loadAll(root, await refsOf(root, target, true));
	if (versions.length === 0) return undefined;
	const { deleted, by, place } = note.data;
	const times = { deletedAt: deleted, expires: new Date(expires).toISOString() };
	return { ...target, ...times, by, versions, place };
}

const brothersOf = (tree: Tree, parent: string | undefined) =>
	tree.filter((page) => page.parent === parent).map(({ key }) => key);

/** The tree with the deleted page back in its place, or at the top level if the parent is gone. */
export function treeWith(tree: Tree, { key, place }: Pick<DeletedEntry, 'key' | 'place'>): Tree {
	const { parent, index = Infinity } = place ?? {};
	return (
		placePage(tree, key, parent, brothersOf(tree, parent)[index]) ??
		placePage(tree, key, undefined) ??
		tree
	);
}

/** The last deleted first. */
export async function listDeleted(root: string, collection: string): Promise<DeletedEntry[]> {
	const found: DeletedEntry[] = [];
	for (const key of await listDeletedKeys(root, collection)) {
		try {
			const entry = await readDeleted(root, { collection, key });
			if (entry) found.push(entry);
		} catch (error) {
			// One broken file must not hide the others.
			logError(error);
		}
	}
	return found.sort((a, b) => (a.deletedAt < b.deletedAt ? 1 : -1));
}

/** Moves the files of an unfinished move back. Never replaces a file that is already there. */
async function putBack(root: string, target: Target): Promise<void> {
	const folder = folderOf(root, target);
	for (const file of await filesOf(folder, target.key)) {
		const path = join(contentFolder(root, target), file);
		if (await exists(path)) {
			logError(`${path} exists, so its deleted copy stays in ${folder}`);
			return;
		}
		await rename(join(folder, file), path);
	}
	await rm(folder, { recursive: true, force: true });
}

/**
 * Moves the whole entry with its translations and drafts to Deleted. `seen` has the versions of
 * every locale the person saw.
 */
export function deleteEntry(
	project: Project,
	target: Target,
	seen: Record<string, SeenVersions>,
	by: string,
	guard: Guard,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root, config } = project;
		const [site] = config.sites;
		await requireNames(project, { ...target, locale: site!.locale });
		const refs = await refsOf(root, target, false);
		if (refs.length === 0) throw new EntryNotFoundError('Entry not found');
		guard(refs.map(({ locale }) => locale));
		for (const { locale } of config.sites) {
			const current = await loadEntry(root, { ...target, locale });
			const known = Object.hasOwn(seen, locale) ? seen[locale] : undefined;
			if (current?.live?.version !== known?.live || current?.draft?.version !== known?.draft) {
				throw new EntryConflictError(current);
			}
		}
		// Pages inside it go to the top level.
		const tree = target.collection === PAGES ? (await readTree(root)).tree : undefined;
		const next = tree && withoutPage(tree, target.key);
		let place: Place | undefined;
		if (next) {
			const { moved, taken } = await checkAddresses(project, { tree: next, deleted: target });
			guard([], moved);
			if (taken) throw taken;
			const parent = tree.find(({ key }) => key === target.key)?.parent;
			place = { ...(parent && { parent }), index: brothersOf(tree, parent).indexOf(target.key) };
		}

		const folder = folderOf(root, target);
		if (await exists(folder)) throw new KeyTakenError('Already in Deleted');
		const source = contentFolder(root, target);
		const files = await filesOf(source, target.key);
		try {
			await mkdir(folder, { recursive: true });
			for (const file of files) await rename(join(source, file), join(folder, file));
			const note = { deleted: new Date().toISOString(), by, ...(place && { place }) };
			await writeFileAtomic(join(folder, NOTE), stringify(note));
			// Last: a page without files is left out of the tree anyway.
			if (next) await writeTree(root, next);
		} catch (error) {
			// If this fails too, the next start of the server finishes it.
			await putBack(root, target).catch(logError);
			throw error;
		}
	});
}

/**
 * Every locale returns as a draft with what was edited last. `slugs` has new ones for addresses
 * that something else uses now.
 */
export function restoreEntry(
	project: Project,
	target: Target,
	slugs: Record<string, string>,
	guard: Guard,
): Promise<DeletedEntry> {
	return inWriteQueue(async () => {
		const { root } = project;
		const entry = await readDeleted(root, target);
		if (!entry) throw new EntryNotFoundError('Entry not found');
		const { versions } = entry;
		const collection = await requireNames(project, versions[0]!);
		guard(versions.map(({ locale }) => locale));
		if ((await refsOf(root, target, false)).length > 0) {
			throw new KeyTakenError('Another entry has the same file name');
		}

		const tree = target.collection === PAGES && treeWith((await readTree(root)).tree, entry);
		const addresses = await readAddresses(project, collection, tree || undefined);
		const blueprint = await readBlueprint(root, collection);
		const taken: TakenAddress[] = [];
		const drafts = versions.map((version) => {
			const { data } = (version.draft ?? version.live)!;
			const slug = Object.hasOwn(slugs, version.locale) ? slugs[version.locale] : undefined;
			return { version, slug, data: slug === undefined ? data : { ...data, slug } };
		});
		for (const { version, slug, data } of drafts) {
			const { locale } = version;
			const wrong =
				slug !== undefined &&
				checkFields(blueprint, data, 'draft').find(({ handle }) => handle === 'slug');
			if (slug === '' || wrong) {
				const message = wrong ? wrong.message : 'Slug is required';
				throw new InvalidFieldsError([{ handle: `slug.${locale}`, message }]);
			}
			const address = addresses.planned(version, data.slug);
			if (address && (await findLiveEntries(project, address)).length > 0) {
				taken.push({ locale, slug: data.slug!, address });
			}
		}
		if (taken.length > 0) throw new AddressesTakenError(taken);

		// Still in Deleted: if this is cut off, Restore can be repeated.
		for (const { version, slug, data } of drafts) {
			const live = entryPath(root, version, 'live');
			const draft = entryPath(root, version, 'draft');
			if (slug !== undefined) await writeFileAtomic(draft, serialize(data));
			else if (!version.draft) await rename(live, draft);
			await rm(live, { force: true });
		}
		// A deleted language can come back later, and its page must not go live by itself.
		for (const ref of await listRefs(root, target.collection, target.key, { all: true })) {
			if (versions.some(({ locale }) => locale === ref.locale)) continue;
			const live = entryPath(root, ref, 'live');
			const draft = entryPath(root, ref, 'draft');
			if (await exists(draft)) await rm(live, { force: true });
			else await rename(live, draft);
		}
		if (tree) await writeTree(root, tree);
		// From here the entry is not deleted, and `putBack` can be repeated.
		await rm(join(folderOf(root, target), NOTE));
		await putBack(root, target);
		return entry;
	});
}

/** One step, so a removal that was cut off cannot look like an unfinished move. */
async function erase(root: string, { collection, key }: Target): Promise<void> {
	const folder = folderOf(root, { collection, key });
	const doomed = join(folder, '..', `.${key}.${randomUUID()}.tmp`);
	await rename(folder, doomed);
	await rm(doomed, { recursive: true });
}

export function eraseEntry(project: Project, target: Target, guard: Guard): Promise<void> {
	return inWriteQueue(async () => {
		const entry = await readDeleted(project.root, target);
		if (!entry) throw new EntryNotFoundError('Entry not found');
		guard(entry.versions.map(({ locale }) => locale));
		await erase(project.root, target);
	});
}

/**
 * Finishes what was cut off and removes entries whose time is over. A folder that cannot be read is
 * left alone.
 */
export function cleanDeleted(root: string, now = Date.now()): Promise<void> {
	return inWriteQueue(async () => {
		const trash = join(root, 'content/.deleted');
		for (const collection of await listFiles(trash)) {
			if (!/^[a-z0-9_-]+$/.test(collection)) continue;
			for (const name of await listFiles(join(trash, collection))) {
				try {
					if (/^\..*\.tmp$/.test(name)) {
						await rm(join(trash, collection, name), { recursive: true });
					}
					if (!/^[a-z0-9-]+$/.test(name)) continue;
					const target = { collection, key: name };
					const note = await readYaml(join(folderOf(root, target), NOTE), noteSchema);
					if (!note) await putBack(root, target);
					else if (Date.parse(note.data.deleted) + KEPT_DAYS * DAY <= now)
						await erase(root, target);
				} catch (error) {
					logError(error);
				}
			}
		}
	});
}

export const registerDeletedEntriesCleanup = (cleanup: Cleanup, { root }: Project) =>
	cleanup.daily(() => cleanDeleted(root));
