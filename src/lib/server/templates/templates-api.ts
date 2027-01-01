import { json } from '@sveltejs/kit';
import { SEARCH_LIST, searchFields } from '../../bindings.ts';
import { can, canSection } from '../access/access.ts';
import type { ApiContext } from '../api-context.ts';
import { readBlueprint, readGlobalBlueprint } from '../blueprints/blueprint-read.ts';
import { originOf } from '../content/entry-files.ts';
import { listable } from '../content/related.ts';
import type { People } from '../content/review-api.ts';
import { requireSet, SetConflictError } from '../globals/global-changes.ts';
import { findGlobal, GLOBAL_SETS, listSets } from '../globals/globals.ts';
import { globalsError, handleDeletedSets } from '../globals/set-answers.ts';
import { apiError, forbidden, notFound } from '../responses.ts';
import { listCollections } from '../storage/collections.ts';
import {
	answerConflict,
	changeLease,
	copySection,
	createLayout,
	createNewVariant,
	discardDraft,
	previewVariant,
	publishDraft,
	removeLayout,
	removeVariant,
	saveValues,
} from './layouts-actions.ts';
import type { LayoutContext, LayoutsApi, LayoutsContext } from './layouts-context.ts';
import {
	answerLayouts,
	answerReview,
	answerSamples,
	answerUsage,
	answerVariant,
} from './layouts-view.ts';
import { NotEditorError, requireEditor } from './leases.ts';
import { findSectionUsage, findSectionUses } from './section-impact.ts';
import { replacementsFor } from './template-changes.ts';
import { findTemplateUsage } from './template-impact.ts';
import {
	collectionsOf,
	findUses,
	isVariantHandle,
	listVariants,
	SECTIONS_KIND,
	TEMPLATES_KIND,
} from './templates.ts';
import type { SourcesView } from './templates-types.ts';

/**
 * Answers `/admin/api/sources`: global sets for bindings, with their live values, and the fields of
 * collections in lists.
 */
export async function handleSourcesApi({
	project,
	access,
	request,
	query,
}: Pick<ApiContext, 'project' | 'access' | 'request' | 'query'>): Promise<Response> {
	if (request.method !== 'GET') return notFound();
	const locale = query.get('locale') ?? originOf(project);
	const globals: SourcesView['globals'] = [];
	if (canSection(access, 'globals', 'view')) {
		for (const { handle, title } of await listSets(project.root, GLOBAL_SETS)) {
			const fields = (await readGlobalBlueprint(project.root, handle))?.fields ?? [];
			const values = (await findGlobal(project, handle, locale))?.data ?? {};
			globals.push({ handle, title, fields, values });
		}
	}
	const collections = await Promise.all(
		(await listable(project, access)).map(async (one) => ({
			handle: one.handle,
			title: one.title,
			fields: (await readBlueprint(project.root, one)).fields,
			hasPages: one.route !== undefined,
		})),
	);
	collections.push({
		handle: SEARCH_LIST,
		title: 'Search results',
		fields: [...searchFields],
		hasPages: true,
	});
	return json({ globals, collections } satisfies SourcesView);
}

export const TEMPLATES_API: LayoutsApi = {
	kind: TEMPLATES_KIND,
	title: 'Templates',
	async findUses(project, access, handle) {
		const { collections, entries } = await findUses(project, handle);
		return {
			places: collections.map(({ title }) => title),
			entries: entries
				.filter(({ collection, locale }) => can(access, 'view', collection, locale))
				.map((use) => ({ ...use, variants: [(use.draft ?? use.live)!] })),
		};
	},
	collections: collectionsOf,
	usage: async (project, access, template, variant) => {
		const others = variant === undefined ? await replacementsFor(project, template.handle) : [];
		return (await findTemplateUsage(project, access, template, variant, others)).usage;
	},
};

export const SECTIONS_API: LayoutsApi = {
	kind: SECTIONS_KIND,
	title: 'Shared sections',
	async findUses(project, access, handle) {
		const { pages, templates } = await findSectionUses(project, handle);
		const visible = pages.filter(({ collection, locale }) =>
			can(access, 'view', collection, locale),
		);
		const own = visible.filter(({ inTemplate }) => !inTemplate);
		return {
			places: [...new Set([...templates, ...own].map(({ title }) => title))],
			entries: visible.map((page) => ({ ...page, variants: page.wanted })),
		};
	},
	/** Any page can have a section, so all of them can show it. */
	collections: async ({ root }) => (await listCollections(root)).filter(({ route }) => route),
	usage: async (project, access, section, variant) =>
		(await findSectionUsage(project, access, section, variant)).usage,
};

/**
 * Answers `/admin/api/templates…` and `/admin/api/sections…`. The session is already checked, the
 * rights are not.
 */
export async function handleLayoutsApi(
	own: LayoutsApi,
	{
		project,
		access,
		auth: people,
		userId,
		request,
		path,
		query,
	}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
		auth: Pick<People, 'account' | 'users' | 'copies'>;
	},
): Promise<Response> {
	if (!canSection(access, 'templates', 'view')) return notFound();
	const { kind } = own;
	const { method } = request;
	const [, handle, area, name, action, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();
	const context: LayoutsContext = {
		own,
		isSection: kind.area === 'sections',
		project,
		access,
		people,
		userId,
		request,
		query,
		mayManage: canSection(access, 'templates', 'manage'),
	};
	try {
		if (handle === undefined) {
			if (method === 'GET') return await answerLayouts(context);
			if (method === 'POST') return await createLayout(context);
			return notFound();
		}
		if (handle === 'deleted') {
			// `templates/deleted/<handle>/restore`: here `area` is the handle.
			return action === undefined ? await handleDeletedSets(context, area, name) : notFound();
		}
		const layout = await requireSet(project.root, kind, handle);
		return await handleLayout({ ...context, layout }, area, name, action);
	} catch (error) {
		if (error instanceof SetConflictError) return answerConflict(context, error);
		if (error instanceof NotEditorError) {
			return apiError(409, 'not-editor', `Someone else edits this ${kind.thing} now`);
		}
		return globalsError(error);
	}
}

/** `<area>/<handle>` and what is under it. */
async function handleLayout(
	context: LayoutContext,
	area: string | undefined,
	name: string | undefined,
	action: string | undefined,
): Promise<Response> {
	const { method } = context.request;
	if (area === 'variants') {
		if (name !== undefined) return handleVariant(context, name, action);
		return method === 'POST' ? createNewVariant(context) : notFound();
	}
	if (name !== undefined) return notFound();
	if (area === undefined && method === 'DELETE') return removeLayout(context);
	if (area === 'usage' && method === 'GET') return answerUsage(context);
	if (area === 'copy' && context.isSection && method === 'POST') return copySection(context);
	if (area === 'lease' && method === 'POST') return changeLease(context);
	if (area === 'samples' && method === 'GET') return answerSamples(context);
	return notFound();
}

/** `<area>/<handle>/variants/<variant>` and what is under it. */
async function handleVariant(
	layoutContext: LayoutContext,
	variant: string,
	action: string | undefined,
): Promise<Response> {
	const { own, project, userId, request, mayManage, layout } = layoutContext;
	const { method } = request;
	if (!isVariantHandle(variant)) return notFound();
	const variants = await listVariants(project.root, own.kind, layout.handle);
	const versions = variants.get(variant);
	const isSaving = action === undefined && method === 'PUT';
	// Saving gives a conflict that keeps what was typed.
	if (!versions && !isSaving) return notFound();
	const context = { ...layoutContext, variant, versions, variants };

	if (action === undefined && method === 'GET') return answerVariant(context);
	if (action === 'review' && method === 'GET') return answerReview(context);
	if (action === 'usage' && method === 'GET') return answerUsage(context, variant);
	if (action === 'preview' && method === 'POST') return previewVariant(context);

	// All that is left are changes.
	if (!mayManage) return forbidden();
	requireEditor(project.root, own.kind, layout.handle, userId);
	if (isSaving) return saveValues(context);
	if (action === 'draft' && method === 'DELETE') return discardDraft(context);
	if (action === 'publish' && method === 'POST') return publishDraft(context);
	if (action === undefined && method === 'DELETE') return removeVariant(context);
	return notFound();
}
