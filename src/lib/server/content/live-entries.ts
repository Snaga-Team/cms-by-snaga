import { AsyncLocalStorage } from 'node:async_hooks';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { changeMark, freeze, isMissing, readPublic } from '../storage/files.ts';
import { hiddenLocales } from '../settings/hidden-locales.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections } from '../storage/collections.ts';
import { inherit, inheritedFields, originOnly, withoutBases } from './translations.ts';
import {
	type Entry,
	type EntryData,
	type EntryRef,
	type Project,
	listEntries,
	listRefs,
	loadEntries,
	loadEntry,
	readTree,
} from './entry-files.ts';
import { readAddresses } from './addresses.ts';

/** Something with a page on the site, at its public path. */
interface LivePlace {
	readonly entry: LiveEntry;
	readonly address: string;
	readonly modified: number;
}
/** Shared by everybody, so it is frozen. */
interface LiveList {
	readonly places: readonly LivePlace[];
	readonly at: ReadonlyMap<string, readonly LivePlace[]>;
}
type Read = (project: Project) => Promise<LivePlace[]>;

/** By the folder of the site. */
const visits = new AsyncLocalStorage<Map<string, Promise<LiveList>>>();
let reads = 0;
/** How many times all entries of a site were gone through. */
export const liveReads = () => reads;

/**
 * Everything on the page of one visit sees the same list of live entries. Only for a visit of the
 * site, which changes nothing: after a change the list would be the old one.
 */
export const inVisit = <T>(answer: () => T): T => visits.run(new Map(), answer);

function shareLive(project: Project, read: Read): Promise<LiveList> {
	const visit = visits.getStore();
	const known = visit?.get(project.root);
	if (known) return known;
	const list = findList(project, read);
	visit?.set(project.root, list);
	return list;
}

/** How long a change that was made past the CMS can stay unseen. */
const TRUSTED = 1000;

interface Kept {
	/** Languages and their addresses: the same files make another list with other ones. */
	sites: string;
	/** Of the files that the list was made from. */
	stamp: string;
	list: LiveList;
	/** When the files were last compared, and `changeMark` of that moment. */
	at: number;
	mark: number | undefined;
}
const kept = new Map<string, Kept>();
/** Visits that come together wait for one look at the files. */
const looking = new Map<string, { sites: string; mark: number; list: Promise<LiveList> }>();

function findList(project: Project, read: Read): Promise<LiveList> {
	const { root, config } = project;
	const sites = JSON.stringify([config.sites, [...hiddenLocales(root)].sort()]);
	const mark = changeMark();
	const known = kept.get(root);
	if (
		mark !== undefined &&
		known?.mark === mark &&
		known.sites === sites &&
		performance.now() - known.at < TRUSTED
	) {
		return Promise.resolve(known.list);
	}
	const other = looking.get(root);
	if (other && other.mark === mark && other.sites === sites) return other.list;
	const list = look(project, read, sites, mark);
	if (mark === undefined) return list;
	const own = { sites, mark, list };
	looking.set(root, own);
	const forget = () => void (looking.get(root) === own && looking.delete(root));
	list.then(forget, forget);
	return list;
}

async function look(
	project: Project,
	read: Read,
	sites: string,
	mark: number | undefined,
): Promise<LiveList> {
	const { root } = project;
	const at = performance.now();
	// Before the files are read: a change in between makes the next stamp another one.
	const { stamp, newest } = await stampOf(root);
	const known = kept.get(root);
	if (known?.stamp === stamp && known.sites === sites) {
		kept.set(root, { ...known, at, mark });
		return known.list;
	}
	reads++;
	const places = await read(project);
	freeze(places);
	const list = { places, at: Map.groupBy(places, ({ address }) => address) };
	// Two edits in one tick of the file system clock look the same, as in `readYamlCached`.
	if (Date.now() - newest > 1000) kept.set(root, { sites, stamp, list, at, mark });
	return list;
}

/** Everything that addresses and live values are made from. */
const SOURCES = ['collections', 'blueprints/collections', 'fieldsets', 'content'];

async function stampOf(root: string): Promise<{ stamp: string; newest: number }> {
	const paths: string[] = [];
	const walk = async (folder: string): Promise<void> => {
		const items = await readdir(join(root, folder), { withFileTypes: true }).catch((error) => {
			if (isMissing(error)) return [];
			throw error;
		});
		for (const item of items) {
			// Deleted entries and drafts are not on the site.
			if (item.name.startsWith('.') || item.name.endsWith('.draft.yaml')) continue;
			const path = `${folder}/${item.name}`;
			const isFolder =
				item.isDirectory() ||
				(item.isSymbolicLink() &&
					(await stat(join(root, path)).catch(() => undefined))?.isDirectory());
			if (isFolder) await walk(path);
			else paths.push(path);
		}
	};
	await Promise.all(SOURCES.map(walk));
	paths.sort();
	const stamps: string[] = [];
	let newest = 0;
	// In parts: opening thousands of files at once can hit the limit of the system.
	for (let start = 0; start < paths.length; start += 100) {
		const part = paths.slice(start, start + 100).map(async (path) => {
			const file = await stat(join(root, path)).catch((error: unknown) => {
				if (isMissing(error)) return undefined;
				throw error;
			});
			if (file) newest = Math.max(newest, file.ctimeMs);
			return `${path} ${file?.ino} ${file?.size} ${file?.mtimeMs} ${file?.ctimeMs}`;
		});
		stamps.push(...(await Promise.all(part)));
	}
	return { stamp: stamps.join('\n'), newest };
}

/** Live values as the site shows them. */
export interface LiveValues {
	locale: string;
	/** An empty field of a translation has the value of the origin. */
	data: EntryData;
	/** Names of those fields. */
	inherited: string[];
}

export interface LiveEntry extends EntryRef, LiveValues {}

/** What the site shows for one locale. `origin` is undefined for the origin itself. */
export const showLive = (
	data: EntryData,
	origin: { data: EntryData | undefined } | undefined,
	locked: ReadonlySet<string>,
): Pick<LiveValues, 'data' | 'inherited'> =>
	origin
		? {
				data: inherit(data, origin.data, locked),
				inherited: inheritedFields(data, origin.data, locked),
			}
		: { data: withoutBases(data), inherited: [] };

/** Everything with a page on the site, with its public path. */
export const listLiveEntries = async (project: Project): Promise<readonly LivePlace[]> =>
	(await shareLive(project, readLiveEntries)).places;

/**
 * The same before a change that needs a free address. The site leaves out what it cannot read, but
 * its address is not free, so here it is an error.
 */
export async function requireLiveEntries(project: Project): Promise<readonly LivePlace[]> {
	for (const { handle, route } of await listCollections(project.root)) {
		if (route) await listEntries(project.root, handle);
	}
	await readTree(project.root);
	return listLiveEntries(project);
}

async function readLiveEntries(project: Project): Promise<LivePlace[]> {
	const found: LivePlace[] = [];
	for (const collection of await listCollections(project.root)) {
		if (!collection.route) continue;
		const refs = await listRefs(project.root, collection.handle);
		const entries = await loadEntries(project.root, refs, (root, ref) =>
			loadEntry(root, ref, readPublic),
		);
		const addresses = await readAddresses(project, collection, undefined, entries, readPublic);
		const locked = originOnly(await readBlueprint(project.root, collection));
		const isOrigin = ({ locale }: Entry) => locale === project.config.sites[0]!.locale;
		const origins = new Map(entries.filter(isOrigin).map(({ key, live }) => [key, live?.data]));
		for (const entry of entries) {
			const { key, locale, live } = entry;
			const address = live && addresses.live({ key, locale }, live.data.slug);
			if (!address) continue;
			const ref = { collection: collection.handle, key, locale };
			const origin = isOrigin(entry) ? undefined : { data: origins.get(key) };
			const shown = showLive(live.data, origin, locked);
			found.push({ entry: { ...ref, ...shown }, address, modified: live.modified });
		}
	}
	return found;
}

/** Live versions behind a public URL. More than one only if files were edited by hand. */
export const findLiveEntries = async (project: Project, address: string): Promise<LiveEntry[]> =>
	((await shareLive(project, readLiveEntries)).at.get(address) ?? []).map(({ entry }) => entry);
