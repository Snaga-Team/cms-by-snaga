import { SEO, SETTINGS, THEME } from '../../admin-path.ts';
import { z } from 'zod';
import { isFont, isImage } from '../../asset-types.ts';
import { socialImages } from '../../field-types.ts';
import { findAssets } from './assets.ts';
import { assetIdsIn, formIdsIn, termIdsIn } from '../blueprints/references-in.ts';
import { checkFields } from '../blueprints/field-checks.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections, seoDefaultsSchema, type SeoDefaults } from '../storage/collections.ts';
import {
	entryDataSchema,
	entryPath,
	listEntries,
	listShownEntries,
	serialize,
	titleOf,
} from '../content/entry-files.ts';
import type { EntryData, EntryRef } from '../content/entry-types.ts';
import { readPublic, readYaml, readYamlCached, writeAll, type FileEdit } from '../storage/files.ts';
import {
	GLOBAL_SETS,
	listSets,
	listVersions,
	valuesPath,
	type SetKind,
} from '../globals/globals.ts';
import { MENUS_KIND } from '../navigation/menus.ts';
import { readSettings, serializeSettings, settingsPath } from '../settings/project-settings.ts';
import {
	ownerPath,
	readSeo,
	seoPath,
	serializeOwner,
	serializeSeo,
	type SeoSettings,
} from '../seo/seo-settings.ts';
import {
	listStyles,
	stylePath,
	swapStyles,
	themeOf,
	titleOfStyle,
} from '../styles/shared-styles.ts';
import type { SeoOwner } from '../seo/seo-types.ts';
import { listTaxonomies } from '../taxonomies/taxonomies.ts';
import { SECTIONS_KIND, TEMPLATES_KIND } from '../templates/templates.ts';
import { findMentioned } from '../content/mentioned.ts';
import { withoutBases } from '../content/translations.ts';

/**
 * One field of one version of an entry that refers to something, or of a global set, a menu, a
 * template or a shared section: then the collection is such as `GLOBALS` and the key is the handle.
 * Pictures in the settings of SEO and of the project are the same for all sites, so their locale is empty.
 */
export interface Reference extends EntryRef {
	version: 'live' | 'draft';
	/** Handle of the top field, however deep the reference is. */
	field: string;
	/** What people call the entry. */
	title: string;
	/** What the field holds. */
	value: unknown;
}

const kinds = [GLOBAL_SETS, MENUS_KIND, TEMPLATES_KIND, SECTIONS_KIND];
/** Undefined for a collection of entries. */
export const kindOf = (collection: string): SetKind | undefined =>
	kinds.find(({ area }) => collection === `@${area}`);

/** Tells whether the value of a field refers to the thing in question. */
export type RefersTo = (value: unknown) => boolean;

export const toAsset =
	(id: string): RefersTo =>
	(value) =>
		assetIdsIn(value).has(id);

export const toTerm =
	(id: string): RefersTo =>
	(value) =>
		termIdsIn(value).has(id);

export const toForm =
	(id: string): RefersTo =>
	(value) =>
		formIdsIn(value).has(id);

export const toTaxonomy =
	(handle: string): RefersTo =>
	(value) =>
		[...termIdsIn(value)].some((id) => id.startsWith(`${handle}/`));

/**
 * The only place that answers "who refers to this". Deleted entries do not count: they show nothing
 * and may never come back.
 */
export async function* findReferences(
	root: string,
	refersTo: RefersTo,
	/** For visitors: files that cannot be read are left out. Otherwise they stop the search. */
	{ onSite = false } = {},
): AsyncGenerator<Reference, void> {
	const read = onSite ? readPublic : readYamlCached;
	const list = onSite ? listShownEntries : listEntries;
	for (const { handle } of await listCollections(root)) {
		for (const entry of await list(root, handle)) {
			const { collection, key, locale } = entry;
			for (const version of ['live', 'draft'] as const) {
				// What a translation was made from is only a note: nobody sees it on the site.
				for (const [field, value] of Object.entries(withoutBases(entry[version]?.data ?? {}))) {
					if (!refersTo(value)) continue;
					yield { collection, key, locale, version, field, title: titleOf(entry), value };
				}
			}
		}
	}
	for (const kind of kinds) {
		for (const { handle, title } of await listSets(root, kind, read)) {
			for (const [locale, versions] of await listVersions(root, kind, handle, read)) {
				const place = { collection: `@${kind.area}`, key: handle, locale, title };
				for (const version of ['live', 'draft'] as const) {
					const values = withoutBases(versions[version]?.data ?? {});
					for (const [field, value] of Object.entries(values)) {
						if (refersTo(value)) yield { ...place, version, field, value };
					}
				}
			}
		}
	}
	const shared = { collection: SEO, locale: '', version: 'live' as const };
	const { data: settings } = await readSeo(root, read);
	for (const field of ['favicon', ...socialImages] as const) {
		const value = settings[field];
		if (!refersTo(value)) continue;
		const key = field === 'favicon' ? 'settings' : 'social';
		yield { ...shared, key, title: 'SEO settings', field, value };
	}
	const owners = {
		collections: await listCollections(root),
		taxonomies: await listTaxonomies(root, read),
	};
	for (const [kind, list] of Object.entries(owners)) {
		for (const { handle, title, seo } of list) {
			for (const field of socialImages) {
				const value = seo?.[field];
				if (!refersTo(value)) continue;
				yield { ...shared, key: `${kind}/${handle}`, title: `${title} SEO`, field, value };
			}
		}
	}
	const developers = themeOf(root).variables;
	for (const [handle, versions] of await listStyles(root, 'variables', read)) {
		for (const version of ['live', 'draft'] as const) {
			const data = versions[version]?.data;
			if (!refersTo(data?.font)) continue;
			const title = developers.get(handle)?.title ?? titleOfStyle(handle, data);
			const place = { collection: THEME, key: handle, locale: '', version };
			yield { ...place, title, field: 'font', value: data?.font };
		}
	}
	// The last one: a mistake in this file must not hide pictures that the site shows.
	const { logo } = (await readSettings(root, read)).data;
	if (refersTo(logo)) {
		yield {
			...shared,
			collection: SETTINGS,
			key: 'branding',
			title: 'Settings',
			field: 'logo',
			value: logo,
		};
	}
}

/** The settings of SEO with the change: those of the site or those of one owner. */
async function rewriteSeo(
	root: string,
	key: string,
	change: (data: EntryData) => EntryData,
): Promise<{ edit: FileEdit; images: unknown }> {
	const imagesOf = (data: SeoDefaults) => socialImages.map((name) => data[name]);
	const [kind, handle] = key.split('/');
	if (!handle) {
		const { data, version } = await readSeo(root);
		const next = change(data as EntryData) as SeoSettings;
		const edit = { path: seoPath(root), version: version!, text: serializeSeo(next) };
		return { edit, images: [next.favicon, socialImages.map((name) => next[name])] };
	}
	const owner = { kind, handle } as SeoOwner;
	const path = ownerPath(root, owner);
	const { data, version } = (await readYaml(path, z.looseObject({ seo: seoDefaultsSchema })))!;
	const next = change(data.seo as EntryData) as SeoDefaults;
	return {
		edit: { path, version, text: await serializeOwner(root, owner, next) },
		images: imagesOf(next),
	};
}

/** The same for the settings of the project. */
async function rewriteSettings(root: string, change: (data: EntryData) => EntryData) {
	const { data, version } = await readSettings(root);
	const next = change(data) as typeof data;
	const edit: FileEdit = { path: settingsPath(root), version, text: serializeSettings(next) };
	return { edit, images: next.logo };
}

/** Whether a live version shows the file. */
export async function isAssetLive(root: string, id: string): Promise<boolean> {
	for await (const { version } of findReferences(root, toAsset(id), { onSite: true })) {
		if (version === 'live') return true;
	}
	return false;
}

/** The new value does not fit fields that the old one fitted. */
export class DoesNotFitError extends Error {
	override name = 'DoesNotFitError';
	readonly problems: string[];
	constructor(problems: string[]) {
		super(problems.join('. '));
		this.problems = problems;
	}
}

/**
 * Changes the versions named in `references`, all of them or none. A live version and a draft are
 * separate files and each keeps its other fields, so nothing unpublished gets to the site. Runs
 * inside the write queue.
 */
export async function rewriteReferences(
	root: string,
	references: Reference[],
	change: (data: EntryData) => EntryData,
): Promise<void> {
	const collections = new Map((await listCollections(root)).map((c) => [c.handle, c]));
	const plan = new Map<string, FileEdit>();
	const problems = new Set<string>();
	for (const reference of references) {
		const { collection, key, locale, version } = reference;
		if (collection === SEO || collection === SETTINGS) {
			const { edit, images } =
				collection === SEO
					? await rewriteSeo(root, key, change)
					: await rewriteSettings(root, change);
			const files = await findAssets(root, assetIdsIn(images));
			if (![...files.values()].every(({ type }) => isImage(type))) {
				problems.add(`${reference.title}: this place takes only images`);
			}
			plan.set(edit.path, edit);
			continue;
		}
		if (collection === THEME) {
			const path = stylePath(root, 'variables', key, version);
			const { data, version: seen } = (await readYaml(path, entryDataSchema))!;
			const next = change(data);
			const files = await findAssets(root, assetIdsIn(next.font));
			if (![...files.values()].every(({ type }) => isFont(type))) {
				problems.add(`${reference.title}: a font takes only WOFF2 files`);
			}
			plan.set(path, { path, version: seen, text: serialize(next) });
			continue;
		}
		const kind = kindOf(collection);
		const path = kind
			? valuesPath(root, kind, key, locale, version)
			: entryPath(root, reference, version);
		if (plan.has(path)) continue;
		const { data, version: seen } = (await readYaml(path, entryDataSchema))!;
		const next = change(data);
		plan.set(path, { path, version: seen, text: serialize(next) });

		const blueprint = kind
			? await kind.readBlueprint(root, key, [next])
			: await readBlueprint(root, collections.get(collection)!);
		const mentioned = await findMentioned(root, [data, next]);
		const check = (values: EntryData) => checkFields(blueprint, values, 'publish', mentioned);
		// What was wrong before is not the business of this change.
		const known = new Set(check(data).map(({ message }) => message));
		for (const { message } of check(next)) {
			if (known.has(message)) continue;
			problems.add(`${reference.title} (${reference.locale.toUpperCase()}): ${message}`);
		}
	}
	if (problems.size > 0) throw new DoesNotFitError([...problems]);

	// A page must not get one font from before the change and another from after it.
	await swapStyles(root, () => writeAll([...plan.values()]));
}
