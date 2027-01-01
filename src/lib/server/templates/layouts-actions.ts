import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { compositionProblem, type CompositionNode } from '../../composition.ts';
import { can } from '../access/access.ts';
import { termIdsIn } from '../blueprints/references-in.ts';
import { CLOSED_TERMS, knowsTerms } from '../content/content-errors.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { relatedProblem, sourceProblem } from '../content/related.ts';
import { SetConflictError } from '../globals/global-changes.ts';
import { newSetFields } from '../globals/set-answers.ts';
import { apiError, forbidden, readBody } from '../responses.ts';
import { previewEdit } from '../visual/preview.ts';
import type { LayoutContext, LayoutsContext, VariantContext } from './layouts-context.ts';
import { isSample, versionsOf } from './layouts-view.ts';
import { leaseSchema, seenSchema, showLease } from './lease-answers.ts';
import { requireEditor, useLease } from './leases.ts';
import {
	createSection,
	createTemplate,
	createVariant,
	deleteSection,
	deleteTemplate,
	deleteVariant,
	discardVariant,
	publishVariant,
	saveVariant,
} from './template-changes.ts';
import type { TemplatePreview } from './templates-types.ts';

const newTemplateSchema = z.strictObject({ ...newSetFields, collection: z.string() });
const newVariantSchema = z.strictObject(newSetFields);
const saveSchema = z.strictObject({
	/** The form sends it for every kind of draft. */
	locale: z.string().optional(),
	changes: z.record(z.string(), z.unknown()),
	seen: seenSchema,
});
const discardSchema = z.strictObject({ seen: seenSchema });
const publishSchema = z.strictObject({ seen: z.string() });
const deleteSchema = z.strictObject({ seen: z.string(), to: z.string().optional() });
const previewSchema = z.strictObject({
	editor: z.custom<CompositionNode[]>((nodes) => compositionProblem(nodes) === undefined),
	sample: z.strictObject({ collection: z.string(), key: z.string(), locale: z.string() }),
});

/** Someone else was faster: the answer has what is there now, and what was sent. */
export async function answerConflict(
	context: LayoutsContext,
	error: SetConflictError,
	yours?: Record<string, unknown>,
): Promise<Response> {
	return apiError(409, 'conflict', `The ${context.own.kind.thing} changed after you opened it`, {
		current: await versionsOf(context, error.current),
		yours,
	});
}

/** `POST <area>` */
export async function createLayout(context: LayoutsContext): Promise<Response> {
	const { isSection, project, access, request, mayManage } = context;
	if (!mayManage) return forbidden();
	if (isSection) return createNewSection(context);
	const body = await readBody(request, newTemplateSchema);
	if (body.response) return body.response;
	const { collection, handle } = body.data;
	// A closed collection is the same as no collection.
	if (!project.config.sites.some(({ locale }) => can(access, 'view', collection, locale))) {
		throw new InvalidFieldsError([
			{ handle: 'collection', message: 'Choose a collection with pages' },
		]);
	}
	await createTemplate(project, body.data);
	return json({ handle }, { status: 201 });
}

/** `from`: the section to copy. */
async function createNewSection(
	{ project, request }: LayoutsContext,
	from?: string,
): Promise<Response> {
	const body = await readBody(request, newVariantSchema);
	if (body.response) return body.response;
	await createSection(project, body.data, from);
	return json({ handle: body.data.handle }, { status: 201 });
}

/** `POST sections/<handle>/copy` */
export const copySection = async (context: LayoutContext): Promise<Response> =>
	context.mayManage ? createNewSection(context, context.layout.handle) : forbidden();

/** `DELETE <area>/<handle>` */
export async function removeLayout(context: LayoutContext): Promise<Response> {
	const { own, isSection, project, access, userId, request, mayManage, layout } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, deleteSchema);
	if (body.response) return body.response;
	const { handle } = layout;
	requireEditor(project.root, own.kind, handle, userId);
	await (isSection
		? deleteSection(project, access, handle, undefined, userId, body.data.seen)
		: deleteTemplate(project, access, handle, userId, body.data));
	return json({ deleted: true });
}

/** `POST <area>/<handle>/lease` */
export async function changeLease(context: LayoutContext): Promise<Response> {
	const { own, project, access, people, userId, request, mayManage, layout } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, leaseSchema);
	if (body.response) return body.response;
	const { action, to } = body.data;
	if (action === 'take' && !access.admin) return forbidden();
	const lease = useLease(project.root, own.kind, layout.handle, userId, action, to);
	return json(showLease(lease, access, people, userId));
}

/** `POST <area>/<handle>/variants` */
export async function createNewVariant(context: LayoutContext): Promise<Response> {
	const { own, project, userId, request, mayManage, layout } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, newVariantSchema);
	if (body.response) return body.response;
	requireEditor(project.root, own.kind, layout.handle, userId);
	await createVariant(project, own.kind, layout.handle, body.data);
	return json({ handle: body.data.handle }, { status: 201 });
}

/** An answer if the values name what the person may not see. */
async function refuse(
	{ project, access, people, userId, variants }: VariantContext,
	sent: Record<string, unknown>,
): Promise<Response | undefined> {
	/** What the person already sees in the template can stay or come back. */
	const readSeen = async () =>
		[...variants.values()].flatMap(({ live, draft }) => [live?.data, draft?.data]);
	if (termIdsIn(sent).size > 0 && !knowsTerms(access, sent, await readSeen())) {
		return forbidden(CLOSED_TERMS);
	}
	const problem =
		(await relatedProblem(project, access, people, userId, [sent], readSeen)) ??
		(await sourceProblem(project, access, sent, await readSeen()));
	return problem ? forbidden(problem) : undefined;
}

/** `POST …/variants/<variant>/preview` */
export async function previewVariant(context: VariantContext): Promise<Response> {
	const { own, project, access, people, userId, request, layout, variant } = context;
	const body = await readBody(request, previewSchema);
	if (body.response) return body.response;
	const { editor, sample } = body.data;
	// The page would show what the elements name.
	const refused = await refuse(context, { editor });
	if (refused) return refused;
	const found = (await isSample(context, sample))
		? await previewEdit(project, people.copies, access, userId, sample, {
				area: own.kind.area,
				handle: layout.handle,
				part: variant,
				data: { editor },
			})
		: undefined;
	return json({ href: found?.href, data: found?.data } satisfies TemplatePreview);
}

// ——— The rights and the lease are checked before these. ———

/** `PUT …/variants/<variant>` */
export async function saveValues(context: VariantContext): Promise<Response> {
	const { own, project, request, layout, variant } = context;
	const body = await readBody(request, saveSchema);
	if (body.response) return body.response;
	const { changes, seen } = body.data;
	const refused = await refuse(context, changes);
	if (refused) return refused;
	try {
		const saved = await saveVariant(project, own.kind, layout.handle, variant, changes, seen);
		return json(await versionsOf(context, saved));
	} catch (error) {
		if (error instanceof SetConflictError) return answerConflict(context, error, changes);
		throw error;
	}
}

/** `DELETE …/variants/<variant>/draft` */
export async function discardDraft(context: VariantContext): Promise<Response> {
	const { own, project, request, layout, variant } = context;
	const body = await readBody(request, discardSchema);
	if (body.response) return body.response;
	const left = await discardVariant(project, own.kind, layout.handle, variant, body.data.seen);
	return json(await versionsOf(context, left));
}

/** `POST …/variants/<variant>/publish` */
export async function publishDraft(context: VariantContext): Promise<Response> {
	const { own, project, access, request, layout, variant } = context;
	const body = await readBody(request, publishSchema);
	if (body.response) return body.response;
	const { seen } = body.data;
	const live = await publishVariant(project, access, own.kind, layout.handle, variant, seen);
	return json(await versionsOf(context, live));
}

/** `DELETE …/variants/<variant>` */
export async function removeVariant(context: VariantContext): Promise<Response> {
	const { isSection, project, access, userId, request, layout, variant } = context;
	const body = await readBody(request, deleteSchema);
	if (body.response) return body.response;
	await (isSection
		? deleteSection(project, access, layout.handle, variant, userId, body.data.seen)
		: deleteVariant(project, access, layout.handle, variant, body.data));
	return json({ deleted: true });
}
