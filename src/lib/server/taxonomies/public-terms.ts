import { valueAt } from '../../structure.ts';
import { termIds, textIn } from '../../taxonomy.ts';
import { termIdsIn } from '../blueprints/references-in.ts';
import { listLiveEntries, type LiveValues } from '../content/live-entries.ts';
import { type Project } from '../content/entry-files.ts';
import {
	allTexts,
	findTerms,
	idOf,
	nameOf,
	readTaxonomy,
	readTermPages,
	termAddress,
	type Taxonomy,
	type Term,
} from './taxonomies.ts';
import { readPublic } from '../storage/files.ts';

/** A term as a visitor sees it. A text without a translation comes from the origin locale. */
export interface SiteTerm {
	taxonomy: string;
	title: string;
	slug: string;
	/** Undefined when the taxonomy has no route. */
	address: string | undefined;
	/** All texts of the term by field, such as `description`. */
	texts: Record<string, string>;
}

export interface SiteTermPage extends SiteTerm {
	locale: string;
	/** Live entries of this locale with the term, by title. */
	entries: { title: string; address: string }[];
}

/** Expects an existing term. Everything in it is public when its taxonomy has a route. */
export function showTerm(
	{ config }: Project,
	taxonomy: Taxonomy | undefined,
	term: Pick<Term, 'taxonomy' | 'key' | 'data'>,
	locale: string,
): SiteTerm {
	const origin = config.sites[0]!.locale;
	const texts = Object.entries(allTexts(term.data)).map(([field, byLocale]) => [
		field,
		textIn(byLocale, locale, origin),
	]);
	return {
		taxonomy: term.taxonomy,
		title: nameOf(term, locale, origin),
		slug: textIn(term.data.slug, locale, origin),
		address: taxonomy && termAddress(config, taxonomy, term, locale),
		texts: Object.fromEntries(texts),
	};
}

export async function findTermsIn(
	project: Project,
	{ data, locale }: LiveValues,
	field: string,
): Promise<SiteTerm[]> {
	const ids = termIds(valueAt(data, field));
	const terms: SiteTerm[] = [];
	for (const term of (await findTerms(project.root, new Set(ids), readPublic)).values()) {
		const taxonomy = await readTaxonomy(project.root, term.taxonomy, readPublic);
		terms.push(showTerm(project, taxonomy, term, locale));
	}
	return terms;
}

export async function findTerm(
	project: Project,
	address: string,
): Promise<SiteTermPage | undefined> {
	const page = (await readTermPages(project.root, project.config, readPublic)).get(address);
	if (!page) return undefined;
	const { taxonomy, term, locale } = page;
	const id = idOf(term);
	const entries = (await listLiveEntries(project))
		.filter(({ entry }) => entry.locale === locale && termIdsIn(entry.data).has(id))
		.map(({ entry, address }) => ({ title: entry.data.title || entry.key, address }))
		.sort((a, b) => a.title.localeCompare(b.title, locale));
	return { ...showTerm(project, taxonomy, term, locale), locale, entries };
}
