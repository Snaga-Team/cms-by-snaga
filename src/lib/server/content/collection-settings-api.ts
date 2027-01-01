import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { PAGES } from '../../admin-path.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import {
	CollectionChangedError,
	LookReviewError,
	RouteReviewError,
	collectionSettingsSchema,
	createCollection,
	newCollectionSchema,
	readSettings,
	saveSettings,
} from './collection-changes.ts';
import { InvalidFieldsError } from './entry-errors.ts';
import { listShownEntries } from './entry-files.ts';
import type { Project } from './entry-types.ts';
import { movedSchema, withRedirects } from '../seo/redirects.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import type {
	CollectionList,
	CollectionRow,
	CreatedCollection,
	LookReview,
	RouteReview,
} from './content-types.ts';
import { answer } from './content-errors.ts';
import { isoDate, modified } from './entry-list.ts';

/** Blueprints that a new collection can copy. */
async function listSources(root: string, access: Access, locales: string[]) {
	if (!canSection(access, 'collections', 'manage')) return [];
	const collections = (await listCollections(root)).filter(
		({ handle }) =>
			canSection(access, 'blueprints', 'view') ||
			locales.some((locale) => can(access, 'view', handle, locale)),
	);
	return collections.map(({ handle, title }) => ({ handle, title }));
}

export async function handleSettings(
	project: Project,
	access: Access,
	request: Request,
	handle: string,
): Promise<Response> {
	const section = handle === PAGES ? 'pages' : 'collections';
	if (!canSection(access, section, 'view')) return notFound();
	const find = async () =>
		(await listCollections(project.root)).find((collection) => collection.handle === handle);
	const collection = await find();
	const isVisible = project.config.sites.some(({ locale }) => can(access, 'view', handle, locale));
	if (!collection || !isVisible) return notFound();
	if (!canSection(access, section, 'manage')) return forbidden();
	const view = async (current: Collection) =>
		json(await readSettings(project, current, await readBlueprint(project.root, current)));
	if (request.method === 'GET') return view(collection);
	if (request.method !== 'PUT') return notFound();
	const body = await readBody(request, collectionSettingsSchema.extend({ redirect: movedSchema }));
	if (body.response) return body.response;
	return answer(async () => {
		try {
			const { redirect, ...settings } = body.data;
			await withRedirects(project, { moved: redirect }, () =>
				saveSettings(project, handle, settings),
			);
		} catch (error) {
			if (error instanceof RouteReviewError) {
				const { moved, reviewed } = error;
				return apiError(409, 'review', 'The new route moves pages that are on the site', {
					moved: moved.filter(({ locale }) => can(access, 'view', handle, locale)),
					total: moved.length,
					reviewed,
				} satisfies RouteReview);
			}
			if (error instanceof LookReviewError) {
				const { pages, reviewed } = error;
				return apiError(409, 'review-look', 'The new template changes pages that are on the site', {
					pages: pages.filter(({ locale }) => can(access, 'view', handle, locale)),
					total: pages.length,
					reviewed,
				} satisfies LookReview);
			}
			if (!(error instanceof CollectionChangedError)) throw error;
			return apiError(409, 'conflict', 'The settings changed after you opened them');
		}
		return view((await find())!);
	});
}

async function describeCollection(
	{ root }: Project,
	collection: Collection,
	locales: string[],
): Promise<CollectionRow> {
	const entries = (await listShownEntries(root, collection.handle)).filter(({ locale }) =>
		locales.includes(locale),
	);
	return {
		handle: collection.handle,
		title: collection.title,
		blueprint: (await readBlueprint(root, collection)).title,
		route: collection.route,
		entries: new Set(entries.map(({ key }) => key)).size,
		updated: entries.length > 0 ? isoDate(Math.max(...entries.map(modified))) : undefined,
	};
}

/** `GET …/collections`, and `POST` for a new one. The router sends only these two. */
export async function handleCollections(
	{ project, access, request }: Pick<ApiContext, 'project' | 'access' | 'request'>,
	locales: string[],
): Promise<Response> {
	const visible = (collection: string) =>
		locales.filter((locale) => can(access, 'view', collection, locale));
	if (request.method === 'GET') {
		const rows: CollectionRow[] = [];
		for (const collection of await listCollections(project.root)) {
			const seen = visible(collection.handle);
			// Pages have a section of their own.
			if (seen.length === 0 || collection.handle === PAGES) continue;
			rows.push(await describeCollection(project, collection, seen));
		}
		return json({
			rows,
			mayManage: canSection(access, 'collections', 'manage'),
			sources: await listSources(project.root, access, locales),
		} satisfies CollectionList);
	}
	if (!canSection(access, 'collections', 'view')) return notFound();
	if (!canSection(access, 'collections', 'manage')) return forbidden();
	const body = await readBody(request, newCollectionSchema);
	if (body.response) return body.response;
	return await answer(async () => {
		const { handle, source } = body.data;
		const sources = await listSources(project.root, access, locales);
		if (source !== undefined && !sources.some((known) => known.handle === source)) {
			throw new InvalidFieldsError([{ handle: 'source', message: 'Choose a blueprint' }]);
		}
		await createCollection(project, body.data);
		return json(
			{
				handle,
				// A role names its collections, so its people do not see a new one yet.
				mayOpen: visible(handle).length > 0,
				mayEditBlueprint: canSection(access, 'blueprints', 'view'),
			} satisfies CreatedCollection,
			{ status: 201 },
		);
	});
}
