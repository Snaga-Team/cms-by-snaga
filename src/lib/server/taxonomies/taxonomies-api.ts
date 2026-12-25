import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { addressOn } from '../../sites.ts';
import { can, canSection } from '../access/access.ts';
import { allFields, readBlueprint } from '../blueprints/blueprint-read.ts';
import { termIdsIn } from '../blueprints/references-in.ts';
import { listCollections, routeSchema } from '../storage/collections.ts';
import { KeyTakenError } from '../content/deleted.ts';
import type { Deleted } from '../content/deleted-folders.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { goneSchema, movedSchema, withRedirects, type PageRef } from '../seo/redirects.ts';
import { findReferences, toTaxonomy, toTerm } from '../assets/references.ts';
import type { PageSeo } from '../content/content-types.ts';
import { showTerm } from './public-terms.ts';
import { readSeo } from '../seo/seo-settings.ts';
import { describePages } from '../seo/seo.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import {
	allTexts,
	idOf,
	listTaxonomies,
	listTerms,
	nameOf,
	outdatedTexts,
	readTaxonomy,
	termAddress,
	type Taxonomy,
	type Term,
} from './taxonomies.ts';
import {
	createTaxonomy,
	createTerm,
	deleteTaxonomy,
	deleteTerm,
	editableFields,
	eraseTaxonomy,
	eraseTerm,
	listDeletedTaxonomies,
	listDeletedTerms,
	requireTerm,
	restoreTaxonomy,
	restoreTerm,
	saveTerm,
	TaxonomyChangedError,
	TaxonomyNotFoundError,
	TermChangedError,
	updateTaxonomy,
} from './taxonomy-changes.ts';
import { describeUses, requireUses, reviewUses, usesError } from '../assets/uses.ts';
import type {
	DeletedThing,
	DeletedThings,
	TaxonomyList,
	TaxonomyRow,
	TermField,
	TermList,
	TermRow,
} from './taxonomies-types.ts';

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
const createSchema = z.strictObject({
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
const texts = z.record(
	z.string(),
	z.record(z.string(), z.string().trim().max(2000, 'Use up to 2000 characters')),
);
const createTermSchema = z.strictObject({ texts });
const saveTermSchema = z.strictObject({
	changes: texts,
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

const isoDate = (time: number) => new Date(time).toISOString();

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
	const { root, config } = project;
	const { method } = request;
	const mayManage = canSection(access, 'taxonomies', 'manage');
	const locales = config.sites.map(({ locale }) => locale);
	const origin = locales[0]!;
	const [, handle, area, key, action, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();

	async function describe(taxonomy: Taxonomy, terms: Term[]): Promise<TaxonomyRow> {
		const collections: string[] = [];
		for (const collection of await listCollections(root)) {
			if (!locales.some((locale) => can(access, 'view', collection.handle, locale))) continue;
			const { fields } = await readBlueprint(root, collection);
			const isUsed = allFields(fields).some(
				(field) => field.type === 'taxonomy' && field.taxonomy === taxonomy.handle,
			);
			if (isUsed) collections.push(collection.title);
		}
		return {
			handle: taxonomy.handle,
			title: taxonomy.title,
			route: taxonomy.route,
			terms: terms.length,
			collections,
			updated: isoDate(Math.max(taxonomy.modified, ...terms.map(({ modified }) => modified))),
			seen: taxonomy.version,
		};
	}

	async function describeTerms(taxonomy: Taxonomy, terms: Term[]): Promise<TermRow[]> {
		const entries = new Map<string, Set<string>>();
		const elsewhere = new Set<string>();
		// One pass for all terms.
		for await (const use of findReferences(root, toTaxonomy(taxonomy.handle))) {
			for (const id of termIdsIn(use.value)) {
				if (!can(access, 'view', use.collection, use.locale)) elsewhere.add(id);
				else {
					entries.set(id, (entries.get(id) ?? new Set()).add(`${use.collection}/${use.key}`));
				}
			}
		}
		return terms.map((term) => ({
			id: idOf(term),
			key: term.key,
			name: nameOf(term, origin, origin),
			address: termAddress(config, taxonomy, term, origin),
			texts: allTexts(term.data),
			outdated: outdatedTexts(term.data, origin),
			entries: entries.get(idOf(term))?.size ?? 0,
			usedElsewhere: elsewhere.has(idOf(term)),
			updated: isoDate(term.modified),
			seen: term.version,
		}));
	}
	const describeTerm = async (taxonomy: Taxonomy, term: Term) =>
		(await describeTerms(taxonomy, [term]))[0]!;

	const reviewTerm = (term: Term) => reviewUses(root, access, toTerm(idOf(term)), term.version);
	const reviewTaxonomy = async (taxonomy: Taxonomy) => {
		const terms = await listTerms(root, taxonomy.handle, origin);
		const stamp = [taxonomy, ...terms].map(({ version }) => version).join('\n');
		return reviewUses(root, access, toTaxonomy(taxonomy.handle), stamp);
	};
	const showDeleted = ({ by, deletedAt, expires }: Deleted, name: string, title: string) =>
		({
			name,
			title,
			by: (by && people.account(by)?.name) ?? 'A deleted user',
			deleted: deletedAt,
			expires,
		}) satisfies DeletedThing;

	try {
		if (handle === undefined) {
			if (method === 'GET') {
				const rows: TaxonomyRow[] = [];
				for (const taxonomy of await listTaxonomies(root)) {
					rows.push(await describe(taxonomy, await listTerms(root, taxonomy.handle, origin)));
				}
				rows.sort((a, b) => a.title.localeCompare(b.title, 'en'));
				return json({ rows, mayManage } satisfies TaxonomyList);
			}
			if (method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, createSchema);
			if (body.response) return body.response;
			await createTaxonomy(project, body.data);
			return json({ handle: body.data.handle }, { status: 201 });
		}

		if (handle === 'deleted') {
			// `taxonomies/deleted/<handle>/restore`: here `area` is the handle and `key` the action.
			if (action !== undefined) return notFound();
			if (area === undefined) {
				if (method !== 'GET') return notFound();
				const rows = (await listDeletedTaxonomies(root)).map((item) =>
					showDeleted(item, item.handle, item.title),
				);
				return json({ title: 'Taxonomies', rows, mayManage } satisfies DeletedThings);
			}
			const isRestore = key === 'restore' && method === 'POST';
			if (!isRestore && !(key === undefined && method === 'DELETE')) return notFound();
			if (!mayManage) return forbidden();
			if (isRestore) await withRedirects(project, {}, () => restoreTaxonomy(project, area));
			else await eraseTaxonomy(root, area);
			return json({ handle: area });
		}

		const taxonomy = await readTaxonomy(root, handle);
		if (!taxonomy) return notFound();

		if (area === undefined) {
			if (method === 'GET') {
				const terms = await listTerms(root, handle, origin);
				const fields = (await editableFields(root, handle)).map((field): TermField => ({
					handle: field.handle,
					label: field.label,
					instructions: field.instructions,
					required: field.required,
					long: field.type === 'textarea',
				}));
				return json({
					...(await describe(taxonomy, terms)),
					locales,
					prefixes: Object.fromEntries(
						config.sites.map((site) => [site.locale, addressOn(site, site.prefix)]),
					),
					fields,
					rows: await describeTerms(taxonomy, terms),
					mayManage,
				} satisfies TermList);
			}
			if (method !== 'PUT' && method !== 'DELETE') return notFound();
			if (!mayManage) return forbidden();
			if (method === 'PUT') {
				const body = await readBody(request, updateSchema);
				if (body.response) return body.response;
				const { redirect, ...definition } = body.data;
				await withRedirects(project, { moved: redirect }, () =>
					updateTaxonomy(project, handle, definition),
				);
				return json({ handle });
			}
			const body = await readBody(request, deleteSchema);
			if (body.response) return body.response;
			if (body.data.handle !== handle) {
				throw new InvalidFieldsError([{ handle: 'handle', message: `Type ${handle} to confirm` }]);
			}
			const { redirectTo: gone, seen } = body.data;
			const leaves = (page: PageRef) => 'term' in page && page.term.startsWith(`${handle}/`);
			await withRedirects(project, { gone, leaves }, () =>
				deleteTaxonomy(root, handle, userId, async (current) =>
					requireUses(await reviewTaxonomy(current), seen, 'taxonomy'),
				),
			);
			return json({ deleted: true });
		}
		if (area === 'uses' && key === undefined && method === 'GET') {
			return json(await describeUses(root, await reviewTaxonomy(taxonomy)));
		}

		if (area === 'seo') {
			// The form asks this before the term is saved, also about one that does not exist yet.
			if (key !== undefined || method !== 'POST' || !taxonomy.route) return notFound();
			const body = await readBody(request, createTermSchema);
			if (body.response) return body.response;
			const data = body.data.texts;
			const { general, siteName } = describePages(project, people, (await readSeo(root)).data);
			const answer: Record<string, PageSeo> = {};
			for (const locale of locales) {
				const term = showTerm(project, taxonomy, { taxonomy: handle, key: '', data }, locale);
				answer[locale] = {
					address: term.address,
					siteName: await siteName(locale),
					...(await general({ ...term, locale })),
				};
			}
			return json(answer);
		}

		if (area === 'deleted') {
			if (key === undefined) {
				if (method !== 'GET') return notFound();
				const rows = (await listDeletedTerms(root, handle)).map((item) =>
					showDeleted(item, item.key, nameOf(item, origin, origin)),
				);
				return json({ title: taxonomy.title, rows, mayManage } satisfies DeletedThings);
			}
			const isRestore = action === 'restore' && method === 'POST';
			if (!isRestore && !(action === undefined && method === 'DELETE')) return notFound();
			if (!mayManage) return forbidden();
			if (isRestore) await withRedirects(project, {}, () => restoreTerm(project, handle, key));
			else await eraseTerm(root, handle, key);
			return json({ key });
		}

		if (area !== 'terms') return notFound();
		if (key === undefined) {
			if (method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, createTermSchema);
			if (body.response) return body.response;
			const term = await createTerm(project, handle, body.data.texts);
			return json(await describeTerm(taxonomy, term), { status: 201 });
		}
		if (action === 'uses' && method === 'GET') {
			const term = await requireTerm(root, handle, key);
			return json(await describeUses(root, await reviewTerm(term)));
		}
		if (action !== undefined || (method !== 'PUT' && method !== 'DELETE')) return notFound();
		if (!mayManage) return forbidden();
		if (method === 'PUT') {
			const body = await readBody(request, saveTermSchema);
			if (body.response) return body.response;
			const { changes, seen, confirmed, redirect } = body.data;
			try {
				const term = await withRedirects(project, { moved: redirect }, () =>
					saveTerm(project, handle, key, changes, seen, confirmed),
				);
				return json(await describeTerm(taxonomy, term));
			} catch (error) {
				if (!(error instanceof TermChangedError)) throw error;
				return apiError(409, 'changed', 'Someone else changed this term', {
					current: await describeTerm(taxonomy, error.current),
				});
			}
		}
		const body = await readBody(request, deleteTermSchema);
		if (body.response) return body.response;
		const { seen, replacement, redirectTo: gone } = body.data;
		const id = idOf({ taxonomy: handle, key });
		const leaves = (page: PageRef) => 'term' in page && page.term === id;
		await withRedirects(project, { gone, leaves }, () =>
			deleteTerm(project, handle, key, userId, replacement, async (term) =>
				requireUses(await reviewTerm(term), seen, 'term'),
			),
		);
		return json({ deleted: true });
	} catch (error) {
		return taxonomyError(error);
	}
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
