import { boundErrors } from '../templates/templates.ts';
import { rm } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { stringify } from 'yaml';
import { z } from 'zod';
import {
	detach,
	type BlueprintDraft,
	type RawField,
	type RawFieldset,
	type RawSection,
} from '../../blueprint-draft.ts';
import { CONTENT, type FieldError } from '../../field-types.ts';
import { isStructure } from '../../structure.ts';
import {
	BlueprintChangedError,
	checkDraft,
	findOwner,
	listOwners,
	openBlueprint,
	pathOf,
	readText,
	trailOf,
	writeYaml,
	type CheckedBlueprint,
	type OpenBlueprint,
} from './blueprint-files.ts';
import type { Owner } from './blueprint-files-types.ts';
import { expand, fieldsetPath, fieldsetsIn, NestingError } from './blueprint-read.ts';
import { type Field } from './blueprint-schema.ts';
import { exists } from '../content/deleted-folders.ts';
import { InvalidFieldsError, invalid } from '../content/entry-errors.ts';
import { listRefs } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import {
	inWriteQueue,
	listFiles,
	writeAll,
	writeFileAtomic,
	type FileEdit,
} from '../storage/files.ts';
import {
	blockedErrors,
	mergeChanges,
	planChange,
	reviewToken,
	type Move,
	type Plan,
} from './schema-changes.ts';
import { listTerms } from '../taxonomies/taxonomies.ts';
import { errorLog } from '../log.ts';
import type { Consumer, FieldsetUse } from './fieldsets-types.ts';

const logError = errorLog('Blueprints');

export class FieldsetUsedError extends Error {
	override name = 'FieldsetUsedError';
}

export const newFieldsetSchema = z.strictObject({
	title: z
		.string()
		.trim()
		.min(1, 'Title is required')
		.max(100, 'Use up to 100 characters')
		.regex(/^[^\p{Cc}]*$/u, 'Use one line'),
	handle: z
		.string()
		.trim()
		.min(1, 'Handle is required')
		.max(60, 'Handle is too long')
		.regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, digits and _, starting with a letter'),
	/** Handle of a fieldset to copy. */
	source: z.string().optional(),
});

export const listFieldsets = async (root: string): Promise<string[]> =>
	(await listFiles(`${root}/fieldsets`)).flatMap(
		(name) => /^([a-z][a-z0-9_]*)\.yaml$/.exec(name)?.[1] ?? [],
	);

export async function countUses(root: string, { area, handle }: Pick<Owner, 'area' | 'handle'>) {
	if (area === 'collections') {
		return new Set((await listRefs(root, handle)).map(({ key }) => key)).size;
	}
	return area === 'taxonomies' ? (await listTerms(root, handle, '')).length : 1;
}

export interface Opened {
	owner: Owner;
	open: OpenBlueprint;
}
/**
 * All blueprints and fieldsets. `onerror` takes a broken file. Without it nothing is known about the
 * uses, so the error goes on.
 */
export async function openAll(root: string, onerror?: (error: unknown) => void): Promise<Opened[]> {
	const all: Opened[] = [];
	const owners = [
		...(await listOwners(root)),
		...(await listFieldsets(root)).map((handle) => ({ area: 'fieldsets', handle })),
	];
	for (const { area, handle } of owners) {
		const owner = await findOwner(root, area, handle);
		try {
			all.push({ owner, open: await openBlueprint(root, owner) });
		} catch (error) {
			if (!onerror) throw error;
			onerror(error);
		}
	}
	return all;
}

interface Place {
	labels: string[];
	handles: string[];
	isDirect: boolean;
}
function placesOf(fieldset: string, fields: readonly Field[]): Place[] {
	return fields.filter(isStructure).flatMap((field) => {
		const own = field.fieldset === fieldset;
		return [
			...(own ? [{ labels: [field.label], handles: [field.handle], isDirect: true }] : []),
			...placesOf(fieldset, field.fields).map(({ labels, handles, isDirect }) => ({
				labels: [field.label, ...labels],
				handles: [field.handle, ...handles],
				isDirect: isDirect && field.fieldset === undefined,
			})),
		];
	});
}

const titleOf = ({ owner, open }: Opened) =>
	owner.area === 'fieldsets' ? open.draft.title : owner.title;

/** Every instance in blueprints, and direct ones in other fieldsets. */
export function usesOf(fieldset: string, all: readonly Opened[]): FieldsetUse[] {
	return all.flatMap((opened) => {
		const { area, handle } = opened.owner;
		return placesOf(fieldset, opened.open.blueprint.fields)
			.filter(({ isDirect }) => isDirect || area !== 'fieldsets')
			.map(({ labels, handles, isDirect }) => ({
				area,
				owner: handle,
				path: [titleOf(opened), ...labels].join(' / '),
				field: handles.join('/'),
				isDirect,
			}));
	});
}
/** Distinct blueprints, also through other fieldsets. */
export const countBlueprints = (fieldset: string, all: readonly Opened[]) =>
	all.filter(
		({ owner, open }) =>
			owner.area !== 'fieldsets' && placesOf(fieldset, open.blueprint.fields).length > 0,
	).length;

const rawOf = ({ draft }: Pick<OpenBlueprint, 'draft'>, handle: string): RawFieldset => {
	const sections = draft.tabs?.[0]?.sections;
	const isPlain = sections?.length === 1 && Object.keys(sections[0]!).length === 2;
	const isUsual = isPlain && sections[0]!.handle === 'main' && sections[0]!.label === 'Main';
	return {
		handle,
		title: draft.title,
		fields: draft.fields,
		...(!isUsual && { sections }),
	};
};
/** For the builder. A broken one is not offered. */
export const definitionsOf = (all: readonly Opened[]): RawFieldset[] =>
	all
		.filter(({ owner }) => owner.area === 'fieldsets')
		.map(({ owner, open }) => rawOf(open, owner.handle))
		.sort((a, b) => a.title.localeCompare(b.title, 'en'));

interface CheckedFieldset extends CheckedBlueprint {
	consumers: Consumer[];
}
/** The change has to fit every blueprint with the fieldset, or it is not saved at all. */
async function checkFieldset(
	project: Project,
	owner: Owner,
	draft: BlueprintDraft,
	moves: readonly Move[] = [],
): Promise<CheckedFieldset> {
	const { root } = project;
	const checked = await checkDraft(project, owner, draft, moves);
	const { own } = checked;
	if (!own) return { ...checked, consumers: [] };
	const next = {
		title: own.title,
		fields: own.fields,
		sections: own.tabs!.flatMap(({ sections }) => sections),
	};
	const find = fieldsetsIn(root, new Map([[owner.handle, next]]));
	const errors = [...checked.errors];
	const { changes } = checked;
	const plans: Plan[] = [];
	const consumers: Consumer[] = [];
	const broken: string[] = [];
	const all = await openAll(root, (error) => {
		logError(error);
		broken.push(String(error));
	});
	if (broken.length > 0) {
		errors.push({ handle: 'uses', message: BROKEN });
	}
	for (const opened of all) {
		const { owner: consumer, open } = opened;
		if (consumer.area === 'fieldsets' && consumer.handle === owner.handle) continue;
		const places = placesOf(owner.handle, open.blueprint.fields).map(({ handles }) =>
			handles.join('/'),
		);
		if (places.length === 0) continue;
		const found: FieldError[] = [];
		try {
			const fields = await expand(open.own.fields, find, trailOf(consumer));
			const after = { ...open.own, fields };
			// The same fields have a path of their own in each place.
			const own = places.flatMap((place) =>
				moves.map((move) => ({ ...move, from: `${place}/${move.from}` })),
			);
			const plan = await planChange(project, consumer, open.blueprint, after, own);
			found.push(...blockedErrors(consumer, plan.changes));
			found.push(...(await boundErrors(project, consumer, open.blueprint.fields, fields)));
			mergeChanges(changes, plan.changes, places);
			plans.push(plan);
		} catch (error) {
			if (!(error instanceof NestingError)) throw error;
			const { place, message } = error;
			found.push({ handle: `${place.join('/')}.fieldset`, message: `${message}.` });
		}
		const title = titleOf(opened);
		for (const { handle, message } of found) {
			// Here the field stands without the names of the groups around the fieldset.
			const place = places.find((one) => handle.startsWith(`${one}/`));
			const at = place === undefined ? 'uses' : handle.slice(place.length + 1);
			if (errors.some((error) => error.handle === at)) continue;
			errors.push({ handle: at, message: `${title}: ${message}` });
		}
		if (consumer.area === 'fieldsets') continue;
		consumers.push({
			area: consumer.area,
			owner: consumer.handle,
			title,
			uses: await countUses(root, consumer),
			errors: [...new Set(found.map(({ message }) => message))],
		});
	}
	const reviewed = reviewToken(checked.yaml, moves, changes);
	return { ...checked, errors, consumers, plans, reviewed };
}

/** Everything that would stop a save now. */
export const checkAny = (
	project: Project,
	owner: Owner,
	draft: BlueprintDraft,
	moves: readonly Move[],
): Promise<CheckedBlueprint & { consumers?: Consumer[] }> =>
	(owner.area === 'fieldsets' ? checkFieldset : checkDraft)(project, owner, draft, moves);

const BROKEN =
	'A blueprint or a fieldset has mistakes, so its use cannot be checked. Correct its file first.';

/** Empty, a copy of another one, or from fields of a blueprint. */
export function createFieldset(
	project: Project,
	{ title, handle, source }: z.infer<typeof newFieldsetSchema>,
	content?: { fields: RawField[]; sections?: RawSection[] | undefined },
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const path = fieldsetPath(root, handle);
		// A part of every object.
		if (handle === 'constructor') {
			throw invalid('handle', `“${handle}” is kept by the CMS. Use another handle.`);
		}
		if (await exists(path)) throw invalid('handle', 'Another fieldset has this handle');
		let text = stringify({ title, fields: [] });
		if (source !== undefined) {
			const from = await findOwner(root, 'fieldsets', source);
			const { draft, yaml } = await openBlueprint(root, from);
			text = writeYaml(from, yaml, { ...draft, title });
		} else if (content) {
			const owner: Owner = { area: 'fieldsets', handle, title, path: fieldsetPath('', handle) };
			const { fields, sections } = content;
			const empty = { title, tabs: undefined, fields };
			const tabs = sections && [{ handle: CONTENT, label: 'Content', sections }];
			const { errors, yaml } = await checkDraft(project, owner, { ...empty, tabs });
			if (errors.length > 0) throw new InvalidFieldsError(errors);
			text = yaml;
		}
		await writeFileAtomic(path, text);
	});
}

/** With its own copy of the fields in every place of `source`. */
const detachIn = (fields: RawField[], source: RawFieldset): RawField[] =>
	fields.map((field) => {
		if (field.fieldset === source.handle) return detach(field, source);
		return field.fields ? { ...field, fields: detachIn(field.fields, source) } : field;
	});
/** To compare what fields are, not where they come from. */
const withoutLink = (fields: readonly Field[], handle: string): Field[] =>
	fields.map((field) => {
		if (!isStructure(field)) return field;
		const { fieldset, ...rest } = field;
		return {
			...rest,
			...(fieldset !== undefined && fieldset !== handle && { fieldset }),
			fields: withoutLink(field.fields, handle),
		} as Field;
	});

/**
 * With `detachAll` every blueprint keeps the fields as its own first. All files are made and checked
 * before the first one is written, and a failed write puts back those that were.
 */
export function deleteFieldset(
	project: Project,
	handle: string,
	{ seen, detachAll }: { seen: string; detachAll: boolean },
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const owner = await findOwner(root, 'fieldsets', handle);
		const path = pathOf(root, owner);
		if ((await readText(path))?.version !== seen) {
			throw new BlueprintChangedError('The fieldset changed');
		}
		const all = await openAll(root).catch((error: unknown) => {
			logError(error);
			throw invalid('uses', BROKEN);
		});
		const source = definitionsOf(all).find((one) => one.handle === handle)!;
		const edits: FileEdit[] = [];
		for (const { owner: user, open } of all) {
			if (!placesOf(handle, open.own.fields).some(({ isDirect }) => isDirect)) continue;
			if (!detachAll) throw new FieldsetUsedError('The fieldset is in use');
			const fields = detachIn(open.draft.fields, source);
			const after = writeYaml(user, open.yaml, { ...open.draft, fields });
			const { errors, blueprint } = await checkDraft(project, user, { ...open.draft, fields });
			const isSame =
				blueprint &&
				isDeepStrictEqual(
					withoutLink(blueprint.fields, handle),
					withoutLink(open.blueprint.fields, handle),
				);
			if (errors.length > 0 || !isSame) {
				const reason = errors[0]?.message ?? 'Its fields would not stay the same.';
				throw invalid('uses', `${user.title} cannot be detached: ${reason}`);
			}
			edits.push({ path: pathOf(root, user), version: open.version, text: after });
		}
		await writeAll(edits, () => rm(path));
	});
}
