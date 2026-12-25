import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { PAGES } from '../../admin-path.ts';
import { can, canSection } from '../access/access.ts';
import { listCollections } from '../storage/collections.ts';
import { originOf } from './entry-files.ts';
import { copyActions, handleCopyApi } from '../visual/copy-api.ts';
import { handleDeletedApi } from './deleted-api.ts';
import type { Mailer } from '../access/mail.ts';
import { notFound } from '../responses.ts';
import { handleSharesApi } from '../visual/share-api.ts';
import type { People } from './review-api.ts';
import { layoutChoices } from '../templates/templates.ts';
import type { LayoutChoices } from '../templates/templates-types.ts';
import { handleCollections, handleSettings } from './collection-settings-api.ts';
import {
	isVisible,
	refOf,
	refuse,
	type CollectionContext,
	type EntryContext,
} from './content-context.ts';
import { answer } from './content-errors.ts';
import {
	answerReview,
	checkBeforePublishing,
	createNewEntry,
	moveEntry,
	publish,
	removeEntry,
	saveEntry,
	unpublish,
	refuseLinks,
	rulesOf,
} from './entry-actions.ts';
import { answerEntryList, answerPageTree } from './entry-list.ts';
import { answerChecks, answerPreview, answerSeo, answerView, copyContext } from './entry-view.ts';

/** Answers `/admin/api/<path>`. The session is already checked, the rights are not. */
export async function handleContentApi({
	project,
	access,
	request,
	path,
	query,
	userId,
	auth: people,
	mailer,
	recheck = async () => access,
}: Pick<ApiContext, 'project' | 'access' | 'request' | 'path' | 'query' | 'userId'> & {
	auth: People;
	mailer?: Mailer;
	recheck?: ApiContext['recheck'];
}): Promise<Response> {
	const [section, handle, entries, key, action, ...rest] = path.split('/');
	if (section !== 'collections' || rest.length > 0) return notFound();
	const { method } = request;
	const allLocales = project.config.sites.map(({ locale }) => locale);

	if (handle === undefined && (method === 'GET' || method === 'POST')) {
		return handleCollections({ project, access, request }, allLocales);
	}
	if (handle !== undefined && entries === 'settings' && key === undefined) {
		return handleSettings(project, access, request, handle);
	}

	const collection = (await listCollections(project.root)).find((c) => c.handle === handle);
	if (!collection) return notFound();
	const locales = allLocales.filter((l) => can(access, 'view', collection.handle, l));
	if (locales.length === 0) return notFound();
	if (entries === 'deleted') {
		return handleDeletedApi(project, access, people, request, collection, key, action);
	}
	const context: CollectionContext = {
		project,
		access,
		request,
		query,
		userId,
		people,
		mailer,
		recheck,
		collection,
		allLocales,
		locales,
		createIn: allLocales.find((l) => can(access, 'create', collection.handle, l)),
		publishIn: allLocales.filter((l) => can(access, 'publish', collection.handle, l)),
		may: {
			mayManage: canSection(access, handle === PAGES ? 'pages' : 'collections', 'manage'),
			seesBlueprint: canSection(access, 'blueprints', 'view'),
		},
	};
	if (entries === 'tree' && collection.handle === PAGES && key === undefined && method === 'GET') {
		return answerPageTree(context);
	}
	if (entries === 'layouts' && key === undefined && method === 'GET') {
		const choices = await layoutChoices(project.root, collection);
		// They are the same in all locales, so a page made in another one has none of its own.
		if (query.get('locale') !== originOf(project)) choices.templates = [];
		return json(choices satisfies LayoutChoices);
	}
	if (entries !== 'entries') return notFound();
	if (key === undefined) {
		if (method === 'GET') return answerEntryList(context);
		if (method === 'POST') return createNewEntry(context);
		return notFound();
	}
	return handleEntry({ ...context, key }, action);
}

/** `…/entries/<key>` and what is under it. */
async function handleEntry(context: EntryContext, action: string | undefined): Promise<Response> {
	const { project, access, request, query, userId, people, collection, recheck, key } = context;
	const { method } = request;
	const ref = refOf(context);
	if (action !== undefined && copyActions.includes(action)) {
		const locale = query.get('locale') ?? '';
		const refused =
			refuse(context, method === 'GET' || action === 'presence' ? 'view' : 'edit', locale) ??
			((await isVisible(context, key)) ? undefined : notFound());
		if (refused) return refused;
		const target = { ...ref, locale };
		return await answer(() =>
			handleCopyApi(
				{
					...copyContext(context, target),
					project,
					copies: people.copies,
					request,
					ref: target,
					query,
					user: { id: userId, name: people.account(userId)?.name ?? '' },
					recheck,
					access,
					refuseLinks: (sent, known) => refuseLinks(context, ref, locale, sent, [known]),
					rules: () => rulesOf(context, target),
				},
				action,
			),
		);
	}
	if (action === 'shares') {
		return handleSharesApi(project, access, people, request, ref, userId, (locale) =>
			refuse(context, 'edit', locale),
		);
	}
	if (action === undefined) {
		if (method === 'GET') return answerView(context);
		if (method === 'PUT') return saveEntry(context);
		if (method === 'DELETE') return removeEntry(context);
		return notFound();
	}
	if (action === 'checks' && method === 'GET') return answerChecks(context);
	if (action === 'preview' && method === 'GET') return answerPreview(context);
	if (action === 'seo' && method === 'GET') return answerSeo(context);
	if (action === 'move' && method === 'POST' && collection.handle === PAGES) {
		return moveEntry(context);
	}
	if (action === 'unpublish' && method === 'POST') return unpublish(context);
	if (action === 'review' && method === 'GET') return checkBeforePublishing(context);
	if ((action === 'publish' || action === 'publish-reviewed') && method === 'POST') {
		return publish(context, action === 'publish-reviewed');
	}
	return answerReview(context, action);
}
