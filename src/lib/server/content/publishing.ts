import { forgetVersion, isBeingImported } from '../import/journal.ts';
import { stubsIn } from '../../rich-text.ts';
import { textsIn } from '../../composition.ts';
import { canonicalErrors } from '../seo/seo-checks.ts';
import { rename, rm } from 'node:fs/promises';
import { PAGES } from '../../admin-path.ts';
import { statesOf } from '../../conditions.ts';
import { isLocalPage } from '../../composition.ts';
import { checkFields, isEmpty } from '../blueprints/field-checks.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import type { Blueprint } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../../field-types.ts';
import type { Collection } from '../storage/collections.ts';
import { inWriteQueue, writeFileAtomic } from '../storage/files.ts';
import { findMentioned } from './mentioned.ts';
import { layoutBlockers } from '../templates/templates.ts';
import { inherit, originOnly } from './translations.ts';
import { ancestorsOf } from './tree.ts';
import type { SeenVersions, Versions, Entry, EntryData, EntryRef, Project } from './entry-types.ts';
import {
	AddressTakenError,
	EntryConflictError,
	EntryNotFoundError,
	InvalidFieldsError,
	PageError,
} from './entry-errors.ts';
import {
	HOME,
	entryPath,
	listEntries,
	loadEntry,
	originOf,
	readTree,
	requireNames,
	serialize,
	titleOf,
} from './entry-files.ts';
import { type MovedEntry, checkAddresses, cutOffMessage } from './addresses.ts';
import { requireSeen } from './drafts.ts';
import type { LiveSite } from './live-site.ts';

/** Why a text with a stub of an import is not published. */
export const STUB_LEFT =
	'A block of the old site was not transferred. Remove its placeholder first';

export interface Blockers {
	/** The version as the site would show it: a translation with what it takes from the origin. */
	data: EntryData;
	blueprint: Blueprint;
	errors: FieldError[];
	taken: AddressTakenError | undefined;
	/** Pages that leave an address where they are now. */
	moved: MovedEntry[];
}

/** Whether `own` can go live in `locale`. `origin` is for a translation. */
export async function checkComplete(
	project: Project,
	blueprint: Blueprint,
	locale: string,
	own: EntryData,
	origin: Versions | undefined,
): Promise<{ data: EntryData; errors: FieldError[] }> {
	const originLocale = originOf(project);
	// The site shows this, so this is what has to be complete.
	const data =
		locale === originLocale ? own : inherit(own, origin?.live?.data, originOnly(blueprint));
	const mentioned = await findMentioned(project.root, data);
	const errors = checkFields(blueprint, data, 'publish', mentioned).map((error) => {
		const isWaiting =
			!origin?.live && isEmpty(data[error.handle]) && !isEmpty(origin?.draft?.data[error.handle]);
		if (!isWaiting) return error;
		return {
			...error,
			message: `${error.message}. The ${originLocale.toUpperCase()} version that has it is not published`,
		};
	});
	for (const { handle, label } of blueprint.fields) {
		if (!isLocalPage(own[handle]) || !isEmpty(data[handle])) continue;
		const message = `${label} has the layout of the ${originLocale.toUpperCase()} version, which is not published`;
		errors.push({ handle, message });
	}
	return { data, errors };
}

async function findBlockers(
	project: Project,
	collection: Collection,
	ref: EntryRef,
	own: EntryData,
	site?: LiveSite,
): Promise<Blockers> {
	const blueprint = await readBlueprint(project.root, collection);
	const locale = originOf(project);
	const origin =
		ref.locale === locale ? undefined : await loadEntry(project.root, { ...ref, locale });
	const { data, errors } = await checkComplete(project, blueprint, ref.locale, own, origin);
	errors.push(...(await findRepeats(project, collection, blueprint, ref, data, site)));
	errors.push(...(await layoutBlockers(project, collection, blueprint, data)));
	if (collection.route) errors.push(...(await canonicalErrors(project, ref, own)));
	if (await isBeingImported(project.root, ref)) {
		const message = 'The import of this draft is not finished. Continue it in Import first';
		errors.push({ handle: 'title', message });
	}
	for (const [handle, value] of Object.entries(data)) {
		if (textsIn(value).some((text) => stubsIn(text).length > 0)) {
			const message = STUB_LEFT;
			errors.push({ handle, message });
		}
	}
	const { slug } = data;
	const found = { data, blueprint, errors, moved: [] };
	if (!collection.route || !slug) return { ...found, taken: undefined };
	if (collection.handle === PAGES) {
		const { tree } = await readTree(project.root);
		const message =
			slug === HOME
				? ancestorsOf(tree, ref.key).length > 0 && 'Only a page at the top level can use the slug /'
				: slug.includes('/') && 'Slug cannot have a slash. Move the page under another one instead';
		if (message) {
			return { ...found, errors: [...errors, { handle: 'slug', message }], taken: undefined };
		}
	}
	const change = { entry: { ref, live: own } };
	const { moved, taken, cutOff } = await checkAddresses(project, change, await site?.places());
	if (cutOff) errors.push({ handle: 'slug', message: cutOffMessage(cutOff, ref.locale) });
	return { ...found, taken, moved: moved.filter(({ from, to }) => from && from !== to) };
}

/**
 * What would keep these values from going live now. They may be not saved yet. With `site` it is
 * quick, but does not see files that cannot be read.
 */
export async function checkValues(
	project: Project,
	ref: EntryRef,
	values: EntryData,
	site?: LiveSite,
): Promise<Blockers> {
	return findBlockers(project, await requireNames(project, ref), ref, values, site);
}

/** Unique texts that another live entry of the collection has in the same locale. */
export async function findRepeats(
	project: Project,
	{ handle: collection }: Collection,
	blueprint: Blueprint,
	{ key, locale }: EntryRef,
	data: EntryData,
	site?: LiveSite,
): Promise<FieldError[]> {
	const states = statesOf(blueprint, data);
	const unique = blueprint.fields.filter(
		(field) =>
			field.type === 'text' &&
			field.unique &&
			!states.get(field.handle)!.hidden &&
			!isEmpty(data[field.handle]),
	);
	if (unique.length === 0) return [];
	const readShown = async () => {
		const others = (await listEntries(project.root, collection)).filter(
			(entry) => entry.key !== key && entry.live,
		);
		const origin = originOf(project);
		const originData = (key: string) =>
			others.find((entry) => entry.key === key && entry.locale === origin)?.live?.data;
		return others
			.filter((entry) => entry.locale === locale)
			.map(({ key, live }) =>
				locale === origin
					? live!.data
					: inherit(live!.data, originData(key), originOnly(blueprint)),
			);
	};
	const shown = await (site ? site.others() : readShown());
	const plain = (value: unknown) => String(value).trim().toLowerCase();
	return unique
		.filter(({ handle }) =>
			shown.some(
				(other) => !isEmpty(other[handle]) && plain(other[handle]) === plain(data[handle]),
			),
		)
		.map(({ handle, label, error }) => ({
			handle,
			message: error ?? `${label} is already used by another entry`,
		}));
}

/** What would stop `publishEntry` now. It checks again, so this is only for showing to people. */
export async function reviewEntry(
	project: Project,
	ref: EntryRef,
): Promise<Blockers & { entry: Entry }> {
	const collection = await requireNames(project, ref);
	const entry = await loadEntry(project.root, ref);
	if (!entry) throw new EntryNotFoundError('Entry not found');
	const { data } = (entry.draft ?? entry.live)!;
	return { entry, ...(await findBlockers(project, collection, ref, data)) };
}

/**
 * Makes an earlier version of the draft live. The draft stays, so later edits are not lost.
 * `findReviewed` runs in the write queue: the approval may be gone by then.
 */
export function publishReviewed(
	project: Project,
	ref: EntryRef,
	seen: SeenVersions,
	findReviewed: () => EntryData | undefined,
): Promise<Entry> {
	return inWriteQueue(async () => {
		const { root } = project;
		const collection = await requireNames(project, ref);
		const current = await loadEntry(root, ref);
		requireSeen(current, seen);
		if (!current) throw new EntryNotFoundError('Entry not found');
		const reviewed = findReviewed();
		if (!reviewed) throw new EntryConflictError(current);
		// The entry may have been handed over to another author since.
		const { author: _, ...fields } = reviewed;
		const author = (current.draft ?? current.live)!.data.author;
		const data: EntryData = author === undefined ? fields : { ...fields, author };
		const { errors, taken } = await findBlockers(project, collection, ref, data);
		if (errors.length > 0) throw new InvalidFieldsError(errors);
		if (taken) throw taken;
		await writeFileAtomic(entryPath(root, ref, 'live'), serialize(data));
		const published = await loadEntry(root, ref);
		if (!published) throw new EntryConflictError(undefined);
		return published;
	});
}

/** Makes the saved draft live. Without a draft there is nothing to do. */
export function publishEntry(project: Project, ref: EntryRef, seen: SeenVersions): Promise<Entry> {
	return inWriteQueue(async () => {
		const { root } = project;
		const collection = await requireNames(project, ref);
		const current = await loadEntry(root, ref);
		requireSeen(current, seen);
		if (!current) throw new EntryNotFoundError('Entry not found');
		if (!current.draft) return current;
		const { errors, taken } = await findBlockers(project, collection, ref, current.draft.data);
		if (errors.length > 0) throw new InvalidFieldsError(errors);
		if (taken) throw taken;

		// One step: the live version is replaced and the draft is gone, or nothing changed.
		await rename(entryPath(root, ref, 'draft'), entryPath(root, ref, 'live'));
		const published = await loadEntry(root, ref);
		if (!published) throw new EntryConflictError(undefined);
		return published;
	});
}

/** Live translations must not lose a required value together with the origin. */
async function requireNoHeirs(
	{ root }: Project,
	collection: Collection,
	{ key, locale, live }: Entry,
): Promise<void> {
	const blueprint = await readBlueprint(root, collection);
	const locked = originOnly(blueprint);
	for (const entry of await listEntries(root, collection.handle)) {
		if (entry.key !== key || entry.locale === locale || !entry.live) continue;
		const own = inherit(entry.live.data, undefined, locked);
		const states = statesOf(blueprint, inherit(entry.live.data, live?.data, locked));
		const taken = blueprint.fields.filter(
			({ handle, type }) =>
				states.get(handle)!.required &&
				type !== 'unsupported' &&
				isEmpty(own[handle]) &&
				!isEmpty(live?.data[handle]),
		);
		if (taken.length === 0) continue;
		const labels = taken.map(({ label }) => label).join(', ');
		throw new PageError(
			`Unpublish the ${entry.locale.toUpperCase()} version first: it takes ${labels} from this one`,
		);
	}
}

/** Takes the live version off the site. What was edited last stays as the draft. */
export function unpublishEntry(
	project: Project,
	ref: EntryRef,
	seen: SeenVersions,
): Promise<Entry> {
	return inWriteQueue(async () => {
		const { root } = project;
		const collection = await requireNames(project, ref);
		const current = await loadEntry(root, ref);
		requireSeen(current, seen);
		if (!current) throw new EntryNotFoundError('Entry not found');
		if (!current.live) return current;
		if (ref.locale === originOf(project)) await requireNoHeirs(project, collection, current);
		const { cutOff } = await checkAddresses(project, { entry: { ref, live: undefined } });
		if (cutOff)
			throw new PageError(`Unpublish “${titleOf(cutOff.page)}” first: it is under this page`);

		// One step in both cases.
		const live = entryPath(root, ref, 'live');
		// Undo of an import takes only what was never public. First, so a stop in between is safe.
		await forgetVersion(root, ref);
		if (current.draft) await rm(live);
		else await rename(live, entryPath(root, ref, 'draft'));
		const saved = await loadEntry(root, ref);
		if (!saved) throw new EntryConflictError(undefined);
		return saved;
	});
}
