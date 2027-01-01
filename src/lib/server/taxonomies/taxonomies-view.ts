import { json } from '@sveltejs/kit';
import { addressOn } from '../../sites.ts';
import { can } from '../access/access.ts';
import { findReferences, toTaxonomy, toTerm } from '../assets/references.ts';
import { describeUses, reviewUses } from '../assets/uses.ts';
import { allFields, readBlueprint } from '../blueprints/blueprint-read.ts';
import { termIdsIn } from '../blueprints/references-in.ts';
import type { PageSeo } from '../content/content-types.ts';
import type { Deleted } from '../content/deleted-folders.ts';
import { readBody } from '../responses.ts';
import { readSeo } from '../seo/seo-settings.ts';
import { describePages } from '../seo/seo.ts';
import { listCollections } from '../storage/collections.ts';
import { showTerm } from './public-terms.ts';
import {
	allTexts,
	idOf,
	listTaxonomies,
	listTerms,
	nameOf,
	outdatedTexts,
	termAddress,
	type Taxonomy,
	type Term,
} from './taxonomies.ts';
import {
	newTermSchema,
	type TaxonomiesContext,
	type TaxonomyContext,
} from './taxonomies-context.ts';
import type {
	DeletedThing,
	DeletedThings,
	TaxonomyList,
	TaxonomyRow,
	TermField,
	TermList,
	TermRow,
} from './taxonomies-types.ts';
import {
	editableFields,
	listDeletedTaxonomies,
	listDeletedTerms,
	requireTerm,
} from './taxonomy-changes.ts';

const isoDate = (time: number) => new Date(time).toISOString();

async function describe(
	{ project: { root }, access, locales }: TaxonomiesContext,
	taxonomy: Taxonomy,
	terms: Term[],
): Promise<TaxonomyRow> {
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

async function describeTerms(
	{ project: { root, config }, access, origin, taxonomy }: TaxonomyContext,
	terms: Term[],
): Promise<TermRow[]> {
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
export const describeTerm = async (context: TaxonomyContext, term: Term): Promise<TermRow> =>
	(await describeTerms(context, [term]))[0]!;

export const reviewTerm = ({ project: { root }, access }: TaxonomiesContext, term: Term) =>
	reviewUses(root, access, toTerm(idOf(term)), term.version);

export async function reviewTaxonomy(
	{ project: { root }, access, origin }: TaxonomiesContext,
	taxonomy: Taxonomy,
) {
	const terms = await listTerms(root, taxonomy.handle, origin);
	const stamp = [taxonomy, ...terms].map(({ version }) => version).join('\n');
	return reviewUses(root, access, toTaxonomy(taxonomy.handle), stamp);
}

const showDeleted = (
	{ people }: TaxonomiesContext,
	{ by, deletedAt, expires }: Deleted,
	name: string,
	title: string,
): DeletedThing => ({
	name,
	title,
	by: (by && people.account(by)?.name) ?? 'A deleted user',
	deleted: deletedAt,
	expires,
});

/** `GET taxonomies` */
export async function answerTaxonomies(context: TaxonomiesContext): Promise<Response> {
	const { project, mayManage, origin } = context;
	const { root } = project;
	const rows: TaxonomyRow[] = [];
	for (const taxonomy of await listTaxonomies(root)) {
		rows.push(await describe(context, taxonomy, await listTerms(root, taxonomy.handle, origin)));
	}
	rows.sort((a, b) => a.title.localeCompare(b.title, 'en'));
	return json({ rows, mayManage } satisfies TaxonomyList);
}

/** `GET taxonomies/deleted` */
export async function answerDeletedTaxonomies(context: TaxonomiesContext): Promise<Response> {
	const rows = (await listDeletedTaxonomies(context.project.root)).map((item) =>
		showDeleted(context, item, item.handle, item.title),
	);
	const { mayManage } = context;
	return json({ title: 'Taxonomies', rows, mayManage } satisfies DeletedThings);
}

/** `GET taxonomies/<handle>/deleted` */
export async function answerDeletedTerms(context: TaxonomyContext): Promise<Response> {
	const { project, mayManage, origin, taxonomy } = context;
	const rows = (await listDeletedTerms(project.root, taxonomy.handle)).map((item) =>
		showDeleted(context, item, item.key, nameOf(item, origin, origin)),
	);
	return json({ title: taxonomy.title, rows, mayManage } satisfies DeletedThings);
}

/** `GET taxonomies/<handle>` */
export async function answerTaxonomy(context: TaxonomyContext): Promise<Response> {
	const { project, mayManage, locales, origin, taxonomy } = context;
	const { root, config } = project;
	const terms = await listTerms(root, taxonomy.handle, origin);
	const fields = (await editableFields(root, taxonomy.handle)).map((field): TermField => ({
		handle: field.handle,
		label: field.label,
		instructions: field.instructions,
		required: field.required,
		long: field.type === 'textarea',
	}));
	return json({
		...(await describe(context, taxonomy, terms)),
		locales,
		prefixes: Object.fromEntries(
			config.sites.map((site) => [site.locale, addressOn(site, site.prefix)]),
		),
		fields,
		rows: await describeTerms(context, terms),
		mayManage,
	} satisfies TermList);
}

/** `GET taxonomies/<handle>/uses` */
export const answerTaxonomyUses = async (context: TaxonomyContext): Promise<Response> =>
	json(await describeUses(context.project.root, await reviewTaxonomy(context, context.taxonomy)));

/** `GET taxonomies/<handle>/terms/<key>/uses` */
export async function answerTermUses(context: TaxonomyContext, key: string): Promise<Response> {
	const { root } = context.project;
	const term = await requireTerm(root, context.taxonomy.handle, key);
	return json(await describeUses(root, await reviewTerm(context, term)));
}

/**
 * `POST taxonomies/<handle>/seo`. The form asks this before the term is saved, also about one that
 * does not exist yet.
 */
export async function answerSeo(context: TaxonomyContext): Promise<Response> {
	const { project, people, request, locales, taxonomy } = context;
	const body = await readBody(request, newTermSchema);
	if (body.response) return body.response;
	const data = body.data.texts;
	const settings = (await readSeo(project.root)).data;
	const { general, siteName } = describePages(project, people, settings);
	const answer: Record<string, PageSeo> = {};
	for (const locale of locales) {
		const draft = { taxonomy: taxonomy.handle, key: '', data };
		const term = showTerm(project, taxonomy, draft, locale);
		answer[locale] = {
			address: term.address,
			siteName: await siteName(locale),
			...(await general({ ...term, locale })),
		};
	}
	return json(answer);
}
