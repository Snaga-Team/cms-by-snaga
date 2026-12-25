import { indexHandles, canonicalIn, canonicalProblem } from '../../indexing.ts';
import { entryId } from '../../relations.ts';
import type { Auth } from '../access/auth.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { type EntryData, type EntryRef, type Project } from '../content/entry-files.ts';
import type { PageIssue } from '../content/page-checks-types.ts';
import { readSeo } from './seo-settings.ts';
import { describePages } from './seo.ts';
import { readSiteIndex } from './site-index.ts';

const [CANONICAL, INDEX] = indexHandles;

/** A canonical URL that no page can have. It is not even saved. */
export function canonicalMistakes(value: unknown): FieldError[] {
	const chosen = canonicalIn(value);
	const message = chosen && 'url' in chosen ? canonicalProblem(chosen.url) : undefined;
	return message ? [{ handle: CANONICAL, message }] : [];
}

/** What keeps the entry from going live. `own`: a translation does not answer for its origin. */
export async function canonicalErrors(
	project: Project,
	{ collection, key, locale }: EntryRef,
	own: EntryData,
): Promise<FieldError[]> {
	const chosen = canonicalIn(own[CANONICAL]);
	if (!chosen) return [];
	if ('url' in chosen) return canonicalMistakes(own[CANONICAL]);
	const { entry: id } = chosen;
	if (id === entryId(collection, key)) return [];
	const target = (await listLiveEntries(project)).find(
		({ entry }) => entry.locale === locale && entryId(entry.collection, entry.key) === id,
	);
	const refuse = (message: string) => [{ handle: CANONICAL, message }];
	if (!target) {
		return refuse(
			`The canonical page has no published ${locale.toUpperCase()} version. Publish it or choose another one`,
		);
	}
	const next = canonicalIn(target.entry.data[CANONICAL]);
	if (next && !('entry' in next && next.entry === id)) {
		return refuse('The canonical page has another canonical URL itself. Choose the final one');
	}
	return [];
}

/** What search engines would make of the page. Nothing here stops publishing. */
export async function findSeoWarnings(
	project: Project,
	people: Pick<Auth, 'account'>,
	{ collection, key, locale }: EntryRef,
	data: EntryData,
): Promise<PageIssue[]> {
	const { data: settings } = await readSeo(project.root);
	const page = { collection, key, locale, data, inherited: [] };
	const described = describePages(project, people, settings);
	const warn = (path: string, message: string): PageIssue[] => [
		{ check: 'seo', kind: 'warning', path, message },
	];
	const { visibility } = await described.indexing(page);
	if (!visibility.index) return warn(INDEX, 'Search engines are asked not to show this page');
	const chosen = canonicalIn(data[CANONICAL]);
	if (chosen && 'entry' in chosen && chosen.entry !== entryId(collection, key)) {
		const { pages } = await readSiteIndex(project, settings);
		const target = [...pages.values()].find(
			(one) => one.id === `collections/${chosen.entry}` && one.locale === locale,
		);
		if (target && !target.visibility.index) {
			return warn(CANONICAL, 'Search engines are asked not to show the canonical page');
		}
	}
	const { description } = await described.metadata(page);
	return description
		? []
		: warn('meta_description', 'The page has no description for search engines');
}
