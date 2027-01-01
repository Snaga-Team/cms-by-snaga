import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { requireUses } from '../assets/uses.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { goneSchema, movedSchema, withRedirects } from '../seo/redirects.ts';
import type { PageRef } from '../seo/redirect-schemas.ts';
import { routeSchema } from '../storage/collections.ts';
import { idOf } from './taxonomies.ts';
import {
	newTermSchema,
	textsSchema,
	type TaxonomiesContext,
	type TaxonomyContext,
} from './taxonomies-context.ts';
import { describeTerm, reviewTaxonomy, reviewTerm } from './taxonomies-view.ts';
import {
	createTaxonomy,
	createTerm,
	deleteTaxonomy,
	deleteTerm,
	eraseTaxonomy,
	eraseTerm,
	restoreTaxonomy,
	restoreTerm,
	saveTerm,
	TermChangedError,
	updateTaxonomy,
} from './taxonomy-changes.ts';

const title = z.string().trim().min(1, 'Title is required').max(100, 'Use up to 100 characters');
const route = z
	.string()
	.trim()
	.max(200)
	.refine(
		(path) => !path || routeSchema.safeParse(path).success,
		'Use lowercase letters, digits and -, with {slug} at the end',
	)
	.transform((path) => path || undefined);
export const newTaxonomySchema = z.strictObject({
	title,
	route,
	handle: z
		.string()
		.trim()
		.min(1, 'Handle is required')
		.max(60, 'Handle is too long')
		.regex(/^[a-z0-9_-]+$/, 'Use lowercase letters, digits, - and _'),
});
const updateSchema = z.strictObject({ title, route, seen: z.string(), redirect: movedSchema });
const saveTermSchema = z.strictObject({
	changes: textsSchema,
	seen: z.string(),
	/** Locales by field: outdated translations that are still right. */
	confirmed: z.record(z.string(), z.array(z.string())).default({}),
	redirect: movedSchema,
});
const deleteTermSchema = z.strictObject({
	seen: z.string(),
	replacement: z.string().optional(),
	redirectTo: goneSchema,
});
const deleteSchema = z.strictObject({
	seen: z.string(),
	handle: z.string(),
	redirectTo: goneSchema,
});

/** `POST taxonomies` */
export async function createNewTaxonomy({
	project,
	request,
	mayManage,
}: TaxonomiesContext): Promise<Response> {
	if (!mayManage) return forbidden();
	const body = await readBody(request, newTaxonomySchema);
	if (body.response) return body.response;
	await createTaxonomy(project, body.data);
	return json({ handle: body.data.handle }, { status: 201 });
}

/** Undefined: neither `POST …/restore` nor `DELETE`. */
function deletedAction({ method }: Request, action: string | undefined) {
	if (action === 'restore' && method === 'POST') return 'restore';
	return action === undefined && method === 'DELETE' ? 'erase' : undefined;
}

/** `taxonomies/deleted/<handle>` */
export async function restoreOrEraseTaxonomy(
	{ project, request, mayManage }: TaxonomiesContext,
	handle: string,
	action: string | undefined,
): Promise<Response> {
	const wanted = deletedAction(request, action);
	if (!wanted) return notFound();
	if (!mayManage) return forbidden();
	if (wanted === 'erase') await eraseTaxonomy(project.root, handle);
	else await withRedirects(project, {}, () => restoreTaxonomy(project, handle));
	return json({ handle });
}

/** `taxonomies/<handle>/deleted/<key>` */
export async function restoreOrEraseTerm(
	{ project, request, mayManage, taxonomy: { handle } }: TaxonomyContext,
	key: string,
	action: string | undefined,
): Promise<Response> {
	const wanted = deletedAction(request, action);
	if (!wanted) return notFound();
	if (!mayManage) return forbidden();
	if (wanted === 'erase') await eraseTerm(project.root, handle, key);
	else await withRedirects(project, {}, () => restoreTerm(project, handle, key));
	return json({ key });
}

/** `PUT taxonomies/<handle>` */
export async function saveTaxonomy({
	project,
	request,
	mayManage,
	taxonomy: { handle },
}: TaxonomyContext): Promise<Response> {
	if (!mayManage) return forbidden();
	const body = await readBody(request, updateSchema);
	if (body.response) return body.response;
	const { redirect, ...definition } = body.data;
	await withRedirects(project, { moved: redirect }, () =>
		updateTaxonomy(project, handle, definition),
	);
	return json({ handle });
}

/** `DELETE taxonomies/<handle>` */
export async function removeTaxonomy(context: TaxonomyContext): Promise<Response> {
	const { project, userId, request, mayManage, taxonomy } = context;
	const { handle } = taxonomy;
	if (!mayManage) return forbidden();
	const body = await readBody(request, deleteSchema);
	if (body.response) return body.response;
	if (body.data.handle !== handle) {
		throw new InvalidFieldsError([{ handle: 'handle', message: `Type ${handle} to confirm` }]);
	}
	const { redirectTo: gone, seen } = body.data;
	const leaves = (page: PageRef) => 'term' in page && page.term.startsWith(`${handle}/`);
	await withRedirects(project, { gone, leaves }, () =>
		deleteTaxonomy(project.root, handle, userId, async (current) =>
			requireUses(await reviewTaxonomy(context, current), seen, 'taxonomy'),
		),
	);
	return json({ deleted: true });
}

/** `POST taxonomies/<handle>/terms` */
export async function createNewTerm(context: TaxonomyContext): Promise<Response> {
	const { project, request, mayManage, taxonomy } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, newTermSchema);
	if (body.response) return body.response;
	const term = await createTerm(project, taxonomy.handle, body.data.texts);
	return json(await describeTerm(context, term), { status: 201 });
}

/** `PUT taxonomies/<handle>/terms/<key>` */
export async function saveTexts(context: TaxonomyContext, key: string): Promise<Response> {
	const { project, request, mayManage, taxonomy } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, saveTermSchema);
	if (body.response) return body.response;
	const { changes, seen, confirmed, redirect } = body.data;
	try {
		const term = await withRedirects(project, { moved: redirect }, () =>
			saveTerm(project, taxonomy.handle, key, changes, seen, confirmed),
		);
		return json(await describeTerm(context, term));
	} catch (error) {
		if (!(error instanceof TermChangedError)) throw error;
		return apiError(409, 'changed', 'Someone else changed this term', {
			current: await describeTerm(context, error.current),
		});
	}
}

/** `DELETE taxonomies/<handle>/terms/<key>` */
export async function removeTerm(context: TaxonomyContext, key: string): Promise<Response> {
	const { project, userId, request, mayManage, taxonomy } = context;
	const { handle } = taxonomy;
	if (!mayManage) return forbidden();
	const body = await readBody(request, deleteTermSchema);
	if (body.response) return body.response;
	const { seen, replacement, redirectTo: gone } = body.data;
	const id = idOf({ taxonomy: handle, key });
	const leaves = (page: PageRef) => 'term' in page && page.term === id;
	await withRedirects(project, { gone, leaves }, () =>
		deleteTerm(project, handle, key, userId, replacement, async (term) =>
			requireUses(await reviewTerm(context, term), seen, 'term'),
		),
	);
	return json({ deleted: true });
}
