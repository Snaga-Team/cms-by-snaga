import { stat as statFile } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { changeMark, freeze, isMissing, readPublic } from '../storage/files.ts';
import { hiddenLocales } from '../settings/hidden-locales.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import { inherit, inheritedFields, originOnly, withoutBases } from './translations.ts';
import { listEntries, listRefs, loadEntries, loadEntry, readTree } from './entry-files.ts';
import type { Entry, EntryData, EntryRef, Project } from './entry-types.ts';
import { readAddresses } from './addresses.ts';
import { PAGES } from '../../admin-path.ts';
import { errorLog } from '../log.ts';
import { oncePerVisit } from '../one-visit.ts';

const logError = errorLog('Collections');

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
	/** Published entries of collections without a route, by the handle of the collection. */
	readonly unrouted: ReadonlyMap<string, readonly LiveEntry[]>;
}
interface Found {
	places: LivePlace[];
	unrouted: Map<string, LiveEntry[]>;
}
type Read = (project: Project) => Promise<Found>;

let reads = 0;
/** How many times all entries of a site were gone through. */
export const liveReads = () => reads;

const shareLive = (project: Project, read: Read): Promise<LiveList> =>
	oncePerVisit(`entries ${project.root}`, () => findList(project, read));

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
	const { places, unrouted } = await read(project);
	freeze(places);
	for (const entries of unrouted.values()) freeze(entries);
	const list = { places, unrouted, at: Map.groupBy(places, ({ address }) => address) };
	// Two edits in one tick of the file system clock look the same, as in `readYamlCached`.
	if (Date.now() - newest > 1000) kept.set(root, { sites, stamp, list, at, mark });
	return list;
}

/** Everything that addresses and live values are made from. */
const SOURCES = ['collections', 'blueprints/collections', 'fieldsets', 'content'];

/** Opening thousands of files at once can hit the limit of the system. */
const AT_ONCE = 100;

/** Callbacks take half the time of promises here, and visitors wait for thousands of files. */
const stampsOf = (root: string, paths: string[]) =>
	new Promise<{ stamps: string[]; newest: number }>((resolve, reject) => {
		const stamps = new Array<string>(paths.length);
		let newest = 0;
		let next = 0;
		let left = paths.length;
		if (left === 0) resolve({ stamps, newest });
		const lookAtNext = () => {
			const place = next++;
			const path = paths[place];
			if (path === undefined) return;
			statFile(`${root}/${path}`, (error, file) => {
				if (error && !isMissing(error)) {
					next = paths.length;
					reject(error);
					return;
				}
				if (!error) newest = Math.max(newest, file.ctimeMs);
				stamps[place] = error
					? path
					: `${path} ${file.ino} ${file.size} ${file.mtimeMs} ${file.ctimeMs}`;
				if (--left === 0) resolve({ stamps, newest });
				else lookAtNext();
			});
		};
		for (let count = 0; count < AT_ONCE; count++) lookAtNext();
	});

/** Tells one state of the files in these folders from another. Without drafts and deleted files. */
export async function stampOf(
	root: string,
	folders: readonly string[] = SOURCES,
): Promise<{ stamp: string; newest: number }> {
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
	await Promise.all(folders.map(walk));
	paths.sort();
	const { stamps, newest } = await stampsOf(root, paths);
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

async function readLiveEntries(project: Project): Promise<Found> {
	const places: LivePlace[] = [];
	const unrouted = new Map<string, LiveEntry[]>();
	for (const collection of await listCollections(project.root)) {
		if (collection.route) {
			places.push(...(await readPlaces(project, collection)));
			continue;
		}
		try {
			const entries = await readPublished(project.root, collection);
			const show = await shower(project, collection, entries);
			unrouted.set(collection.handle, entries.flatMap(show));
		} catch (error) {
			// Only lists need them, so a broken file here must not stop the whole site.
			logError(error);
		}
	}
	return { places, unrouted };
}

const readPublished = async (root: string, { handle }: Collection) =>
	loadEntries(root, await listRefs(root, handle), (root, ref) => loadEntry(root, ref, readPublic));

/** Tells what the site has for an entry. `entries`: all of the collection. */
async function shower(project: Project, collection: Collection, entries: readonly Entry[]) {
	const locked = originOnly(await readBlueprint(project.root, collection));
	const isOrigin = ({ locale }: Entry) => locale === project.config.sites[0]!.locale;
	const origins = new Map(entries.filter(isOrigin).map(({ key, live }) => [key, live?.data]));
	return (entry: Entry): LiveEntry[] => {
		const { key, locale, live } = entry;
		if (!live) return [];
		const origin = isOrigin(entry) ? undefined : { data: origins.get(key) };
		const ref = { collection: collection.handle, key, locale };
		return [{ ...ref, ...showLive(live.data, origin, locked) }];
	};
}

async function readPlaces(project: Project, collection: Collection): Promise<LivePlace[]> {
	const entries = await readPublished(project.root, collection);
	const addresses = await readAddresses(project, collection, undefined, entries, readPublic);
	const show = await shower(project, collection, entries);
	return entries.flatMap((one) => {
		const { key, locale, live } = one;
		const address = live && addresses.live({ key, locale }, live.data.slug);
		return address ? show(one).map((entry) => ({ entry, address, modified: live.modified })) : [];
	});
}

/** The same list answers with the same array, so its order can be kept with it too. */
const chosen = new WeakMap<LiveList, Map<string, readonly LiveEntry[]>>();
/**
 * Published entries of a collection in one language, in no order. Of a collection with a route only
 * those that have a page. None for pages, which are a tree, and for a collection that is gone.
 */
export async function listLiveIn(
	project: Project,
	handle: string,
	locale: string,
): Promise<readonly LiveEntry[]> {
	if (handle === PAGES) return [];
	const live = await shareLive(project, readLiveEntries);
	const known = chosen.get(live) ?? new Map<string, readonly LiveEntry[]>();
	chosen.set(live, known);
	const name = `${handle} ${locale}`;
	const before = known.get(name);
	if (before) return before;
	const entries = live.unrouted.get(handle) ?? live.places.map(({ entry }) => entry);
	const found = entries.filter((one) => one.collection === handle && one.locale === locale);
	known.set(name, found);
	return found;
}

/** Live versions behind a public URL. More than one only if files were edited by hand. */
export const findLiveEntries = async (project: Project, address: string): Promise<LiveEntry[]> =>
	((await shareLive(project, readLiveEntries)).at.get(address) ?? []).map(({ entry }) => entry);
