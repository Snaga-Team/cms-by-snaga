import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import {
	type BlueprintDraft,
	type OwnerArea,
	type RawField,
	type RawSection,
	type RawTab,
} from '../../blueprint-draft.ts';
import { canSection } from '../access/access.ts';
import { listContainers } from '../assets/assets.ts';
import {
	BlueprintChangedError,
	BlueprintNotFoundError,
	findOwner,
	listOwners,
	openBlueprint,
	reservedHandles,
	ReviewNeededError,
	saveBlueprint,
} from './blueprint-files.ts';
import type { Owner } from './blueprint-files-types.ts';
import { checkFields, defaultsOf } from './field-checks.ts';
import { reservedInside } from './blueprint-schema.ts';
import { listCollections } from '../storage/collections.ts';
import {
	checkAny,
	countBlueprints,
	countUses,
	createFieldset,
	definitionsOf,
	deleteFieldset,
	FieldsetUsedError,
	listFieldsets,
	newFieldsetSchema,
	openAll,
	usesOf,
	type Opened,
} from './fieldsets.ts';
import { readChoices } from '../content/entry-view.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { FileChangedError, HalfChangedError } from '../storage/files.ts';
import { findMentioned } from '../content/mentioned.ts';
import { formNames, relatedChoices } from '../content/related.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import {
	describeChanges,
	findValues,
	rowsInside,
	savedRows,
	type SavedRow,
} from './schema-changes.ts';
import { listTaxonomies } from '../taxonomies/taxonomies.ts';
import { errorLog } from '../log.ts';
import type {
	BlueprintCheck,
	BlueprintList,
	BlueprintRow,
	BlueprintView,
	FieldsetList,
	FieldsetRow,
	FieldsetUsage,
	Named,
} from './blueprint-types.ts';

const logError = errorLog('Blueprints');

const nested = z.unknown().refine((value) => JSON.stringify(value ?? null).length < 100_000);
const sectionSchema = z.looseObject({ handle: z.string().max(60), label: z.string().max(100) });
// Zod types the other keys as unknown. The settings of `RawField` are checked when it is saved.
const fieldSchema: z.ZodType<RawField> = z
	.looseObject({
		handle: z.string().max(60),
		type: z.string().max(60),
		// A file can have a label only of its own.
		sections: z
			.array(sectionSchema.partial({ label: true }))
			.max(100)
			.optional(),
		fields: z.lazy(() => z.array(fieldSchema).max(500)).optional(),
	})
	.catchall(nested) as z.ZodType<RawField>;
const tabSchema: z.ZodType<RawTab> = z.looseObject({
	handle: z.string().max(60),
	label: z.string().max(100),
	sections: z.array(sectionSchema).max(100),
}) as z.ZodType<RawTab>;
const draftSchema: z.ZodType<BlueprintDraft> = z.strictObject({
	title: z
		.string()
		.trim()
		.min(1, 'Title is required')
		.max(100, 'Use up to 100 characters')
		.regex(/^[^\p{Cc}]*$/u, 'Use one line'),
	tabs: z.array(tabSchema).max(50).optional(),
	fields: z.array(fieldSchema).max(500),
	max_depth: z.number().int().min(1).max(5).optional(),
});
const movesSchema = z
	.array(
		z.strictObject({ from: z.string().max(300), to: z.string().max(60), migrate: z.boolean() }),
	)
	.max(500)
	.refine((moves) => new Set(moves.map(({ from }) => from)).size === moves.length)
	.default([]);
const saveSchema = z.strictObject({
	draft: draftSchema,
	seen: z.string().optional(),
	moves: movesSchema,
	reviewed: z.string().optional(),
});
const createSchema = z.strictObject({
	...newFieldsetSchema.shape,
	fields: z.array(fieldSchema).max(500).optional(),
	sections: z.array(sectionSchema).max(100).optional(),
});
const deleteSchema = z.strictObject({ seen: z.string(), detachAll: z.boolean() });
const checkSchema = z.strictObject({
	draft: draftSchema,
	moves: movesSchema,
	locale: z.string().optional(),
	values: z.record(z.string(), z.unknown()).optional(),
});

/** At any depth: in repeaters, replicators and sections too. */
function patternsIn(value: unknown, found = new Set<unknown>()): Set<unknown> {
	if (typeof value !== 'object' || value === null) return found;
	for (const [key, inner] of Object.entries(value)) {
		if (key === 'pattern') found.add(inner);
		patternsIn(inner, found);
	}
	return found;
}

async function describeRow(root: string, area: OwnerArea, handle: string): Promise<BlueprintRow> {
	const owner = await findOwner(root, area, handle);
	const file = await stat(join(root, owner.path)).catch(() => undefined);
	// One broken file must not hide the others.
	const open = await openBlueprint(root, owner).catch((error) => void logError(error));
	return {
		area,
		owner: handle,
		title: open?.draft.title ?? owner.title,
		path: owner.path,
		ownerTitle: owner.title,
		fields: open?.draft.fields.length,
		updated: file?.mtime.toISOString(),
		uses: await countUses(root, owner),
	};
}

async function describeFieldsets(root: string): Promise<FieldsetRow[]> {
	// One broken file must not hide the others.
	const all = await openAll(root, logError);
	const byHandle = new Map<string, Opened>(
		all.flatMap((one) => (one.owner.area === 'fieldsets' ? [[one.owner.handle, one]] : [])),
	);
	const rows: FieldsetRow[] = [];
	for (const handle of await listFieldsets(root)) {
		const owner = await findOwner(root, 'fieldsets', handle);
		const file = await stat(join(root, owner.path)).catch(() => undefined);
		const draft = byHandle.get(handle)?.open.draft;
		rows.push({
			handle,
			title: draft?.title ?? owner.title,
			path: owner.path,
			fields: draft?.fields.length,
			updated: file?.mtime.toISOString(),
			blueprints: countBlueprints(handle, all),
			fieldsets: new Set(
				usesOf(handle, all).flatMap(({ area, owner }) => (area === 'fieldsets' ? [owner] : [])),
			).size,
		});
	}
	return rows.sort((a, b) => a.title.localeCompare(b.title, 'en'));
}

const named = (items: Named[]): Named[] => items.map(({ handle, title }) => ({ handle, title }));

/** Answers `/admin/api/blueprints…`. The session is already checked, the rights are not. */
export async function handleBlueprintsApi({
	project,
	access,
	auth: people,
	userId,
	request,
	path,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path'> & {
	auth: Pick<People, 'account' | 'users' | 'reviews'>;
}): Promise<Response> {
	if (!canSection(access, 'blueprints', 'view')) return notFound();
	const mayManage = canSection(access, 'blueprints', 'manage');
	const { root, config } = project;
	const { method } = request;
	const locales = config.sites.map(({ locale }) => locale);
	const [, area, handle, action, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();

	/** What is saved in all places of the fieldset. */
	async function rowsOfFieldset(fieldset: string, all: Opened[]) {
		const found: SavedRow[] = [];
		for (const { owner, open } of all) {
			const places = usesOf(fieldset, [{ owner, open }]);
			if (owner.area === 'fieldsets' || places.length === 0) continue;
			const saved = await savedRows(project, owner);
			for (const { field } of places) {
				let { fields } = open.blueprint;
				let rows = saved;
				for (const name of field.split('/')) {
					const step = fields.find(({ handle }) => handle === name);
					if (!step) break;
					rows = rowsInside(rows, step);
					fields = 'fields' in step ? step.fields : [];
				}
				found.push(...rows);
			}
		}
		return found;
	}

	async function view(owner: Owner): Promise<BlueprintView> {
		const { draft, blueprint, unknown, yaml, version } = await openBlueprint(root, owner);
		const all = await openAll(root, logError);
		const isFieldset = owner.area === 'fieldsets';
		const rows = isFieldset
			? await rowsOfFieldset(owner.handle, all)
			: await savedRows(project, owner);
		const { used, unused } = await findValues(project, owner.area, blueprint.fields, rows);
		const reserved = isFieldset ? reservedInside : reservedHandles(owner.area);
		return {
			area: owner.area,
			owner: owner.handle,
			ownerTitle: isFieldset ? draft.title : owner.title,
			path: owner.path,
			uses: isFieldset ? countBlueprints(owner.handle, all) : await countUses(root, owner),
			draft,
			system: blueprint.fields.flatMap((field) => (field.system ? [field.handle] : [])),
			reserved,
			reservedInside,
			unused: unused.filter(({ path }) => !reserved.includes(path)),
			used,
			unknown,
			yaml,
			seen: version,
			containers: named(await listContainers(root)),
			taxonomies: named(await listTaxonomies(root)),
			collections: named(await listCollections(root)),
			forms: await formNames(root, access),
			fieldsets: definitionsOf(all),
			locales,
			mayManage,
			seesLibrary: canSection(access, 'assets', 'view'),
		};
	}

	try {
		if (area === undefined) {
			if (method !== 'GET') return notFound();
			const rows = [];
			for (const owner of await listOwners(root)) {
				rows.push(await describeRow(root, owner.area, owner.handle));
			}
			return json({ rows, mayManage } satisfies BlueprintList);
		}
		if (area === 'fieldsets' && handle === undefined) {
			if (method === 'GET') {
				const rows = await describeFieldsets(root);
				return json({ rows, mayManage } satisfies FieldsetList);
			}
			if (method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, createSchema);
			if (body.response) return body.response;
			const { fields, sections, ...settings } = body.data;
			const content = fields && { fields, sections: sections as RawSection[] | undefined };
			await createFieldset(project, settings, content);
			return json(await view(await findOwner(root, area, settings.handle)), { status: 201 });
		}
		const owner = await findOwner(root, area, handle ?? '');
		if (area === 'fieldsets' && action === 'usage' && method === 'GET') {
			const { version, draft } = await openBlueprint(root, owner);
			const uses = usesOf(owner.handle, await openAll(root, logError));
			return json({ title: draft.title, uses, seen: version } satisfies FieldsetUsage);
		}
		if (area === 'fieldsets' && action === undefined && method === 'DELETE') {
			if (!mayManage) return forbidden();
			const body = await readBody(request, deleteSchema);
			if (body.response) return body.response;
			await deleteFieldset(project, owner.handle, body.data);
			return new Response(null, { status: 204 });
		}
		if (action === undefined && method === 'GET') return json(await view(owner));
		if (action === undefined && method === 'PUT') {
			if (!mayManage) return forbidden();
			const body = await readBody(request, saveSchema);
			if (body.response) return body.response;
			const { draft, seen, moves, reviewed } = body.data;
			const save = { draft, seen, moves, reviewed };
			await saveBlueprint(project, area, owner.handle, save, checkAny, people.reviews);
			return json(await view(await findOwner(root, area, owner.handle)));
		}
		if (action === 'check' && method === 'POST') {
			const body = await readBody(request, checkSchema);
			if (body.response) return body.response;
			const { draft, moves, values, locale = locales[0]! } = body.data;
			if (!locales.includes(locale)) return notFound();
			if (values && !mayManage) {
				// An expression runs on the server, so it has to come from someone who may save it.
				const saved = patternsIn((await openBlueprint(root, owner)).draft);
				if (!patternsIn(draft).isSubsetOf(saved)) return forbidden();
			}
			const checked = await checkAny(project, owner, draft, moves);
			const { errors, blueprint, yaml, changes, reviewed, consumers = [] } = checked;
			const mentioned = values && (await findMentioned(root, values));
			return json({
				errors,
				yaml,
				changes: describeChanges(access, changes),
				reviewed,
				consumers,
				fields: blueprint?.fields,
				tabs: blueprint?.tabs,
				defaults: blueprint ? defaultsOf(blueprint, { user: userId, locale }) : {},
				valueErrors:
					blueprint && values ? checkFields(blueprint, values, 'publish', mentioned) : [],
				...(blueprint
					? await relatedChoices(project, access, people, blueprint, locale, userId)
					: {
							entryChoices: [],
							peopleChoices: undefined,
							menuChoices: [],
							formChoices: undefined,
							collectionChoices: [],
							sectionChoices: [],
						}),
				choices:
					blueprint && canSection(access, 'taxonomies', 'view')
						? await readChoices(root, blueprint, locale, locales[0]!)
						: undefined,
			} satisfies BlueprintCheck);
		}
		return notFound();
	} catch (error) {
		if (error instanceof BlueprintNotFoundError) return notFound();
		if (error instanceof InvalidFieldsError) {
			return apiError(422, 'invalid', 'Check the highlighted settings', { errors: error.errors });
		}
		if (error instanceof FieldsetUsedError) {
			return apiError(409, 'in-use', 'Something started to use the fieldset. Review its uses.');
		}
		if (error instanceof BlueprintChangedError) {
			return apiError(409, 'conflict', 'The blueprint changed after you opened it');
		}
		if (error instanceof ReviewNeededError) {
			return apiError(409, 'review', 'Review what changes in saved content first');
		}
		// Someone edited a file by hand in this very moment.
		if (error instanceof FileChangedError) {
			return apiError(409, 'review', 'Saved content changed meanwhile. Review the changes again.');
		}
		if (error instanceof HalfChangedError) {
			logError(error);
			const message = 'The change stopped halfway and could not be undone. Check the site in Git.';
			return apiError(500, 'half-changed', message);
		}
		return diskError(error);
	}
}
