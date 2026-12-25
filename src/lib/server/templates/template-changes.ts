import { readFile, rename, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { parseDocument, stringify } from 'yaml';
import { z } from 'zod';
import { BODY, type CompositionNode } from '../../composition.ts';
import type { Access } from '../access/access.ts';
import { deletedFolder, deleteFolder, exists } from '../content/deleted-folders.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { checkFields } from '../blueprints/field-checks.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import { applyChanges, requireDraft, requireKnown } from '../content/drafts.ts';
import { entryPath, serialize, type EntryData, type Project } from '../content/entry-files.ts';
import { invalid } from '../content/entry-errors.ts';
import type { SeenVersions, Versions } from '../content/entry-types.ts';
import {
	inWriteQueue,
	readYaml,
	writeAll,
	writeFileAtomic,
	type FileEdit,
} from '../storage/files.ts';
import {
	ImpactChangedError,
	requireNoErrors,
	requireSeen,
	requireSet,
	SetNotFoundError,
} from '../globals/global-changes.ts';
import { isSetHandle, listSets, setFolder, setPath, valuesPath } from '../globals/globals.ts';
import { requirePolicies } from '../styles/shared-styles.ts';
import { findSectionUsage, reviewSection } from './section-impact.ts';
import { findTemplateUsage, reviewVariant } from './template-impact.ts';
import {
	DEFAULT,
	fitErrors,
	isVariantHandle,
	layoutErrors,
	listVariants,
	liveVariants,
	loadVariant,
	readVariantBlueprint,
	type LayoutKind,
	SECTIONS_KIND,
	TEMPLATES_KIND as KIND,
	templateOf,
	variantOf,
} from './templates.ts';

/** Checks both names before they become a path. */
async function requireVariant(root: string, kind: LayoutKind, handle: string, variant: string) {
	const template = await requireSet(root, kind, handle);
	const versions = isVariantHandle(variant)
		? await loadVariant(root, kind, handle, variant)
		: undefined;
	if (!versions) throw new SetNotFoundError('No such variant');
	return { template, versions };
}

/** The file of a collection with another template, or with none. */
async function withTemplate(
	root: string,
	collection: string,
	template: string | undefined,
): Promise<FileEdit> {
	const path = join(root, 'collections', `${collection}.yaml`);
	const { version } = (await readYaml(path, z.unknown()))!;
	const document = parseDocument(await readFile(path, 'utf8'));
	if (template === undefined) document.delete('template');
	else document.set('template', template);
	return { path, version, text: document.toString({ lineWidth: 0 }) };
}

/** A name that nothing has, not even in Deleted: pages may still have it. */
async function requireFree(root: string, kind: LayoutKind, handle: string) {
	if (!isSetHandle(handle) || handle === 'constructor') {
		throw invalid('handle', 'Choose another handle');
	}
	if (await exists(setFolder(root, kind, handle))) {
		throw invalid('handle', `Another ${kind.thing} has this handle`);
	}
	if (await exists(deletedFolder(root, kind.area, handle))) {
		throw invalid(
			'handle',
			`A deleted ${kind.thing} has this handle. Restore it or delete it permanently first`,
		);
	}
}

/**
 * The first template of a collection becomes its template at once. The site stays as it is until the
 * template is published, and the pages that change are shown before that.
 */
export function createTemplate(
	{ root }: Project,
	{ title, handle, collection }: { title: string; handle: string; collection: string },
): Promise<void> {
	return inWriteQueue(async () => {
		const sample = (await listCollections(root)).find((one) => one.handle === collection);
		if (!sample?.route) throw invalid('collection', 'Choose a collection with pages');
		await requireFree(root, KIND, handle);
		const body = { id: 'body', component: BODY };
		await writeFileAtomic(
			valuesPath(root, KIND, handle, DEFAULT, 'draft'),
			serialize({ title: 'Default', editor: [body] } as EntryData),
		);
		await writeFileAtomic(setPath(root, KIND, handle), stringify({ title, collection }));
		if (!sample.template) await writeAll([await withTemplate(root, collection, handle)]);
	});
}

const EMPTY: CompositionNode[] = [];
/** Shown nowhere until someone puts it on a page. `from`: the section to copy, with its drafts. */
export function createSection(
	{ root }: Project,
	{ title, handle }: { title: string; handle: string },
	from?: string,
): Promise<void> {
	return inWriteQueue(async () => {
		if (from !== undefined) await requireSet(root, SECTIONS_KIND, from);
		await requireFree(root, SECTIONS_KIND, handle);
		const variants =
			from === undefined ? [] : [...(await listVariants(root, SECTIONS_KIND, from, readYaml))];
		const drafts = new Map<string, EntryData>(
			variants.map(([name, { draft, live }]) => [name, (draft ?? live)!.data]),
		);
		if (!drafts.has(DEFAULT)) {
			drafts.set(DEFAULT, { title: 'Standard', editor: EMPTY });
		}
		for (const [name, data] of drafts) {
			await writeFileAtomic(
				valuesPath(root, SECTIONS_KIND, handle, name, 'draft'),
				serialize(data),
			);
		}
		await writeFileAtomic(setPath(root, SECTIONS_KIND, handle), stringify({ title }));
	});
}

/** Starts as a copy of Default. Nobody gets it until someone chooses it. */
export function createVariant(
	{ root }: Project,
	kind: LayoutKind,
	handle: string,
	{ title, handle: variant }: { title: string; handle: string },
): Promise<void> {
	return inWriteQueue(async () => {
		await requireSet(root, kind, handle);
		if (!isVariantHandle(variant)) throw invalid('handle', 'Choose another handle');
		if (await loadVariant(root, kind, handle, variant)) {
			throw invalid('handle', 'Another variant has this handle');
		}
		const source = await loadVariant(root, kind, handle, DEFAULT);
		const data = (source?.live ?? source?.draft)?.data ?? {};
		await writeFileAtomic(
			valuesPath(root, kind, handle, variant, 'draft'),
			serialize({ ...data, title }),
		);
	});
}

export function saveVariant(
	{ root }: Project,
	kind: LayoutKind,
	handle: string,
	variant: string,
	changes: Record<string, unknown>,
	seen: SeenVersions,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		await requireSet(root, kind, handle);
		// One that was removed from the disk is written anew, as an entry is.
		if (!isVariantHandle(variant)) throw new SetNotFoundError('No such variant');
		const current = await loadVariant(root, kind, handle, variant);
		requireSeen(current, seen);
		const base = (current?.draft ?? current?.live)?.data ?? {};
		const blueprint = readVariantBlueprint(root, kind);
		const next = applyChanges(base, changes);
		requireKnown(blueprint, base, next);
		const data = requireDraft(blueprint, next);
		requireNoErrors(layoutErrors(kind, data, 'draft'));
		const { fields } = readVariantBlueprint(root, kind);
		requirePolicies(root, fields, [base, current?.live?.data], data);
		await writeFileAtomic(valuesPath(root, kind, handle, variant, 'draft'), serialize(data));
		return loadVariant(root, kind, handle, variant);
	});
}

/** Goes back to what is published. A variant that never was has only its draft. */
export function discardVariant(
	{ root }: Project,
	kind: LayoutKind,
	handle: string,
	variant: string,
	seen: SeenVersions,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		const { versions } = await requireVariant(root, kind, handle, variant);
		requireSeen(versions, seen);
		if (!versions.live) throw invalid('editor', 'Nothing is published to go back to');
		if (versions.draft) await rm(valuesPath(root, kind, handle, variant, 'draft'));
		return loadVariant(root, kind, handle, variant);
	});
}

export const reviewOf = (kind: LayoutKind) =>
	kind.area === 'sections' ? reviewSection : reviewVariant;

/** Makes the draft of one variant live. Entries and their drafts stay as they are. */
export function publishVariant(
	project: Project,
	access: Access,
	kind: LayoutKind,
	handle: string,
	variant: string,
	seen: string,
): Promise<Versions | undefined> {
	return inWriteQueue(async () => {
		const { root } = project;
		const { template, versions } = await requireVariant(root, kind, handle, variant);
		const review = await reviewOf(kind)(project, access, template, variant);
		if (review?.seen !== seen) throw new ImpactChangedError('Something changed after the review');
		requireNoErrors(review.errors);
		if (!versions.draft) return versions;
		// One step: the live variant is replaced and the draft is gone, or nothing changed.
		await rename(
			valuesPath(root, kind, handle, variant, 'draft'),
			valuesPath(root, kind, handle, variant, 'live'),
		);
		return loadVariant(root, kind, handle, variant);
	});
}

type Uses = Awaited<ReturnType<typeof findTemplateUsage>>['uses']['entries'];
/**
 * Entries with other names of a template or a variant. Live versions and drafts are separate files and
 * each keeps the rest of its fields, so nothing unpublished gets to the site.
 */
async function rewriteEntries(
	project: Project,
	uses: Uses,
	change: (data: EntryData, use: Uses[number]) => EntryData,
): Promise<FileEdit[]> {
	const { root } = project;
	const collections = new Map((await listCollections(root)).map((one) => [one.handle, one]));
	const edits: FileEdit[] = [];
	for (const use of uses) {
		const blueprint = await readBlueprint(root, collections.get(use.collection)!);
		for (const version of ['live', 'draft'] as const) {
			const file = use.entry[version];
			if (!file || use[version] === undefined) continue;
			const next = change(file.data, use);
			if (serialize(next) === serialize(file.data)) continue;
			// A file that this change would break is left to people.
			const known = checkFields(blueprint, file.data, 'draft').length;
			if (checkFields(blueprint, next, 'draft').length > known) {
				throw invalid('to', `${use.title} does not take another template`);
			}
			const path = entryPath(root, use, version);
			edits.push({ path, version: file.version, text: serialize(next) });
		}
	}
	return edits;
}
const withLayout = ({ layout: _, ...data }: EntryData, layout: string): EntryData =>
	layout === DEFAULT ? data : { ...data, layout };

/** `to`: the variant that entries get instead. */
export function deleteVariant(
	project: Project,
	access: Access,
	handle: string,
	variant: string,
	{ seen, to }: { seen: string; to?: string | undefined },
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const { template } = await requireVariant(root, KIND, handle, variant);
		if (variant === DEFAULT)
			throw invalid('to', 'Default cannot be deleted: other pages rely on it');
		const { usage, uses } = await findTemplateUsage(project, access, template, variant, []);
		if (usage.seen !== seen) throw new ImpactChangedError('Something changed after the review');
		if (uses.entries.length > 0 && !usage.choices.some((one) => one.handle === to)) {
			throw invalid('to', 'Choose another layout for the entries');
		}
		const edits = await rewriteEntries(project, uses.entries, (data) =>
			variantOf(data) === variant ? withLayout(data, to!) : data,
		);
		await writeAll(edits, () => removeVariant(root, KIND, handle, variant));
	});
}
async function removeVariant(root: string, kind: LayoutKind, handle: string, variant: string) {
	for (const version of ['live', 'draft'] as const) {
		await rm(valuesPath(root, kind, handle, variant, version), { force: true });
	}
}

/**
 * Moves a section to Deleted, or removes one variant of it. Nothing takes its place, so nothing may
 * have it: no page, no template, and no draft of either.
 */
export function deleteSection(
	project: Project,
	access: Access,
	handle: string,
	variant: string | undefined,
	by: string,
	seen: string,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const section = await requireSet(root, SECTIONS_KIND, handle);
		if (variant !== undefined) await requireVariant(root, SECTIONS_KIND, handle, variant);
		if (variant === DEFAULT) {
			throw invalid('', 'Standard cannot be deleted: a page without a variant of its own gets it');
		}
		const { usage, isUsed } = await findSectionUsage(project, access, section, variant);
		if (usage.seen !== seen) throw new ImpactChangedError('Something changed after the review');
		if (isUsed) {
			throw invalid('', 'It is still in use. Remove it from every page and template first');
		}
		if (variant === undefined) await deleteFolder(root, SECTIONS_KIND.area, handle, by);
		else await removeVariant(root, SECTIONS_KIND, handle, variant);
	});
}

/** Published templates that can take the place of this one. */
export async function replacementsFor({ root }: Project, handle: string) {
	const found: { handle: string; title: string }[] = [];
	for (const one of await listSets(root, KIND)) {
		if (one.handle === handle) continue;
		if (!liveVariants(await listVariants(root, KIND, one.handle)).has(DEFAULT)) continue;
		found.push({ handle: one.handle, title: one.title });
	}
	return found;
}

/** Bindings of the template that these collections have no fields for. */
async function requireFit(project: Project, template: string, collections: readonly Collection[]) {
	for (const collection of collections) {
		const { fields } = await readBlueprint(project.root, collection);
		const [message] = await fitErrors(project, template, fields);
		if (message) throw invalid('to', `${collection.title}: ${message}`);
	}
}

/**
 * Moves the template to Deleted. Its collections and pages get another one first; a layout that it does
 * not have becomes Default.
 */
export function deleteTemplate(
	project: Project,
	access: Access,
	handle: string,
	by: string,
	{ seen, to }: { seen: string; to?: string | undefined },
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const template = await requireSet(root, KIND, handle);
		const others = await replacementsFor(project, handle);
		const { usage, uses } = await findTemplateUsage(project, access, template, undefined, others);
		if (usage.seen !== seen) throw new ImpactChangedError('Something changed after the review');
		const isUsed = uses.collections.length > 0;
		if (isUsed && !others.some((one) => one.handle === to)) {
			throw invalid('to', 'Choose a template to use instead');
		}
		const edits: FileEdit[] = [];
		if (isUsed) {
			await requireFit(project, to!, uses.collections);
			const live = liveVariants(await listVariants(root, KIND, to!));
			for (const collection of uses.collections) {
				if (collection.template === handle) {
					edits.push(await withTemplate(root, collection.handle, to));
				}
			}
			const change = (data: EntryData, { collection }: Uses[number]) => {
				const own = uses.collections.find((one) => one.handle === collection)!;
				if (templateOf(own, data) !== handle) return data;
				const next = data.template === handle ? { ...data, template: to } : data;
				return withLayout(next, live.has(variantOf(data)) ? variantOf(data) : DEFAULT);
			};
			edits.push(...(await rewriteEntries(project, uses.entries, change)));
		}
		await writeAll(edits, () => deleteFolder(root, KIND.area, handle, by));
	});
}
