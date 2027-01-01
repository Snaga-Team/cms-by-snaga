import { canonicalMistakes } from '../seo/seo-checks.ts';
import { PAGES } from '../../admin-path.ts';
import { slugify } from '../../slug.ts';
import { changesStructure } from '../../composition.ts';
import {
	isStructure,
	isTooDeep,
	isValues,
	NESTED_TOO_DEEPLY,
	valuesInside,
} from '../../structure.ts';
import { checkFields, defaultsOf, lockedChanges } from '../blueprints/field-checks.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { Blueprint, Field } from '../blueprints/blueprint-schema.ts';
import { inWriteQueue, writeFileAtomic } from '../storage/files.ts';
import { requirePolicies } from '../styles/shared-styles.ts';
import {
	BASES,
	changesLocalPages,
	inherit,
	originOnly,
	ownShown,
	withBases,
} from './translations.ts';
import { placePage } from './tree.ts';
import type { SeenVersions, Entry, EntryData, EntryRef, Project } from './entry-types.ts';
import {
	authorsOf,
	entryDataSchema,
	entryPath,
	listDeletedKeys,
	listRefs,
	loadEntry,
	originOf,
	readTree,
	requireCollection,
	requireNames,
	serialize,
	writeTree,
} from './entry-files.ts';
import {
	EntryConflictError,
	EntryNotFoundError,
	InvalidFieldsError,
	StructureError,
} from './entry-errors.ts';

/**
 * Fields missing from `changes` keep their value, `null` removes a field. `author` is the id of the
 * user the entry belongs to. It is not a field: a request cannot change it.
 */
export function applyChanges(
	base: EntryData,
	{ author: _, [BASES]: __, ...changes }: Record<string, unknown>,
): Record<string, unknown> {
	const merged = Object.entries({ ...base, ...changes }).filter(
		([field]) => !(field in changes) || changes[field] != null,
	);
	return Object.fromEntries(merged);
}

/** Where `data` has values without a field. Rows are not told apart, because they can move. */
function strangers(fields: readonly Field[], data: unknown, prefix = ''): [string, string][] {
	if (!isValues(data)) return [];
	return Object.entries(data).flatMap(([handle, value]): [string, string][] => {
		const field = fields.find((one) => one.handle === handle);
		const path = `${prefix}${handle}`;
		if (!field) return [[path, path.split('.')[0]!]];
		if (!isStructure(field)) return [];
		return valuesInside(field.type, value).flatMap((one) =>
			strangers(field.fields, one, `${path}.`),
		);
	});
}

/** A save cannot add values without a field. Those that `stored` already has can stay. */
export function requireKnown(
	{ fields }: Blueprint,
	stored: Record<string, unknown>,
	next: Record<string, unknown>,
) {
	const kept = new Set(strangers(fields, stored).map(([path]) => path));
	const added = new Map(strangers(fields, next).filter(([path]) => !kept.has(path)));
	if (added.size === 0) return;
	throw new InvalidFieldsError(
		[...added].map(([path, handle]) => ({
			handle,
			message: `The blueprint has no field “${path}”`,
		})),
	);
}

export function requireDraft(blueprint: Blueprint, data: Record<string, unknown>): EntryData {
	const deep = Object.keys(data).find((handle) => isTooDeep({ [handle]: data[handle] }));
	if (deep !== undefined) {
		throw new InvalidFieldsError([{ handle: deep, message: NESTED_TOO_DEEPLY }]);
	}
	const errors = checkFields(blueprint, data, 'draft');
	const hasCanonical = blueprint.fields.some(({ handle }) => handle === 'canonical');
	if (errors.length === 0 && hasCanonical) errors.push(...canonicalMistakes(data.canonical));
	if (errors.length > 0) throw new InvalidFieldsError(errors);
	return entryDataSchema.parse(data);
}

/** A translation cannot have its own value of a field that is not localizable. */
export function requireLocalizable(
	project: Project,
	{ fields }: Blueprint,
	locale: string,
	changes: Record<string, unknown>,
) {
	const origin = originOf(project);
	if (locale === origin) return;
	const errors = fields
		.filter(({ handle, localizable }) => !localizable && Object.hasOwn(changes, handle))
		.map(({ handle, label }) => ({
			handle,
			message: `${label} is the same in all locales. Edit it in ${origin.toUpperCase()}`,
		}));
	if (errors.length > 0) throw new InvalidFieldsError(errors);
}

/** Fields that the form shows only for reading, or not at all, cannot be changed by a request. */
export function requireOpen(
	blueprint: Blueprint,
	before: EntryData,
	after: EntryData,
	changes: Record<string, unknown>,
	mayDesign = true,
) {
	if (!mayDesign && changesStructure(blueprint.fields, before, after)) throw new StructureError();
	const errors = lockedChanges(blueprint, before, after, changes);
	if (errors.length > 0) throw new InvalidFieldsError(errors);
}

export function requireSeen(current: Entry | undefined, seen: SeenVersions) {
	if (current?.live?.version !== seen.live || current?.draft?.version !== seen.draft) {
		throw new EntryConflictError(current);
	}
}

async function writeDraft(root: string, ref: EntryRef, data: EntryData): Promise<Entry> {
	await writeFileAtomic(entryPath(root, ref, 'draft'), serialize(data));
	const saved = await loadEntry(root, ref);
	if (!saved) throw new EntryConflictError(undefined);
	return saved;
}

/** Name of a new file. */
export function keyFrom({ slug, title }: EntryData, fallback = 'entry'): string {
	const key = slugify(slug || title || '')
		.replace(/[^a-z0-9]+/g, '-')
		// File names are limited to 255 bytes.
		.slice(0, 100)
		.replace(/^-|-$/g, '');
	return key || fallback;
}

/** The name, or with a number when the collection or its deleted entries have it. */
export async function freeKey(root: string, collection: string, name: string): Promise<string> {
	const taken = new Set([
		...(await listRefs(root, collection, undefined, { all: true })).map(({ key }) => key),
		...(await listDeletedKeys(root, collection)),
	]);
	let key = name;
	for (let n = 2; taken.has(key); n++) key = `${name}-${n}`;
	return key;
}

/**
 * Creates a draft under a new key. A translation of an existing entry is `saveDraft`. A page goes
 * under `parent`, after the pages that are already there.
 */
export function createEntry(
	project: Project,
	/** `key`: a checked name for the file, instead of one from the slug. */
	target: Omit<EntryRef, 'key'> & { key?: string; parent?: string | undefined },
	fields: Record<string, unknown>,
	author?: string,
	/** The elements of the page can be changed too, not only what they say. */
	mayDesign = true,
): Promise<Entry> {
	return inWriteQueue(async () => {
		const collection = await requireCollection(project, target);
		const blueprint = await readBlueprint(project.root, collection);
		requireLocalizable(project, blueprint, target.locale, fields);
		const isTranslation = target.locale !== originOf(project);
		const defaults = Object.entries(
			defaultsOf(blueprint, { user: author, locale: target.locale }),
		).filter(([handle]) => !isTranslation || !originOnly(blueprint).has(handle));
		const base: EntryData = Object.fromEntries(defaults);
		const next = applyChanges(base, fields);
		requireKnown(blueprint, base, next);
		const data = requireDraft(blueprint, {
			...next,
			...(author && { author }),
		});
		requireOpen(blueprint, base, data, fields, mayDesign);
		requirePolicies(project.root, blueprint.fields, [base], data);
		const key = await freeKey(project.root, collection.handle, target.key ?? keyFrom(data));
		if (collection.handle === PAGES) {
			const next = placePage((await readTree(project.root)).tree, key, target.parent);
			if (!next) {
				const message = 'This parent page no longer exists';
				throw new InvalidFieldsError([{ handle: 'parent', message }]);
			}
			// First, because a page without files is left out: a cut-off creation leaves no trace.
			await writeTree(project.root, next);
		}
		return writeDraft(
			project.root,
			{ collection: collection.handle, key, locale: target.locale },
			data,
		);
	});
}

/** Saves `changes` over the draft, or over the live version when there is no draft yet. */
export function saveDraft(
	project: Project,
	ref: EntryRef,
	changes: Record<string, unknown>,
	seen: SeenVersions,
	/** For a translation, see `withBases`. */
	seenOrigin: Record<string, unknown> = {},
	/** As in `createEntry`. */
	mayDesign = true,
): Promise<Entry> {
	return inWriteQueue(async () => {
		const collection = await requireNames(project, ref);
		const blueprint = await readBlueprint(project.root, collection);
		requireLocalizable(project, blueprint, ref.locale, changes);
		const current = await loadEntry(project.root, ref);
		requireSeen(current, seen);
		let base = (current?.draft ?? current?.live)?.data;
		if (!base) {
			// A new translation belongs to the author of the entry, not to the translator.
			const refs = await listRefs(project.root, ref.collection);
			const others = refs.filter(({ key }) => key === ref.key);
			if (others.length === 0) throw new EntryNotFoundError('Entry not found');
			const entries = await Promise.all(others.map((other) => loadEntry(project.root, other)));
			const author = entries.flatMap((entry) => (entry ? authorsOf(entry) : [])).find(Boolean);
			base = author ? { author } : {};
		}
		const next = applyChanges(base, changes);
		requireKnown(blueprint, base, next);
		const locale = originOf(project);
		if (ref.locale === locale) {
			const data = requireDraft(blueprint, next);
			requireOpen(blueprint, base, data, changes, mayDesign);
			requirePolicies(project.root, blueprint.fields, [base, current?.live?.data], data);
			return writeDraft(project.root, ref, data);
		}
		const origin = await loadEntry(project.root, { ...ref, locale });
		const source = (origin?.live ?? origin?.draft)?.data;
		const locked = originOnly(blueprint);
		const shown = (own: EntryData) => inherit(own, source, locked);
		// The elements of a page can be those of the origin, and only together they can be checked.
		requireDraft(blueprint, ownShown(next as EntryData, source, locked));
		const data = entryDataSchema.parse(next);
		const before = shown(base);
		if (!mayDesign && changesLocalPages(blueprint.fields, base, data)) throw new StructureError();
		requireOpen(blueprint, before, shown(data), changes, mayDesign);
		const known = [before, current?.live && shown(current.live.data), source];
		requirePolicies(project.root, blueprint.fields, known, shown(data));
		return writeDraft(project.root, ref, withBases(data, changes, seenOrigin, source, before));
	});
}
