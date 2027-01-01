import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { isEmpty } from '../blueprints/field-checks.ts';
import { listCollections } from '../storage/collections.ts';
import { checkComplete } from '../content/publishing.ts';
import { listShownEntries, originOf } from '../content/entry-files.ts';
import type { EntryData, Project, Versions } from '../content/entry-types.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { dataOf, listVersions, liveOf, shownIn, type GlobalSet, type SetKind } from './globals.ts';
import { nameOf, readTermPages } from '../taxonomies/taxonomies.ts';
import { originOnly } from '../content/translations.ts';
import type { AffectedPage, ApplyImpact, Impact } from './global-impact-types.ts';

/**
 * Which pages read the set is known only to the code of the site, and it can read a set on any of
 * them. So every live page of an affected locale counts.
 */
async function findPages(project: Project, access: Access, locales: string[]) {
	const { root, config } = project;
	const pages: (AffectedPage & { visible: boolean })[] = [];
	for (const { entry, address } of await listLiveEntries(project)) {
		const { collection, key, locale, data } = entry;
		if (!locales.includes(locale)) continue;
		const visible = can(access, 'view', collection, locale);
		pages.push({ title: data.title || key, address, locale, visible });
	}
	const visible = canSection(access, 'taxonomies', 'view');
	for (const [address, { term, locale }] of await readTermPages(root, config)) {
		if (!locales.includes(locale)) continue;
		pages.push({ title: nameOf(term, locale, originOf(project)), address, locale, visible });
	}
	return pages.sort(
		(a, b) =>
			locales.indexOf(a.locale) - locales.indexOf(b.locale) || (a.address < b.address ? -1 : 1),
	);
}

async function countDrafts({ root }: Project, access: Access, locales: string[]) {
	let drafts = 0;
	for (const { handle, route } of await listCollections(root)) {
		if (!route) continue;
		drafts += (await listShownEntries(root, handle)).filter(
			({ live, locale }) =>
				!live && locales.includes(locale) && can(access, 'view', handle, locale),
		).length;
	}
	return drafts;
}

async function describe(
	project: Project,
	access: Access,
	set: GlobalSet,
	versions: ReadonlyMap<string, Versions>,
	locales: string[],
	/** Whatever else the person looks at before the change. */
	...rest: unknown[]
): Promise<Impact> {
	const found = await findPages(project, access, locales);
	const files = [...versions]
		.map(([locale, { live, draft }]) => [locale, live?.version, draft?.version])
		.sort(([a], [b]) => (a! < b! ? -1 : 1));
	return {
		locales,
		pages: found.filter(({ visible }) => visible).map(({ visible: _, ...page }) => page),
		hidden: found.some(({ visible }) => !visible),
		drafts: await countDrafts(project, access, locales),
		seen: createHash('sha256')
			.update(JSON.stringify([set.version, files, locales, found, rest]))
			.digest('hex'),
	};
}

const valueOf = (data: EntryData | undefined, handle: string) =>
	data && Object.hasOwn(data, handle) ? data[handle] : undefined;
const same = (a: unknown, b: unknown) => (isEmpty(a) && isEmpty(b)) || isDeepStrictEqual(a, b);

/** What happens when the draft of `locale` goes live. */
export async function reviewApply(
	project: Project,
	access: Access,
	kind: SetKind,
	set: GlobalSet,
	locale: string,
): Promise<ApplyImpact> {
	const { root, config } = project;
	const versions = await listVersions(root, kind, set.handle);
	const blueprint = await kind.readBlueprint(root, set.handle, dataOf(versions));
	const live = liveOf(versions);
	const own = versions.get(locale);
	const data = (own?.draft ?? own?.live)?.data ?? {};
	const next = new Map(live).set(locale, data);
	const changedIn = (at: string) => {
		const before = shownIn(project, blueprint, live, at)?.data;
		const after = shownIn(project, blueprint, next, at)?.data;
		return [...new Set([before, after].flatMap((shown) => Object.keys(shown ?? {})))].filter(
			(handle) => !same(valueOf(before, handle), valueOf(after, handle)),
		);
	};

	const before = shownIn(project, blueprint, live, locale)?.data;
	const after = shownIn(project, blueprint, next, locale)?.data;
	const labels = new Map(blueprint.fields.map(({ handle, label }) => [handle, label]));
	const changed = changedIn(locale).map((handle) => ({
		handle,
		label: labels.get(handle) ?? handle,
		before: valueOf(before, handle),
		after: valueOf(after, handle),
	}));
	const changes = await kind.describe(project, access, locale, before ?? {}, after ?? {}, changed);
	const all = config.sites.map((site) => site.locale);
	const locked = originOnly(blueprint);
	const keeping = all.filter(
		(other) =>
			other !== locale &&
			locale === originOf(project) &&
			changes.some(
				({ handle }) => !locked.has(handle) && !isEmpty(valueOf(live.get(other), handle)),
			),
	);
	const otherDrafts = all.filter(
		(other) =>
			other !== locale && versions.get(other)?.draft && versions.get(other)?.state !== 'published',
	);
	const origin = locale === originOf(project) ? undefined : versions.get(originOf(project));
	const source = (origin?.live ?? origin?.draft)?.data;
	const { errors } = await checkComplete(
		project,
		// Only of what goes live: a menu can still have items that are taken out now.
		await kind.readBlueprint(root, set.handle, source ? [source, data] : [data]),
		locale,
		data,
		origin,
	);
	errors.push(...(await kind.check(root, set.handle, data)));
	const locales = all.filter((at) => changedIn(at).length > 0);
	const impact = await describe(project, access, set, versions, locales, changed, keeping);
	return { ...impact, changes, keeping, otherDrafts, errors };
}

/** What loses the set when it is deleted: the site shows a text of its own there. */
export async function reviewDeletion(
	project: Project,
	access: Access,
	kind: SetKind,
	set: GlobalSet,
): Promise<Impact> {
	const versions = await listVersions(project.root, kind, set.handle);
	const blueprint = await kind.readBlueprint(project.root, set.handle, dataOf(versions));
	const live = liveOf(versions);
	const locales = project.config.sites
		.map(({ locale }) => locale)
		.filter((locale) => shownIn(project, blueprint, live, locale));
	return describe(project, access, set, versions, locales);
}
