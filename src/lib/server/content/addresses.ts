import { PAGES } from '../../admin-path.ts';
import { addressOn } from '../../sites.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections, routeAddress, toPath, type Collection } from '../storage/collections.ts';
import { readOrSkip, readYamlCached } from '../storage/files.ts';
import { readTermPages } from '../taxonomies/taxonomies.ts';
import { originOnly } from './translations.ts';
import { ancestorsOf, type Tree } from './tree.ts';
import { HOME, listEntries, readTree, sameRef, titleOf } from './entry-files.ts';
import type { Entry, EntryData, EntryRef, Project } from './entry-types.ts';
import { AddressTakenError } from './entry-errors.ts';

/** A translation without a slug of its own has the one of the origin. */
type AddressOf = (ref: Pick<EntryRef, 'key' | 'locale'>, slug?: string) => string | undefined;

/** Undefined address: the entry has no public page, or a page above it has none in this locale. */
interface Addresses {
	/** Where the site shows a live version. */
	live: AddressOf;
	/** Where the entry would be if every draft above it went live. Only for the admin. */
	planned: AddressOf;
}

/** `tree` and `entries` can describe a change that is not made yet. */
export async function readAddresses(
	{ root, config }: Project,
	collection: Collection,
	tree?: Tree,
	entries?: Entry[],
	read: typeof readYamlCached = readYamlCached,
): Promise<Addresses> {
	const { handle, route } = collection;
	const origin = config.sites[0]!.locale;
	const isLocked = originOnly(await readBlueprint(root, collection)).has('slug');
	const known = new Map(
		(entries ?? (await listEntries(root, handle))).map((entry) => [
			`${entry.key}.${entry.locale}`,
			{ live: entry.live, planned: entry.draft ?? entry.live },
		]),
	);
	const slugIn = (version: 'live' | 'planned', key: string, locale: string, own?: string) =>
		(locale === origin || !isLocked ? own : undefined) ||
		known.get(`${key}.${origin}`)?.[version]?.data.slug;
	if (handle !== PAGES) {
		const through =
			(version: 'live' | 'planned'): AddressOf =>
			({ key, locale }, slug) =>
				routeAddress(
					config.sites,
					route,
					locale,
					locale === origin ? slug : slugIn(version, key, locale, slug),
				);
		return { live: through('live'), planned: through('planned') };
	}

	const pages = tree ?? (await readTree(root, read)).tree;
	const through =
		(version: 'live' | 'planned'): AddressOf =>
		({ key, locale }, slug) => {
			const site = config.sites.find((one) => one.locale === locale);
			const above = ancestorsOf(pages, key).map((k) => {
				// A page that is not there in this locale has no address in it, whatever the origin says.
				const page = known.get(`${k}.${locale}`)?.[version];
				return page && slugIn(version, k, locale, page.data.slug);
			});
			const parts = [
				...above.reverse(),
				locale === origin ? slug : slugIn(version, key, locale, slug),
			];
			if (!site || parts.some((part) => !part)) return undefined;
			const path = [site.prefix, ...parts.filter((part) => part !== HOME)].join('/');
			return addressOn(site, toPath(path));
		};
	return { live: through('live'), planned: through('planned') };
}

/** A change that can move live entries to other addresses. */
interface AddressChange {
	/** The new tree of pages. */
	tree?: Tree;
	/** Gets this live version, or none. */
	entry?: { ref: EntryRef; live: EntryData | undefined };
	/** The entry leaves with all its translations. */
	deleted?: Pick<EntryRef, 'collection' | 'key'>;
}

/** Without `from` the entry gets its first address. */
export interface MovedEntry extends EntryRef {
	from: string | undefined;
	to: string;
}

interface AddressEffect {
	/** Live entries that get another address, or their first one. */
	moved: MovedEntry[];
	taken: AddressTakenError | undefined;
	/** A live page that would have no address, because a page above it is not live. */
	cutOff: { page: Entry; above: Entry | undefined } | undefined;
}

/** Instead of all files of the site, for a change of one entry that is only looked at. */
export interface KnownPlaces {
	/** All that the change can move: `listNearEntries`. */
	entries: Entry[];
	/** Live entries at an address, without `entries`. */
	holdersOf: (address: string) => Promise<readonly EntryRef[]>;
}

/**
 * Looks at the whole site: a page can take nested ones along, and they can meet any entry. Stops at
 * a file that cannot be read, but not with `known`.
 */
export async function checkAddresses(
	project: Project,
	{ tree, entry: changed, deleted }: AddressChange,
	known?: KnownPlaces,
): Promise<AddressEffect> {
	const { root } = project;
	const read = known ? readOrSkip : readYamlCached;
	const moved: MovedEntry[] = [];
	const holders = new Map<string, EntryRef[]>();
	let cutOff: AddressEffect['cutOff'];
	for (const collection of await listCollections(root)) {
		if (!collection.route) continue;
		const { handle } = collection;
		if (known && handle !== changed?.ref.collection) continue;
		const before = known?.entries ?? (await listEntries(root, handle));
		const after = before.filter(
			(entry) => deleted?.collection !== handle || entry.key !== deleted.key,
		);
		if (changed?.ref.collection === handle) {
			const { ref, live } = changed;
			const at = after.findIndex((entry) => sameRef(entry, ref));
			const { live: _, ...rest } = after[at] ?? { ...ref, state: 'published' as const };
			const file = live && { data: live, version: '', modified: 0 };
			after.splice(at < 0 ? after.length : at, 1, file ? { ...rest, live: file } : rest);
		}
		const old = await readAddresses(project, collection, undefined, before, read);
		const next = await readAddresses(project, collection, tree, after, read);
		const earlier = new Map(before.map((entry) => [`${entry.key}.${entry.locale}`, entry]));
		for (const entry of after) {
			if (!entry.live) continue;
			const { key, locale } = entry;
			const ref = { collection: handle, key, locale };
			const address = next.live(ref, entry.live.data.slug);
			const was = earlier.get(`${key}.${locale}`)?.live;
			const isChanged = changed !== undefined && sameRef(changed.ref, ref);
			const previous = was && old.live(ref, was.data.slug);
			if (address === undefined) {
				// A page that had no address before is not the business of this change.
				if (handle !== PAGES || !(isChanged || previous)) continue;
				const line = ancestorsOf(tree ?? (await readTree(root, read)).tree, key)
					.reverse()
					.map((k) => after.find((page) => page.key === k && page.locale === locale));
				const above = line.find((page) => !page?.live);
				// The page above has an address, but its file cannot be read.
				if (line.every((page) => page?.live) && line.some((page) => page?.broken)) continue;
				cutOff ??= { page: entry, above };
				continue;
			}
			holders.set(address, [...(holders.get(address) ?? []), ref]);
			if (isChanged || address !== previous) moved.push({ ...ref, from: previous, to: address });
		}
	}
	const terms = await readTermPages(root, project.config);
	let taken: AddressTakenError | undefined;
	for (const [address, own] of holders) {
		const refs = known ? [...own, ...(await known.holdersOf(address))] : own;
		// The one that does not move was there first.
		const mover = refs.find((ref) => moved.some((m) => sameRef(m, ref)));
		if (taken || !mover) continue;
		const page = terms.get(address);
		const other =
			refs.find((ref) => ref !== mover) ??
			(page && { collection: page.taxonomy.handle, key: page.term.key, locale: page.locale });
		if (other) taken = new AddressTakenError(address, other);
	}
	return { moved, taken, cutOff };
}

export const cutOffMessage = (
	{ page, above }: NonNullable<AddressEffect['cutOff']>,
	locale = page.locale,
) =>
	above
		? `Publish “${titleOf(above)}” (${locale.toUpperCase()}) first: “${titleOf(page)}” is under it`
		: `A page above “${titleOf(page)}” has no ${locale.toUpperCase()} version yet`;

/** Whether a reason is one of `cutOffMessage`: the page waits for the one above it. */
export const isCutOffMessage = (message: string): boolean =>
	/^(Publish “.*” \([A-Z-]+\) first: |A page above “)/.test(message);
