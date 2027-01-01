import { PAGES } from '../../admin-path.ts';
import type { Collection } from '../storage/collections.ts';
import type { KnownPlaces } from './addresses.ts';
import { listNearEntries, listShownEntries } from './entry-files.ts';
import type { EntryData, EntryRef, Project } from './entry-types.ts';
import { findLiveEntries, listLiveEntries, listLiveIn } from './live-entries.ts';

/** What the site shows now, for a look at an entry that changes nothing. */
export interface LiveSite {
	places: () => Promise<KnownPlaces>;
	/** Of the other live entries of the collection in the same language, as the site shows them. */
	others: () => Promise<readonly EntryData[]>;
}

/**
 * Much faster than going through all files, but a file that cannot be read is left out here. A
 * change must not rely on it.
 */
export function liveSiteAround(
	project: Project,
	{ handle }: Collection,
	{ key, locale }: Pick<EntryRef, 'key' | 'locale'>,
): LiveSite {
	return {
		places: async () => ({
			entries: await listNearEntries(project.root, handle, key),
			holdersOf: async (address) =>
				(await findLiveEntries(project, address)).filter(
					// These are among `entries`.
					(one) => one.collection !== handle || (handle !== PAGES && one.key !== key),
				),
		}),
		others: async () => {
			const entries =
				handle === PAGES
					? (await listLiveEntries(project))
							.map(({ entry }) => entry)
							.filter((one) => one.collection === PAGES && one.locale === locale)
					: await listLiveIn(project, handle, locale);
			return entries.filter((one) => one.key !== key).map(({ data }) => data);
		},
	};
}

/** The same for drafts of one collection that are looked at together: what they share is read once. */
export async function liveSiteOfDrafts(
	project: Project,
	{ handle }: Collection,
	locale: string,
): Promise<(key: string) => LiveSite> {
	const near = Map.groupBy(await listShownEntries(project.root, handle), ({ key }) => key);
	const others = (await listLiveIn(project, handle, locale)).map(({ key, data }) => ({
		key,
		data,
	}));
	return (key) => ({
		places: async () => ({
			entries: near.get(key) ?? [],
			holdersOf: async (address) =>
				(await findLiveEntries(project, address)).filter(
					(one) => one.collection !== handle || one.key !== key,
				),
		}),
		others: async () => others.filter((one) => one.key !== key).map(({ data }) => data),
	});
}
