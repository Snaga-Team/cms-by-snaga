import { rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { stringify } from 'yaml';
import type { Cleanup } from '../cleanup.ts';
import type { Access } from '../access/access.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { KeyTakenError } from '../content/deleted.ts';
import {
	cleanFolders,
	deletedFolder,
	deleteFolder,
	eraseFolder,
	exists,
	listDeleted,
	readDeletedFolder,
	restoreFolder,
	trashOf,
	type Deleted,
} from '../content/deleted-folders.ts';
import {
	applyChanges,
	requireDraft,
	requireKnown,
	requireOpen,
	requireLocalizable,
} from '../content/drafts.ts';
import { InvalidFieldsError, invalid } from '../content/entry-errors.ts';
import { originOf, serialize, type EntryData, type Project } from '../content/entry-files.ts';
import type { SeenVersions, Versions } from '../content/entry-types.ts';
import { inWriteQueue, listFiles, readYaml, writeFileAtomic } from '../storage/files.ts';
import { reviewApply, reviewDeletion } from './global-impact.ts';
import {
	dataOf,
	isSetHandle,
	listVersions,
	loadSet,
	readSet,
	setFolder,
	setPath,
	setSchema,
	valuesPath,
	type GlobalSet,
	type SetKind,
} from './globals.ts';
import { inherit, originOnly, withBases } from '../content/translations.ts';

/** Unknown and malformed names give the same error. */
export class SetNotFoundError extends Error {
	override name = 'SetNotFoundError';
}

export class SetConflictError extends Error {
	override name = 'SetConflictError';
	/** What is on disk now. */
	readonly current: Versions | undefined;
	constructor(current: Versions | undefined) {
		super('It changed after it was opened');
		this.current = current;
	}
}

/** The set, or what its change touches, is not what the person looked at. */
export class ImpactChangedError extends Error {
	override name = 'ImpactChangedError';
}

type DeletedSet = Deleted & Pick<GlobalSet, 'handle' | 'title'>;

export async function requireSet(root: string, kind: SetKind, handle: string): Promise<GlobalSet> {
	const set = await readSet(root, kind, handle);
	if (!set) throw new SetNotFoundError(`No such ${kind.thing}`);
	return set;
}

/** Checks both names before they become a path. */
async function requirePlace(
	{ root, config }: Project,
	kind: SetKind,
	handle: string,
	locale: string,
) {
	const set = await requireSet(root, kind, handle);
	if (!config.sites.some((site) => site.locale === locale)) {
		throw new SetNotFoundError(`No such ${kind.thing}`);
	}
	return set;
}

export function requireSeen(current: Versions | undefined, seen: SeenVersions) {
	if (current?.live?.version !== seen.live || current?.draft?.version !== seen.draft) {
		throw new SetConflictError(current);
	}
}

export function requireNoErrors(errors: FieldError[]) {
	if (errors.length > 0) throw new InvalidFieldsError(errors);
}

export function createSet(
	{ root }: Project,
	kind: SetKind,
	{ handle, title }: { handle: string; title: string },
	/** Written unless the file is there already. */
	blueprint: object,
): Promise<void> {
	return inWriteQueue(async () => {
		if (!isSetHandle(handle)) throw invalid('handle', 'Choose another handle');
		if (await exists(setFolder(root, kind, handle))) {
			throw invalid('handle', `Another ${kind.thing} has this handle`);
		}
		// The code of the site reads the set by its handle, so a new one would take its place.
		if (await exists(deletedFolder(root, kind.area, handle))) {
			throw invalid(
				'handle',
				`A deleted ${kind.thing} has this handle. Restore it or delete it permanently first`,
			);
		}
		const path = join(root, 'blueprints', kind.area, `${handle}.yaml`);
		if (!(await exists(path))) await writeFileAtomic(path, stringify({ title, ...blueprint }));
		await writeFileAtomic(setPath(root, kind, handle), stringify({ title }));
	});
}

/** Saves `changes` over the draft, or over the live values when there is no draft yet. */
export function saveSetDraft(
	project: Project,
	kind: SetKind,
	handle: string,
	locale: string,
	changes: Record<string, unknown>,
	seen: SeenVersions,
	/** For a translation, see `withBases`. */
	seenOrigin: Record<string, unknown> = {},
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		await requirePlace(project, kind, handle, locale);
		const { root } = project;
		const known = dataOf(await listVersions(root, kind, handle, readYaml));
		const current = await loadSet(root, kind, handle, locale);
		requireSeen(current, seen);
		const base: EntryData = (current?.draft ?? current?.live)?.data ?? {};
		const next = applyChanges(base, changes);
		const blueprint = await kind.readBlueprint(root, handle, [...known, next]);
		requireLocalizable(project, blueprint, locale, changes);
		requireKnown(blueprint, base, next);
		let data: EntryData = requireDraft(blueprint, next);
		requireNoErrors(await kind.check(root, handle, data));
		if (locale !== originOf(project)) {
			const origin = await loadSet(root, kind, handle, originOf(project));
			const source = (origin?.live ?? origin?.draft)?.data;
			const shown = (own: EntryData) => inherit(own, source, originOnly(blueprint));
			requireOpen(blueprint, shown(base), shown(data), changes);
			data = withBases(data, changes, seenOrigin, source);
		} else requireOpen(blueprint, base, data, changes);
		await writeFileAtomic(valuesPath(root, kind, handle, locale, 'draft'), serialize(data));
		return loadSet(root, kind, handle, locale);
	});
}

/** Goes back to the live values. */
export function discardSetDraft(
	project: Project,
	kind: SetKind,
	handle: string,
	locale: string,
	seen: SeenVersions,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		await requirePlace(project, kind, handle, locale);
		const { root } = project;
		const current = await loadSet(root, kind, handle, locale);
		requireSeen(current, seen);
		if (current?.draft) await rm(valuesPath(root, kind, handle, locale, 'draft'));
		return loadSet(root, kind, handle, locale);
	});
}

/**
 * Makes the draft of one locale live. Only this file changes: drafts of pages and of other locales
 * stay as they are. `seen` comes from `reviewApply`, which runs again here.
 */
export function applySetDraft(
	project: Project,
	access: Access,
	kind: SetKind,
	handle: string,
	locale: string,
	seen: string,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		const set = await requirePlace(project, kind, handle, locale);
		const { root } = project;
		const review = await reviewApply(project, access, kind, set, locale);
		if (review.seen !== seen) throw new ImpactChangedError('Something changed after the review');
		requireNoErrors(review.errors);
		const current = await loadSet(root, kind, handle, locale);
		if (!current?.draft) return current;
		// One step: the live values are replaced and the draft is gone, or nothing changed.
		await rename(
			valuesPath(root, kind, handle, locale, 'draft'),
			valuesPath(root, kind, handle, locale, 'live'),
		);
		return loadSet(root, kind, handle, locale);
	});
}

/** The blueprint stays: the set needs it when it comes back. */
export function deleteSet(
	project: Project,
	access: Access,
	kind: SetKind,
	handle: string,
	by: string,
	seen: string,
): Promise<void> {
	return inWriteQueue(async () => {
		const set = await requireSet(project.root, kind, handle);
		if ((await reviewDeletion(project, access, kind, set)).seen !== seen) {
			throw new ImpactChangedError('Something changed after the review');
		}
		await deleteFolder(project.root, kind.area, handle, by);
	});
}

async function readDeletedSet(
	root: string,
	kind: SetKind,
	handle: string,
): Promise<DeletedSet | undefined> {
	if (!isSetHandle(handle)) return undefined;
	const note = await readDeletedFolder(root, kind.area, handle);
	const path = join(deletedFolder(root, kind.area, handle), kind.file);
	const file = note && (await readYaml(path, setSchema));
	return file && { handle, title: file.data.title, ...note };
}

export const listDeletedSets = async (root: string, kind: SetKind): Promise<DeletedSet[]> =>
	listDeleted(await listFiles(trashOf(root, kind.area)), (name) =>
		readDeletedSet(root, kind, name),
	);

async function requireDeleted(root: string, kind: SetKind, handle: string) {
	if (!(await readDeletedSet(root, kind, handle)))
		throw new SetNotFoundError(`No such ${kind.thing}`);
}

/** The site shows the live values again at once. */
export function restoreSet(root: string, kind: SetKind, handle: string): Promise<void> {
	return inWriteQueue(async () => {
		await requireDeleted(root, kind, handle);
		if (await exists(setFolder(root, kind, handle))) {
			throw new KeyTakenError(`Another ${kind.thing} has this handle`);
		}
		await restoreFolder(root, kind.area, handle);
	});
}

export function eraseSet(root: string, kind: SetKind, handle: string): Promise<void> {
	return inWriteQueue(async () => {
		await requireDeleted(root, kind, handle);
		await eraseFolder(root, kind.area, handle);
	});
}

export const cleanDeletedSets = (root: string, kind: SetKind, now = Date.now()): Promise<void> =>
	inWriteQueue(() => cleanFolders(root, kind.area, now));

/** Each kind of set is registered on its own. */
export const registerDeletedSetsCleanup = (cleanup: Cleanup, { root }: Project, kind: SetKind) =>
	cleanup.daily(() => cleanDeletedSets(root, kind));
