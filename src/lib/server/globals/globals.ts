import { join } from 'node:path';
import { z } from 'zod';
import type { Access } from '../access/access.ts';
import type { Area } from '../content/deleted-folders.ts';
import { readGlobalBlueprint } from '../blueprints/blueprint-read.ts';
import { type Blueprint } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { loadVersions, originOf, type EntryData, type Project } from '../content/entry-files.ts';
import { showLive, type LiveValues } from '../content/live-entries.ts';
import type { Versions } from '../content/entry-types.ts';
import { listFiles, readPublic, readYaml, readYamlCached } from '../storage/files.ts';
import { hiddenLocales } from '../settings/hidden-locales.ts';
import { editedIn } from '../visual/preview-request.ts';
import { originOnly } from '../content/translations.ts';
import type { SetChange } from './globals-types.ts';

/**
 * Something that many pages share: a global set or a menu. It is one folder, `<area>/<handle>`: one
 * file names it, `<locale>.yaml` has the live values and `<locale>.draft.yaml` the working ones, as
 * an entry does. Drafts, translations, the review and deletion are the same for both.
 */
export interface SetKind {
	/** The folder and the API address. */
	area: Exclude<Area, 'taxonomies' | 'forms'>;
	/** The file with the title. */
	file: string;
	/** The locale in the names of the files with values. Templates and shared sections have variants there. */
	part?: RegExp;
	/** What people call it, such as `global set`. */
	thing: string;
	/** Fields for all of the given values: a menu has some for every item. */
	readBlueprint(root: string, handle: string, data: EntryData[]): Promise<Blueprint>;
	/** Rules that fields do not cover. */
	check(root: string, handle: string, data: EntryData): Promise<FieldError[]>;
	/** Says for people what changes on the site. */
	describe(
		project: Project,
		access: Access,
		locale: string,
		before: EntryData,
		after: EntryData,
		changes: SetChange[],
	): Promise<SetChange[]>;
}

export const GLOBAL_SETS: SetKind = {
	area: 'globals',
	file: 'set.yaml',
	thing: 'global set',
	/** A set without the file has no fields: its values stay, but nobody can edit them. */
	readBlueprint: async (root, handle) =>
		(await readGlobalBlueprint(root, handle)) ?? { title: handle, fields: [] },
	check: async () => [],
	describe: async (_project, _access, _locale, _before, _after, changes) => changes,
};

export const setSchema = z.strictObject({
	title: z.string().min(1),
	/** Comes with the site: listed first, apart from the sets that people add. */
	standard: z.boolean().default(false),
	/** Only of a template: the collection it was made for. */
	collection: z.string().optional(),
});
export interface GlobalSet extends z.infer<typeof setSchema> {
	handle: string;
	version: string;
	modified: number;
}

/** `deleted` is a part of an API address. */
export const isSetHandle = (name: string) => /^[a-z][a-z0-9_]*$/.test(name) && name !== 'deleted';

export const setFolder = (root: string, { area }: SetKind, handle: string) =>
	join(root, area, handle);
export const setPath = (root: string, kind: SetKind, handle: string) =>
	join(setFolder(root, kind, handle), kind.file);
/** Expects a checked handle and a locale of the site. */
export const valuesPath = (
	root: string,
	kind: SetKind,
	handle: string,
	locale: string,
	version: 'live' | 'draft',
) => join(setFolder(root, kind, handle), `${locale}${version === 'draft' ? '.draft' : ''}.yaml`);

/** Undefined for an unknown or a malformed name. */
export async function readSet(
	root: string,
	kind: SetKind,
	handle: string,
	read: typeof readYaml = readYaml,
): Promise<GlobalSet | undefined> {
	if (!isSetHandle(handle)) return undefined;
	const file = await read(setPath(root, kind, handle), setSchema);
	return file && { ...file.data, handle, version: file.version, modified: file.modified };
}

export async function listSets(
	root: string,
	kind: SetKind,
	read: typeof readYaml = readYamlCached,
): Promise<GlobalSet[]> {
	const names = await listFiles(join(root, kind.area));
	const sets = await Promise.all(names.map((name) => readSet(root, kind, name, read)));
	return sets
		.filter((set) => set !== undefined)
		.sort((a, b) => a.title.localeCompare(b.title, 'en'));
}

export const loadSet = (
	root: string,
	kind: SetKind,
	handle: string,
	locale: string,
	read: typeof readYaml = readYaml,
): Promise<Versions | undefined> =>
	loadVersions((version) => valuesPath(root, kind, handle, locale, version), read);

/** By locale, only those that have a file. */
export async function listVersions(
	root: string,
	kind: SetKind,
	handle: string,
	read: typeof readYaml = readYamlCached,
	/** Also a language that is deleted, see `listRefs`. */
	{ all = false } = {},
): Promise<Map<string, Versions>> {
	const found = new Map<string, Versions>();
	const locales = (await listFiles(setFolder(root, kind, handle))).map(
		(name) => /^([^.]+)(?:\.draft)?\.yaml$/.exec(name)?.[1],
	);
	const { part = /^[a-z]{2}(-[A-Z]{2})?$/ } = kind;
	// Other parts are variants, and those are not languages.
	const hidden = all || kind.part ? undefined : hiddenLocales(root);
	for (const locale of new Set(locales)) {
		if (locale && hidden?.has(locale)) continue;
		const versions =
			locale && part.test(locale) && (await loadSet(root, kind, handle, locale, read));
		if (versions) found.set(locale, versions);
	}
	return found;
}

/** Live values and drafts of all locales. */
export const dataOf = (versions: ReadonlyMap<string, Versions>): EntryData[] =>
	[...versions.values()].flatMap(({ live, draft }) =>
		[live, draft].flatMap((file) => (file ? [file.data] : [])),
	);

/**
 * What the site shows in `locale`. A locale without values of its own takes those of the origin.
 * Undefined while there is nothing live to show.
 */
export function shownIn(
	project: Project,
	blueprint: Blueprint,
	live: ReadonlyMap<string, EntryData>,
	locale: string,
): Pick<LiveValues, 'data' | 'inherited'> | undefined {
	const origin = originOf(project);
	const own = live.get(locale);
	if (!own && !live.has(origin)) return undefined;
	return showLive(
		own ?? {},
		locale === origin ? undefined : { data: live.get(origin) },
		originOnly(blueprint),
	);
}

export const liveOf = (versions: ReadonlyMap<string, Versions>): Map<string, EntryData> =>
	new Map([...versions].flatMap(([locale, { live }]) => (live ? [[locale, live.data]] : [])));

/** The same with the values that a person edits now, if the page is a preview of them. */
export function visitedOf(
	{ area }: SetKind,
	handle: string,
	versions: ReadonlyMap<string, Versions>,
): Map<string, EntryData> {
	const live = liveOf(versions);
	const edit = editedIn(area, handle);
	return edit ? live.set(edit.part, edit.data) : live;
}

/** A global set as the site shows it. */
export interface LiveGlobal extends LiveValues {
	handle: string;
}

/** Undefined when the set is not there or has nothing live: the site shows a text of its own. */
export async function findGlobal(
	project: Project,
	handle: string,
	locale: string,
): Promise<LiveGlobal | undefined> {
	const { root, config } = project;
	if (!config.sites.some((site) => site.locale === locale)) return undefined;
	if (!(await readSet(root, GLOBAL_SETS, handle, readPublic))) return undefined;
	const versions = await listVersions(root, GLOBAL_SETS, handle, readPublic);
	const live = visitedOf(GLOBAL_SETS, handle, versions);
	const blueprint = await GLOBAL_SETS.readBlueprint(root, handle, []);
	const shown = shownIn(project, blueprint, live, locale);
	return shown && { handle, locale, ...shown };
}
