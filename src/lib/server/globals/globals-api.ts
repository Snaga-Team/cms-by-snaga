import { z } from 'zod';
import type { ApiContext } from '../api-context.ts';
import { canSection } from '../access/access.ts';
import type { Blueprint } from '../blueprints/blueprint-schema.ts';
import type { People } from '../content/review-api.ts';
import { notFound } from '../responses.ts';
import { requireSet } from './global-changes.ts';
import { GLOBAL_SETS } from './globals.ts';
import { findSamples, samplesFor } from './samples.ts';
import { globalsError, handleDeletedSets, newSetFields } from './set-answers.ts';
import {
	applyDraft,
	createNewSet,
	discardDraft,
	previewValues,
	removeSet,
	saveValues,
} from './sets-actions.ts';
import type { SetContext, SetsApi, SetsContext } from './sets-context.ts';
import { answerChoices, answerImpact, answerReview, answerSet, answerSets } from './sets-view.ts';

const isLocalized = ({ fields }: Blueprint) => fields.some(({ localizable }) => localizable);

export const GLOBALS_API: SetsApi = {
	kind: GLOBAL_SETS,
	section: 'globals',
	title: 'Globals',
	create: z.strictObject(newSetFields).transform((set) => ({ ...set, blueprint: { fields: [] } })),
	describeRow: (_project, { set, blueprint, locales }) => ({
		standard: set.standard,
		fields: blueprint.fields.length,
		locales: isLocalized(blueprint) || blueprint.fields.length === 0 ? locales : undefined,
	}),
	describeView: async (project, access, { set, blueprint, locales }, locale) => ({
		locales: isLocalized(blueprint) ? locales : locales.slice(0, 1),
		preview: await samplesFor(project, access, set.handle, locale),
	}),
	refuse: async () => [],
	choices: { area: 'samples', find: findSamples },
};

/**
 * Answers `/admin/api/globals…` and `/admin/api/navigation…`. The session is already checked, the
 * rights are not.
 */
export async function handleSetsApi(
	own: SetsApi,
	{
		project,
		access,
		auth: people,
		userId,
		request,
		path,
		query,
	}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
		auth: Pick<People, 'account' | 'users'>;
	},
): Promise<Response> {
	if (!canSection(access, own.section, 'view')) return notFound();
	const { method } = request;
	const [, handle, area, action, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();
	const locales = project.config.sites.map(({ locale }) => locale);
	const mayManage = canSection(access, own.section, 'manage');
	const context: SetsContext = {
		own,
		project,
		access,
		people,
		userId,
		request,
		query,
		mayManage,
		locales,
		origin: locales[0]!,
	};
	try {
		if (handle === undefined) {
			if (method === 'GET') return await answerSets(context);
			if (method === 'POST') return await createNewSet(context);
			return notFound();
		}
		if (handle === 'deleted') return await handleDeletedSets(context, area, action);
		if (action !== undefined) return notFound();
		const set = await requireSet(project.root, own.kind, handle);
		return await handleSet({ ...context, set }, area);
	} catch (error) {
		return globalsError(error);
	}
}

/** `<area>/<handle>` and what is under it. */
async function handleSet(context: SetContext, area: string | undefined): Promise<Response> {
	const { own, request } = context;
	const { method } = request;
	if (method === 'GET') {
		if (area === own.choices.area) return answerChoices(context);
		if (area === undefined) return answerSet(context);
		if (area === 'impact') return answerImpact(context);
		if (area === 'review') return answerReview(context);
		return notFound();
	}
	if (area === 'preview' && method === 'POST') return previewValues(context);
	if (area === 'draft' && method === 'DELETE') return discardDraft(context);
	if (area === 'apply' && method === 'POST') return applyDraft(context);
	if (area === undefined && method === 'PUT') return saveValues(context);
	if (area === undefined && method === 'DELETE') return removeSet(context);
	return notFound();
}
