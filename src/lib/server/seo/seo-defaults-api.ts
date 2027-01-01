import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { can, canSection, canSeo } from '../access/access.ts';
import type { Access, AccountSource } from '../access/access-types.ts';
import type { Project } from '../content/entry-types.ts';
import { forbidden, notFound, readBody } from '../responses.ts';
import {
	applyDefaults,
	listOwners,
	listSources,
	ownerVersion,
	saveDefaults,
	SeoChangedError,
	listImageSources,
	ownerTexts,
	type OwnerSeo,
	type OwnerText,
} from './seo-changes.ts';
import { findSchemaProblems, listSchemas, showSchemaSources } from './schema-sources.ts';
import { showPreview } from './seo-preview.ts';
import { DEFAULT_TITLE, readSeo, socialImageSchema } from './seo-settings.ts';
import type { SeoText } from './seo-options.ts';
import { isSameOwner } from './seo-owners.ts';
import { listVariables } from './seo-variables.ts';
import type { SeoOwner } from './seo-types.ts';
import { outdatedTexts, textsOf } from '../taxonomies/taxonomies.ts';
import { assetUses } from '../../asset-types.ts';
import { followedFrom } from '../../field-types.ts';
import { textIn } from '../../taxonomy.ts';
import { toRow } from '../assets/asset-answers.ts';
import { findAssets } from '../assets/assets.ts';
import { assetIdsIn } from '../blueprints/references-in.ts';
import type { SeoDefaultsView, SeoOwnerList, SeoOwnerRow } from './seo-defaults-types.ts';

const mostText = z.string().trim().max(2000, 'Use up to 2000 characters');
export const byLocale = z.record(z.string(), mostText);
/** Templates that the site and an owner both have. */
export const ownerTextsShape = {
	title: byLocale,
	social_title: byLocale,
	social_description: byLocale,
	x_title: byLocale,
	x_description: byLocale,
} satisfies Record<OwnerText, typeof byLocale>;
const changesSchema = z.strictObject({
	fields: z.boolean().optional(),
	index: z.boolean().optional(),
	follow: z.boolean().optional(),
	texts: z.strictObject(ownerTextsShape).partial().optional(),
	description: z.array(z.string().max(200)).max(20, 'Use up to 20 sources').optional(),
	images: z.array(z.string().max(200)).max(20, 'Use up to 20 sources').optional(),
	social_image: socialImageSchema.optional(),
	x_image: socialImageSchema.optional(),
	schema: z
		.strictObject({
			type: z.string().max(100),
			map: z.record(z.string().max(100), z.string().max(200)),
		})
		.optional(),
});
const saveSchema = z.strictObject({
	changes: changesSchema,
	/** Locales by text: outdated translations that are still right. */
	confirmed: z.record(z.string(), z.array(z.string())).default({}),
	version: z.string(),
	/** Of the review. */
	seen: z.string().optional(),
});
const previewSchema = z.strictObject({
	changes: changesSchema,
	address: z.string().optional(),
	locale: z.string(),
});

/** A role gives this by site, and only for pages that the person can see there. */
function rightsTo({ config }: Project, access: Access, { kind, handle }: SeoOwner) {
	const locales = config.sites
		.map(({ locale }) => locale)
		.filter(
			(locale) =>
				canSeo(access, 'collections', locale) &&
				(kind === 'taxonomies' || can(access, 'view', handle, locale)),
		);
	return {
		locales,
		shared: canSeo(access, 'collections', ''),
		indexing: canSeo(access, 'indexing', ''),
		schemas: kind === 'collections' && canSeo(access, 'schemas', ''),
	};
}

async function rowOf(project: Project, access: Access, owner: OwnerSeo): Promise<SeoOwnerRow> {
	const { kind, handle, title, route, defaults } = owner;
	const { locales, shared, indexing, schemas } = rightsTo(project, access, owner);
	const choices = defaults.description?.length ? await listSources(project, owner) : [];
	return {
		kind,
		handle,
		title,
		route,
		hasFields: defaults.fields !== false,
		index: defaults.index !== false,
		hasTitle: Object.keys(textsOf(defaults, 'title')).length > 0,
		sources: (defaults.description ?? []).map(
			(source) => choices.find(({ value }) => value === source)?.label ?? source,
		),
		schemaType: defaults.schema?.type,
		schemaProblems: route ? await findSchemaProblems(project, owner, defaults) : [],
		mayShare: !!route && shared,
		mayEdit: !!route && (shared || indexing || schemas || locales.length > 0),
		mayRoute: canSection(access, kind, 'manage'),
	};
}

export async function listDefaults(project: Project, access: Access): Promise<SeoOwnerList> {
	const owners = await listOwners(project, access);
	return {
		rows: await Promise.all(owners.map((owner) => rowOf(project, access, owner))),
		hasFallback: (await readSeo(project.root)).data.description_fallback === true,
	};
}

/** Undefined for one that is not there and for one that the person may not see. */
const findOwner = async (project: Project, access: Access, owner: SeoOwner) =>
	(await listOwners(project, access)).find((one) => isSameOwner(one, owner));

export async function readDefaults(
	project: Project,
	access: Access,
	wanted: SeoOwner,
): Promise<SeoDefaultsView | undefined> {
	const { root, config } = project;
	const owner = await findOwner(project, access, wanted);
	const version = owner && (await ownerVersion(root, owner));
	if (!owner || !version) return undefined;
	const { defaults } = owner;
	const { data } = await readSeo(root);
	const origin = config.sites[0]!.locale;
	const pictures = (from: { social_image?: unknown; x_image?: unknown }) => ({
		social_image: assetUses(from.social_image),
		x_image: assetUses(from.x_image),
	});
	const [own, siteImages] = [pictures(defaults), pictures(data)];
	const files = await findAssets(root, assetIdsIn([own, siteImages]));
	/** The site has the same order. Its description is only for pages when the fallback is on. */
	const behindOf = (name: OwnerText, locale: string) => {
		for (const one of followedFrom(name)) {
			const known = one.replace('meta_', '') as SeoText;
			if (known === 'description' && !data.description_fallback) continue;
			const text = textIn(data[known], locale, origin);
			if (text) return text;
		}
		return name.endsWith('title') ? DEFAULT_TITLE : '';
	};
	return {
		...(await rowOf(project, access, owner)),
		version,
		sites: config.sites,
		texts: Object.fromEntries(
			ownerTexts.map((name) => [name, textsOf(defaults, name)]),
		) as SeoDefaultsView['texts'],
		outdated: outdatedTexts(defaults, origin),
		behind: Object.fromEntries(
			ownerTexts.map((name) => [
				name,
				Object.fromEntries(config.sites.map(({ locale }) => [locale, behindOf(name, locale)])),
			]),
		) as SeoDefaultsView['behind'],
		hasFallback: data.description_fallback === true,
		description: defaults.description ?? [],
		choices: await listSources(project, owner),
		images: defaults.images ?? [],
		imageChoices: await listImageSources(project, owner),
		...own,
		siteImages,
		files: [...files.values()].map(toRow),
		seesLibrary: canSection(access, 'assets', 'view'),
		follow: defaults.follow !== false,
		schemaMap: defaults.schema?.map ?? {},
		schemas: owner.kind === 'collections' ? listSchemas(project) : [],
		schemaSources: await showSchemaSources(project, access, [defaults.schema?.map], owner),
		variables: await listVariables(project, access, owner),
		may: rightsTo(project, access, owner),
	};
}

/** Refusals that the settings of the site have too are thrown. */
export async function handleDefaultsApi(
	project: Project,
	people: AccountSource,
	access: Access,
	request: Request,
	wanted: SeoOwner,
	action: string | undefined,
): Promise<Response> {
	const { method } = request;
	const owner = await findOwner(project, access, wanted);
	if (!owner) return notFound();
	const view = async () => {
		const found = await readDefaults(project, access, wanted);
		return found ? json(found) : notFound();
	};
	if (action === undefined && method === 'GET') return view();
	// Without pages there is nothing to set.
	if (action === 'preview' && method === 'POST') {
		if (!owner.route) return notFound();
		const body = await readBody(request, previewSchema);
		if (body.response) return body.response;
		const { changes, ...page } = body.data;
		const defaults = await applyDefaults(project, access, owner, changes);
		const { data } = await readSeo(project.root);
		const { origin } = new URL(request.url);
		const shown = await showPreview(project, people, access, page, data, origin, {
			owner,
			defaults,
		});
		return shown ? json(shown) : notFound();
	}
	if (action !== undefined || method !== 'PUT') return notFound();
	const body = await readBody(request, saveSchema);
	if (body.response) return body.response;
	const { changes, confirmed, version, seen } = body.data;
	const { texts, index, follow, schema, ...shared } = changes;
	const may = rightsTo(project, access, owner);
	const locales = [
		...Object.values(texts ?? {}).flatMap(Object.keys),
		...Object.values(confirmed).flat(),
	];
	const isAllowed =
		(may.shared || may.indexing || may.schemas || may.locales.length > 0) &&
		(schema === undefined || may.schemas) &&
		((index ?? follow) === undefined || may.indexing) &&
		locales.every((locale) => may.locales.includes(locale)) &&
		(Object.keys(shared).length === 0 || may.shared);
	if (!isAllowed) return forbidden();
	if (!owner.route) throw new SeoChangedError('Without a route there are no pages');
	await saveDefaults(project, people, access, wanted, changes, confirmed, version, seen);
	return view();
}
