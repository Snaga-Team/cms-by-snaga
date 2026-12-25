import { join } from 'node:path';
import { z } from 'zod';
import type { SnagaConfig } from '../../index.ts';
import { termId, termIdPattern, textIn, type Texts } from '../../taxonomy.ts';
import { routeAddress, routeSchema, seoDefaultsSchema } from '../storage/collections.ts';
import { listFiles, readYaml, readYamlCached } from '../storage/files.ts';
import { BASES, withoutBases } from '../content/translations.ts';
import type { TextsByField } from './taxonomies-types.ts';

export const taxonomySchema = z.strictObject({
	title: z.string().min(1),
	/** URL pattern such as `/journal/category/{slug}`. Without it terms have no pages. */
	route: routeSchema.optional(),
	seo: seoDefaultsSchema.optional(),
});
export interface Taxonomy extends z.infer<typeof taxonomySchema> {
	handle: string;
	version: string;
	modified: number;
}

/** Texts by field and locale. The blueprint can have other fields, their values are kept. */
export const termSchema = z.looseObject({
	title: z.record(z.string(), z.string()).optional(),
	slug: z.record(z.string(), z.string()).optional(),
});
export type TermData = z.infer<typeof termSchema>;
export interface Term {
	taxonomy: string;
	/** File stem. Permanent: it does not follow later slug changes. */
	key: string;
	data: TermData;
	version: string;
	modified: number;
}

/** `deleted` is a part of an API address. */
export const isTaxonomyHandle = (name: string) => /^[a-z0-9_-]+$/.test(name) && name !== 'deleted';
export const isTermKey = (name: string) => /^[a-z0-9-]+$/.test(name);

/** A taxonomy is one folder, so deleting it with its terms is one step. */
export const taxonomyFolder = (root: string, handle: string) => join(root, 'taxonomies', handle);
export const taxonomyPath = (root: string, handle: string) =>
	join(taxonomyFolder(root, handle), 'taxonomy.yaml');
export const termPath = (root: string, taxonomy: string, key: string) =>
	join(taxonomyFolder(root, taxonomy), 'terms', `${key}.yaml`);

/** Undefined for an unknown or a malformed name. */
export async function readTaxonomy(
	root: string,
	handle: string,
	read: typeof readYaml = readYaml,
): Promise<Taxonomy | undefined> {
	if (!isTaxonomyHandle(handle)) return undefined;
	const file = await read(taxonomyPath(root, handle), taxonomySchema);
	return file && { ...file.data, handle, version: file.version, modified: file.modified };
}

export async function listTaxonomies(
	root: string,
	read: typeof readYaml = readYamlCached,
): Promise<Taxonomy[]> {
	const names = await listFiles(join(root, 'taxonomies'));
	const found = await Promise.all(names.map((name) => readTaxonomy(root, name, read)));
	return found.filter((taxonomy) => taxonomy !== undefined);
}

export async function readTerm(
	root: string,
	taxonomy: string,
	key: string,
	read: typeof readYaml = readYaml,
): Promise<Term | undefined> {
	if (!isTaxonomyHandle(taxonomy) || !isTermKey(key)) return undefined;
	const file = await read(termPath(root, taxonomy, key), termSchema);
	return file && { taxonomy, key, ...file };
}

/** `folder` can be the one of a deleted taxonomy. */
export async function readTermsIn(
	folder: string,
	taxonomy: string,
	read: typeof readYaml = readYamlCached,
): Promise<Term[]> {
	const directory = join(folder, 'terms');
	const terms = await Promise.all(
		(await listFiles(directory)).map(async (name): Promise<Term | undefined> => {
			const key = /^([a-z0-9-]+)\.yaml$/.exec(name)?.[1];
			const file = key && (await read(join(directory, name), termSchema));
			return file ? { taxonomy, key, ...file } : undefined;
		}),
	);
	return terms.filter((term) => term !== undefined);
}

/** By title in the origin locale. */
export async function listTerms(
	root: string,
	taxonomy: string,
	origin: string,
	read?: typeof readYaml,
): Promise<Term[]> {
	const terms = await readTermsIn(taxonomyFolder(root, taxonomy), taxonomy, read);
	const name = (term: Term) => nameOf(term, origin, origin);
	return terms.sort((a, b) => name(a).localeCompare(name(b), 'en'));
}

/** Terms by id. One that is gone is not among them. */
export async function findTerms(
	root: string,
	ids: ReadonlySet<string>,
	read: typeof readYaml = readYamlCached,
): Promise<Map<string, Term>> {
	const found = new Map<string, Term>();
	for (const id of ids) {
		if (!termIdPattern.test(id)) continue;
		const [taxonomy, key] = id.split('/') as [string, string];
		const term = await readTerm(root, taxonomy, key, read);
		if (term) found.set(id, term);
	}
	return found;
}

export const idOf = ({ taxonomy, key }: Pick<Term, 'taxonomy' | 'key'>) => termId(taxonomy, key);

/** What people call the term. */
export const nameOf = ({ key, data }: Pick<Term, 'key' | 'data'>, locale: string, origin: string) =>
	textIn(data.title, locale, origin) || key;

/** Texts of any field. Empty when the field holds something else. */
export function textsOf(data: TermData, field: string): Texts {
	const value = Object.hasOwn(data, field) ? data[field] : undefined;
	const texts = z.record(z.string(), z.string()).safeParse(value);
	return texts.success ? texts.data : {};
}

/** All texts of the term by field. */
export const allTexts = (data: TermData): Record<string, Texts> =>
	Object.fromEntries(Object.keys(withoutBases(data)).map((field) => [field, textsOf(data, field)]));

/**
 * Outdated translations with the text of the origin that they were made from. A term is one file
 * without a draft, so this is written down only when the text of the origin changes.
 */
export function outdatedTexts(data: TermData, origin: string): TextsByField {
	const notes = z.record(z.string(), z.unknown()).safeParse(data[BASES]);
	if (!notes.success) return {};
	const found: TextsByField = {};
	for (const field of Object.keys(notes.data)) {
		const texts = textsOf(data, field);
		for (const [locale, base] of Object.entries(textsOf(notes.data, field))) {
			if (locale === origin || !texts[locale] || base === (texts[origin] ?? '')) continue;
			(found[field] ??= {})[locale] = base;
		}
	}
	return found;
}

/** Public path of the term. Every locale has one: a missing slug is taken from the origin. */
export function termAddress(
	{ sites }: Pick<SnagaConfig, 'sites'>,
	{ route }: Pick<Taxonomy, 'route'>,
	{ data }: Pick<Term, 'data'>,
	locale: string,
): string | undefined {
	return routeAddress(sites, route, locale, textIn(data.slug, locale, sites[0]!.locale));
}

interface TermPage {
	taxonomy: Taxonomy;
	term: Term;
	locale: string;
}

/** Terms by public path. */
export async function readTermPages(
	root: string,
	config: Pick<SnagaConfig, 'sites'>,
	/** `readPublic` for visitors. */
	read?: typeof readYaml,
): Promise<Map<string, TermPage>> {
	const pages = new Map<string, TermPage>();
	for (const taxonomy of await listTaxonomies(root, read)) {
		if (!taxonomy.route) continue;
		const terms = await listTerms(root, taxonomy.handle, config.sites[0]!.locale, read);
		for (const term of terms) {
			for (const { locale } of config.sites) {
				const address = termAddress(config, taxonomy, term, locale);
				if (address && !pages.has(address)) pages.set(address, { taxonomy, term, locale });
			}
		}
	}
	return pages;
}
