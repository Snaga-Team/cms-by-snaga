import { canSection } from '../access/access.ts';
import type { ApiContext } from '../api-context.ts';
import { usesError } from '../assets/uses.ts';
import { KeyTakenError } from '../content/deleted.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import type { People } from '../content/review-api.ts';
import { apiError, diskError, notFound } from '../responses.ts';
import { readTaxonomy } from './taxonomies.ts';
import {
	createNewTaxonomy,
	createNewTerm,
	removeTaxonomy,
	removeTerm,
	restoreOrEraseTaxonomy,
	restoreOrEraseTerm,
	saveTaxonomy,
	saveTexts,
} from './taxonomies-actions.ts';
import type { TaxonomiesContext, TaxonomyContext } from './taxonomies-context.ts';
import {
	answerDeletedTaxonomies,
	answerDeletedTerms,
	answerSeo,
	answerTaxonomies,
	answerTaxonomy,
	answerTaxonomyUses,
	answerTermUses,
} from './taxonomies-view.ts';
import { TaxonomyChangedError, TaxonomyNotFoundError } from './taxonomy-changes.ts';

/** Answers `/admin/api/taxonomies…`. The session is already checked, the rights are not. */
export async function handleTaxonomiesApi({
	project,
	access,
	auth: people,
	userId,
	request,
	path,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path'> & {
	auth: Pick<People, 'account'>;
}): Promise<Response> {
	if (!canSection(access, 'taxonomies', 'view')) return notFound();
	const { method } = request;
	const [, handle, area, key, action, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();
	const locales = project.config.sites.map(({ locale }) => locale);
	const context: TaxonomiesContext = {
		project,
		access,
		people,
		userId,
		request,
		mayManage: canSection(access, 'taxonomies', 'manage'),
		locales,
		origin: locales[0]!,
	};
	try {
		if (handle === undefined) {
			if (method === 'GET') return await answerTaxonomies(context);
			if (method === 'POST') return await createNewTaxonomy(context);
			return notFound();
		}
		if (handle === 'deleted') {
			// `taxonomies/deleted/<handle>/restore`: here `area` is the handle and `key` the action.
			if (action !== undefined) return notFound();
			if (area !== undefined) return await restoreOrEraseTaxonomy(context, area, key);
			return method === 'GET' ? await answerDeletedTaxonomies(context) : notFound();
		}
		const taxonomy = await readTaxonomy(project.root, handle);
		if (!taxonomy) return notFound();
		return await handleTaxonomy({ ...context, taxonomy }, area, key, action);
	} catch (error) {
		return taxonomyError(error);
	}
}

/** `taxonomies/<handle>` and what is under it. */
async function handleTaxonomy(
	context: TaxonomyContext,
	area: string | undefined,
	key: string | undefined,
	action: string | undefined,
): Promise<Response> {
	const { method } = context.request;
	if (area === undefined) {
		if (method === 'GET') return answerTaxonomy(context);
		if (method === 'PUT') return saveTaxonomy(context);
		if (method === 'DELETE') return removeTaxonomy(context);
		return notFound();
	}
	if (area === 'deleted') {
		if (key !== undefined) return restoreOrEraseTerm(context, key, action);
		return method === 'GET' ? answerDeletedTerms(context) : notFound();
	}
	if (area === 'terms' && key !== undefined) {
		if (action === 'uses' && method === 'GET') return answerTermUses(context, key);
		if (action === undefined && method === 'PUT') return saveTexts(context, key);
		if (action === undefined && method === 'DELETE') return removeTerm(context, key);
		return notFound();
	}
	if (key !== undefined) return notFound();
	if (area === 'terms' && method === 'POST') return createNewTerm(context);
	if (area === 'uses' && method === 'GET') return answerTaxonomyUses(context);
	if (area === 'seo' && method === 'POST' && context.taxonomy.route) return answerSeo(context);
	return notFound();
}

function taxonomyError(error: unknown): Response {
	if (error instanceof TaxonomyNotFoundError) return notFound();
	if (error instanceof InvalidFieldsError) {
		// The first message as well: a menu has no fields to put it at.
		return apiError(422, 'invalid', error.errors[0]!.message, { errors: error.errors });
	}
	if (error instanceof TaxonomyChangedError) {
		return apiError(409, 'changed', 'Someone else changed this taxonomy. Look at it again.');
	}
	if (error instanceof KeyTakenError) {
		return apiError(409, 'key-taken', `${error.message}. Delete one of the two first.`);
	}
	return (
		usesError(error, {
			thing: 'term',
			half: 'Some entries have the other term and some do not. The term is still here. Look at its entries and repeat.',
		}) ?? diskError(error)
	);
}
