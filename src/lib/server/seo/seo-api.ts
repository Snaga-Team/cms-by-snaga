import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { assetIdPattern, assetUses } from '../../asset-types.ts';
import { imagePreviews, isIndexSetting } from '../../indexing.ts';
import { isSiteSchema } from '../../schema-names.ts';
import { canSection, canSeo } from '../access/access.ts';
import type { Access, AccountSource } from '../access/access-types.ts';
import { toRow } from '../assets/asset-answers.ts';
import { findAssets } from '../assets/assets.ts';
import { assetIdsIn } from '../blueprints/references-in.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import type { Project } from '../content/entry-types.ts';
import { FileChangedError } from '../storage/files.ts';
import { NotEditorError, useLease } from '../templates/leases.ts';
import {
	deleteRedirect,
	listLivePages,
	listRedirects,
	RedirectChangedError,
	RedirectNotFoundError,
	saveRedirect,
	versionOf,
} from './redirects.ts';
import { redirectStatuses } from './redirect-schemas.ts';
import type { RedirectView } from './redirects-types.ts';
import {
	applySeo,
	listOwners,
	listSeoPages,
	ReviewError,
	saveSeo,
	SEO_AREA,
	SEO_KEY,
	SeoChangedError,
} from './seo-changes.ts';
import {
	byLocale,
	handleDefaultsApi,
	listDefaults,
	ownerTextsShape,
	readDefaults,
} from './seo-defaults-api.ts';
import { showSchemaSources, showSiteSchema } from './schema-sources.ts';
import { showPreview } from './seo-preview.ts';
import { DEFAULT_TITLE, readSeo, serializeSeo, socialImageSchema } from './seo-settings.ts';
import { seoTexts, xCards, type SeoText } from './seo-options.ts';
import { describePages } from './seo.ts';
import { listVariables } from './seo-variables.ts';
import type { SeoOwner } from './seo-types.ts';
import { isIndexingLocked, ownerId, showRobots, visibilityOf } from './site-index.ts';
import { outdatedTexts, textsOf } from '../taxonomies/taxonomies.ts';
import { leaseSchema, showLease } from '../templates/lease-answers.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type {
	PageChoice,
	PageChoices,
	RedirectList,
	RedirectRow,
	RobotsView,
	SeoRights,
	SeoSettingsView,
} from './seo-types.ts';

const fields = {
	from: z.string().max(2000, 'The address is too long'),
	to: z.string().max(2000, 'The address is too long').optional(),
	status: z.union(redirectStatuses.map((status) => z.literal(status))),
	enabled: z.boolean(),
};
const mapSchema = z.record(z.string().max(100), z.string().max(200));
const changesSchema = z.strictObject({
	organization: mapSchema.optional(),
	website: mapSchema.optional(),
	texts: z
		.strictObject({ site_name: byLocale, description: byLocale, ...ownerTextsShape })
		.partial()
		.optional(),
	description_fallback: z.boolean().optional(),
	social_image: socialImageSchema.optional(),
	x_image: socialImageSchema.optional(),
	x_card: z.enum(xCards).optional(),
	x_account: z
		.string()
		.trim()
		.regex(/^(@?\w{1,15})?$/, 'Use a name such as @studionorth')
		.transform((name) => name && `@${name.replace('@', '')}`)
		.optional(),
	favicon: z
		.array(z.object({ asset: z.string().regex(assetIdPattern) }))
		.max(1)
		.optional(),
	index: z.boolean().optional(),
	follow: z.boolean().optional(),
	image_index: z.boolean().optional(),
	snippets: z.boolean().optional(),
	image_preview: z.enum(imagePreviews).optional(),
	hreflang: z.boolean().optional(),
	default_locale: z.string().max(20).optional(),
	hreflang_exclude: z.array(z.string().max(20)).max(200).optional(),
	sitemap: z.boolean().optional(),
	sitemap_exclude: z.array(z.string().max(200)).max(1000).optional(),
	robots: z
		.string()
		.max(10_000, 'Use up to 10000 characters')
		.transform((text) => text.replace(/\r\n?/g, '\n').trim())
		.optional(),
	verification: z
		.array(
			z.strictObject({
				name: z
					.string()
					.trim()
					.regex(
						/^[\w.:-]{1,100}$/,
						'Use the name of the metatag, such as google-site-verification',
					),
				content: z
					.string()
					.trim()
					.regex(/^[^\s<>"']{1,300}$/, 'Paste only the token, without the metatag'),
			}),
		)
		.max(20)
		.optional(),
});
const settingsSchema = z.strictObject({
	changes: changesSchema,
	/** Locales by text: outdated translations that are still right. */
	confirmed: z.record(z.string(), z.array(z.string())).default({}),
	version: z.string().optional(),
	/** Of the review. */
	seen: z.string().optional(),
});
const previewSchema = z.strictObject({
	changes: changesSchema,
	address: z.string().optional(),
	locale: z.string(),
});

const createSchema = z.strictObject(fields);
const wasSchema = z.strictObject({ from: z.string(), seen: z.string() });
const changeSchema = z.strictObject({ was: wasSchema, ...z.object(fields).partial().shape });

const rowOf = ({ redirect, state, to, page }: RedirectView): RedirectRow => ({
	from: redirect.from,
	to,
	page: page?.title,
	url: redirect.to && 'url' in redirect.to ? redirect.to.url : undefined,
	status: redirect.status,
	source: redirect.source,
	state,
	seen: versionOf(redirect),
});

/** Answers `/admin/api/seo…`. The session is already checked, the rights are not. */
export async function handleSeoApi({
	project,
	auth: people,
	access,
	userId,
	request,
	path,
	query,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
	auth: AccountSource;
}): Promise<Response> {
	if (!canSeo(access, 'view')) return notFound();
	if (path === 'seo/redirects') return handleRedirectsApi(project, access, request);
	if (path === 'seo/pages' && request.method === 'GET') {
		const [kind, handle] = (query.get('owner') ?? '').split('/');
		const owner = isKind(kind) && handle ? { kind, handle } : undefined;
		const pages = (await listSeoPages(project, access, owner)).filter(({ mayView }) => mayView);
		return json(choicesOf(pages, query));
	}
	if (path === 'seo/owners' && request.method === 'GET') {
		return json(await listDefaults(project, access));
	}
	const { origin } = new URL(request.url);
	const [, area, action, ...rest] = path.split('/');
	if (area === 'settings' && rest.length === 0) {
		return refusing(
			() => handleSettingsApi(project, people, access, userId, request, action),
			() => readSettings(project, people, access, origin),
		);
	}
	if (!isKind(area) || !action || rest.length > 1) return notFound();
	const owner = { kind: area, handle: action };
	return refusing(
		() => handleDefaultsApi(project, people, access, request, owner, rest[0]),
		() => readDefaults(project, access, owner),
	);
}

const isKind = (name: string | undefined): name is SeoOwner['kind'] =>
	name === 'collections' || name === 'taxonomies';

/** `read` gives the settings as they are now to a person who has older ones. */
async function refusing(
	act: () => Promise<Response>,
	read: () => Promise<unknown>,
): Promise<Response> {
	try {
		return await act();
	} catch (error) {
		if (error instanceof ReviewError) {
			const { review, isStale, message } = error;
			return apiError(409, isStale ? 'review-changed' : 'review-needed', message, { review });
		}
		if (error instanceof SeoChangedError || error instanceof FileChangedError) {
			const current = await read();
			return apiError(409, 'changed', 'Someone else changed the settings', { current });
		}
		if (error instanceof NotEditorError) {
			return apiError(409, 'not-editor', 'Someone else edits the settings now');
		}
		if (error instanceof InvalidFieldsError) {
			return apiError(422, 'invalid', error.errors[0]!.message, { errors: error.errors });
		}
		return diskError(error);
	}
}

async function handleRedirectsApi(project: Project, access: Access, request: Request) {
	const mayManage = canSeo(access, 'redirects');
	const { method } = request;
	const { origin } = new URL(request.url);
	if (method === 'GET') {
		const rows = (await listRedirects(project, origin)).map(rowOf);
		return json({ rows, mayManage } satisfies RedirectList);
	}
	if (!mayManage) return forbidden();
	try {
		if (method === 'POST') {
			const body = await readBody(request, createSchema);
			if (body.response) return body.response;
			const { from } = await saveRedirect(project, origin, body.data);
			return json({ from }, { status: 201 });
		}
		if (method === 'PUT') {
			const body = await readBody(request, changeSchema);
			if (body.response) return body.response;
			const { was, ...input } = body.data;
			const { from } = await saveRedirect(project, origin, input, was);
			return json({ from });
		}
		if (method !== 'DELETE') return notFound();
		const body = await readBody(request, wasSchema);
		if (body.response) return body.response;
		await deleteRedirect(project, body.data);
		return json({ deleted: true });
	} catch (error) {
		if (error instanceof RedirectNotFoundError) return notFound();
		if (error instanceof RedirectChangedError) {
			return apiError(409, 'changed', 'Someone else changed this redirect. Look at it again.');
		}
		if (error instanceof InvalidFieldsError) {
			return apiError(422, 'invalid', error.errors[0]!.message, { errors: error.errors });
		}
		return diskError(error);
	}
}

async function readSettings(
	project: Project,
	people: AccountSource,
	access: Access,
	siteUrl: string,
): Promise<SeoSettingsView> {
	const { root, config } = project;
	const { data, version } = await readSeo(root);
	const locales = config.sites.map(({ locale }) => locale);
	const { siteNameBehind, descriptionBehind, xSettings } = describePages(project, people, data);
	const forAll = async (read: (locale: string) => Promise<string>) =>
		Object.fromEntries(
			await Promise.all(locales.map(async (locale) => [locale, await read(locale)] as const)),
		);
	const rightsTo = (action: 'metadata' | 'social'): SeoRights => ({
		locales: locales.filter((locale) => canSeo(access, action, locale)),
		shared: canSeo(access, action, ''),
	});
	const names = await forAll(siteNameBehind);
	const files = await findAssets(root, assetIdsIn([data.favicon, data.social_image, data.x_image]));
	return {
		version,
		sites: config.sites,
		texts: Object.fromEntries(seoTexts.map((name) => [name, textsOf(data, name)])) as Record<
			SeoText,
			Record<string, string>
		>,
		outdated: outdatedTexts(data, locales[0]!),
		behind: {
			site_name: names,
			title: Object.fromEntries(locales.map((locale) => [locale, DEFAULT_TITLE])),
			description: await forAll(descriptionBehind),
		},
		isNameInGlobals: names[locales[0]!] !== config.name,
		description_fallback: data.description_fallback === true,
		favicon: (data.favicon ?? []).map(({ asset }) => ({ asset })),
		verification: data.verification ?? [],
		social_image: assetUses(data.social_image),
		x_image: assetUses(data.x_image),
		...(({ card, account = '' }) => ({ x_card: card, x_account: account }))(xSettings()),
		files: [...files.values()].map(toRow),
		indexing: {
			...visibilityOf(data),
			isLocked: isIndexingLocked(),
			siteUrl,
			hreflang: data.hreflang !== false,
			default_locale: data.default_locale ?? locales[0]!,
			hreflang_exclude: data.hreflang_exclude ?? [],
			sitemap: data.sitemap !== false,
			sitemap_exclude: data.sitemap_exclude ?? [],
			owners: (await listOwners(project, access)).map((owner) => ({
				id: ownerId(owner),
				title: owner.title,
				hasRoute: owner.route !== undefined,
			})),
			robots: data.robots ?? '',
			file: await showRobots(project, data, siteUrl, isIndexingLocked()),
		},
		organization: data.organization ?? {},
		website: data.website ?? {},
		schemas: {
			organization: showSiteSchema('organization'),
			website: showSiteSchema('website'),
		},
		sources: await showSchemaSources(project, access, [data.organization, data.website]),
		variables: await listVariables(project, access),
		may: {
			...rightsTo('metadata'),
			social: rightsTo('social'),
			indexing: canSeo(access, 'indexing', ''),
			schemas: canSeo(access, 'schemas', ''),
		},
		seesLibrary: canSection(access, 'assets', 'view'),
		yaml: version ? serializeSeo(data) : '',
	};
}

async function handleSettingsApi(
	project: Project,
	people: AccountSource,
	access: Access,
	userId: string,
	request: Request,
	action: string | undefined,
): Promise<Response> {
	const { root } = project;
	const { method } = request;
	const { origin } = new URL(request.url);
	if (action === undefined && method === 'GET') {
		return json(await readSettings(project, people, access, origin));
	}
	if (action === 'robots' && method === 'POST') {
		const body = await readBody(request, z.strictObject({ changes: changesSchema }));
		if (body.response) return body.response;
		const { data } = await readSeo(root);
		const settings = await applySeo(project, access, data, body.data.changes);
		const file = await showRobots(project, settings, origin, isIndexingLocked());
		return json(file satisfies RobotsView);
	}
	if (action === 'preview' && method === 'POST') {
		const body = await readBody(request, previewSchema);
		if (body.response) return body.response;
		const { changes, address, locale } = body.data;
		const settings = await applySeo(project, access, (await readSeo(root)).data, changes);
		const shown = await showPreview(project, people, access, { address, locale }, settings, origin);
		return shown ? json(shown) : notFound();
	}
	if (action === 'lease' && method === 'POST') {
		if (!mayEditAny(access)) return forbidden();
		const body = await readBody(request, leaseSchema);
		if (body.response) return body.response;
		const { action, to } = body.data;
		if (action === 'take' && !access.admin) return forbidden();
		const lease = useLease(root, SEO_AREA, SEO_KEY, userId, action, to);
		return json(showLease(lease, access, people, userId));
	}
	if (action !== undefined || method !== 'PUT') return notFound();
	const body = await readBody(request, settingsSchema);
	if (body.response) return body.response;
	const { changes, confirmed, version, seen } = body.data;
	const { texts = {}, ...shared } = changes;
	// Each setting needs the right of the tab that it is on.
	const rightFor = (name: string) =>
		isIndexSetting(name)
			? 'indexing'
			: isSiteSchema(name)
				? 'schemas'
				: /^(social|x)_/.test(name)
					? 'social'
					: 'metadata';
	const isAllowed =
		mayEditAny(access) &&
		[
			...Object.entries(texts).map(([name, all]) => [name, Object.keys(all)] as const),
			...Object.entries(confirmed),
		].every(([name, locales]) =>
			locales.every((locale) => canSeo(access, rightFor(name), locale)),
		) &&
		Object.keys(shared).every((name) => canSeo(access, rightFor(name), ''));
	if (!isAllowed) return forbidden();
	await saveSeo(project, people, access, userId, changes, confirmed, version, seen);
	return json(await readSettings(project, people, access, origin));
}
const mayEditAny = (access: Access) =>
	(['metadata', 'social', 'indexing', 'schemas'] as const).some((action) => canSeo(access, action));

const MOST = 20;
/**
 * Answers `/admin/api/addresses`: pages to choose from. Everything here is public, so any person
 * who is signed in can ask.
 */
export async function handleAddressesApi({
	project,
	request,
	query,
}: Pick<ApiContext, 'project' | 'request' | 'query'>): Promise<Response> {
	if (request.method !== 'GET') return notFound();
	return json(choicesOf(await listLivePages(project), query));
}
export function choicesOf(pages: readonly PageChoice[], query: URLSearchParams): PageChoices {
	const search = (query.get('search') ?? '').trim().toLowerCase();
	const found = pages
		.map(({ entry, address, title }) => ({ ...(entry && { entry }), address, title }))
		.filter(({ address, title }) =>
			`${title}\n${decodeURI(address)}`.toLowerCase().includes(search),
		)
		.sort((a, b) => a.title.localeCompare(b.title, 'en') || (a.address < b.address ? -1 : 1));
	return { pages: found.slice(0, MOST), more: found.length > MOST };
}
