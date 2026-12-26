import { json } from '@sveltejs/kit';
import { PAGES } from '../../admin-path.ts';
import { can, canSection, type Access } from '../access/access.ts';
import { toRow } from '../assets/asset-answers.ts';
import { readBlueprint, allFields, andComponents } from '../blueprints/blueprint-read.ts';
import { type Blueprint } from '../blueprints/blueprint-schema.ts';
import type { Collection } from '../storage/collections.ts';
import { checkValues } from './publishing.ts';
import {
	listRefs,
	listShownEntries,
	listVersionsOf,
	loadEntries,
	loadShownEntry,
	readEntry,
	type Entry,
	type EntryRef,
	type Project,
} from './entry-files.ts';
import { readAddresses } from './addresses.ts';
import { readOrSkip } from '../storage/files.ts';
import type { Versions } from './entry-types.ts';
import { castState } from '../visual/copy-api.ts';
import { findMentioned } from './mentioned.ts';
import { findWarnings, toIssue } from './page-checks.ts';
import { findSeoWarnings } from '../seo/seo-checks.ts';
import { showPicture } from '../seo/seo-preview.ts';
import { isIndexingLocked, visibilityOf } from '../seo/site-index.ts';
import { readSeo } from '../seo/seo-settings.ts';
import { describePages } from '../seo/seo.ts';
import { previewHref, readPreview, type PreviewAddress } from '../visual/preview.ts';
import { notFound } from '../responses.ts';
import { viewReview, type People } from './review-api.ts';
import { namesIn, relatedChoices } from './related.ts';
import { idOf, listTaxonomies, listTerms, nameOf } from '../taxonomies/taxonomies.ts';
import { copiedFields, inherit, originOnly, withoutBases } from './translations.ts';
import { workLeft } from '../../translated-page.ts';
import { statesOf } from '../../conditions.ts';
import { layoutChoices } from '../templates/templates.ts';
import { valuesOf } from '../visual/working-copies.ts';
import type { EntryVersions, EntryView, PageChecks, PageSeo, TermName } from './content-types.ts';
import {
	isVisible,
	refOf,
	refuse,
	type CollectionContext,
	type EntryContext,
} from './content-context.ts';
import { answer, takenError } from './content-errors.ts';
import { current, isOutdated, localeStatus, outdatedIn, readPlaces } from './entry-list.ts';

function countMissing(entry: Versions, origin: Versions | undefined, blueprint: Blueprint): number {
	const source = (origin?.live ?? origin?.draft)?.data;
	if (!source) return 0;
	const data = current(entry);
	const states = statesOf(blueprint, inherit(data, source, originOnly(blueprint)));
	const copied = new Set(copiedFields(data, source));
	return workLeft(blueprint.fields, {
		values: withoutBases(data),
		origin: source,
		outdated: () => false,
		copied: (path) => copied.has(path),
		hidden: (handle) => states.get(handle)?.hidden === true,
	}).length;
}

/** A page needs the pages above it for its address, another entry only its own locales. */
async function addressOf(project: Project, collection: Collection, entry: Entry, slug: unknown) {
	const { root } = project;
	const { handle } = collection;
	const entries =
		handle === PAGES
			? await listShownEntries(root, handle)
			: await loadEntries(
					root,
					(await listRefs(root, handle)).filter(({ key }) => key === entry.key),
					loadShownEntry,
				);
	const addresses = await readAddresses(project, collection, undefined, entries, readOrSkip);
	return addresses.live(entry, typeof slug === 'string' ? slug : undefined);
}

async function versions(
	project: Project,
	access: Access,
	people: Pick<People, 'account'>,
	collection: Collection,
	ref: EntryRef,
	entry: Entry | undefined,
	/** Other data shown next to the entry. */
	...related: unknown[]
) {
	const { locale } = ref;
	const originLocale = project.config.sites[0]!.locale;
	const originEntry =
		locale !== originLocale && can(access, 'view', collection.handle, originLocale)
			? await readEntry(project, { ...ref, locale: originLocale })
			: undefined;
	const blueprint = await readBlueprint(project.root, collection);
	const { live } = entry ?? {};
	return {
		...(await describeVersions(
			project,
			access,
			people,
			blueprint,
			locale,
			entry,
			originEntry,
			...related,
		)),
		liveAddress: live && (await addressOf(project, collection, entry!, live.data.slug)),
	} satisfies EntryVersions;
}

/** `originEntry`: for a translation, if the person may see the origin. */
export async function describeVersions(
	project: Project,
	access: Access,
	people: Pick<People, 'account'>,
	blueprint: Blueprint,
	locale: string,
	entry: Versions | undefined,
	originEntry: Versions | undefined,
	...related: unknown[]
): Promise<Omit<EntryVersions, 'liveAddress'>> {
	const { live, draft, state } = entry ?? {};
	const originLocale = project.config.sites[0]!.locale;
	const originData = (originEntry?.live ?? originEntry?.draft)?.data;
	const origin = originData && withoutBases(originData);
	const outdated = outdatedIn(entry, originEntry, originOnly(blueprint));
	const shown = [live, draft].map((version) => version && withoutBases(version.data));
	const all = [...shown, origin, outdated, ...related];
	const { files, terms } = await findMentioned(project.root, all);
	return {
		state,
		live: shown[0],
		draft: shown[1],
		seen: { live: live?.version, draft: draft?.version },
		files: [...files.values()].map(toRow),
		terms: [...terms].map(([id, term]) => ({ id, name: nameOf(term, locale, originLocale) })),
		...(await namesIn(project, access, people, all, locale)),
		origin,
		outdated,
		copied: copiedFields(entry && current(entry), originData),
	};
}

/** Undefined in the answer: the taxonomy of the field does not exist. */
export async function readChoices(
	root: string,
	{ fields }: Blueprint,
	locale: string,
	origin: string,
) {
	const choices: Record<string, TermName[]> = {};
	const taxonomies = await listTaxonomies(root, readOrSkip);
	const wanted = new Set(
		allFields(andComponents(fields)).flatMap((field) => {
			if (field.type === 'taxonomy') return [field.taxonomy];
			// Of any collection that a list can show.
			if (field.type === 'collection_terms') return taxonomies.map(({ handle }) => handle);
			// Only a term with a page can be linked.
			return field.type === 'link' && (field.targets?.includes('term') ?? true)
				? taxonomies.filter(({ route }) => route).map(({ handle }) => handle)
				: [];
		}),
	);
	for (const { handle } of taxonomies) {
		if (!wanted.has(handle)) continue;
		choices[handle] = (await listTerms(root, handle, origin, readOrSkip)).map((term) => ({
			id: idOf(term),
			name: nameOf(term, locale, origin),
		}));
	}
	return choices;
}

async function placeOf(root: string, access: Access, key: string) {
	const visible = (await listRefs(root, PAGES)).filter(({ locale }) =>
		can(access, 'view', PAGES, locale),
	);
	return (await readPlaces(root, new Set(visible.map((entry) => entry.key)))).get(key);
}

async function readView(
	project: Project,
	access: Access,
	collection: Collection,
	key: string,
	locale: string,
	userId: string,
	people: People,
): Promise<Response> {
	const { root, config } = project;
	const versionsOfKey = await listVersionsOf(root, { collection: collection.handle, key });
	const all = versionsOfKey.filter((entry) => can(access, 'view', collection.handle, entry.locale));
	// A missing translation can be opened, but only by someone who can see the entry elsewhere.
	if (all.length === 0) return notFound();
	const origin = config.sites[0]!.locale;
	const originEntry = all.find((e) => e.locale === origin);
	const blueprint: Blueprint = await readBlueprint(root, collection);
	const review = await viewReview(
		root,
		people,
		{ collection: collection.handle, key, locale },
		userId,
	);
	return json({
		...(await versions(
			project,
			access,
			people,
			collection,
			{ collection: collection.handle, key, locale },
			all.find((entry) => entry.locale === locale),
			review?.data,
		)),
		locale,
		collection: {
			title: collection.title,
			blueprint: blueprint.title,
			route: collection.route,
		},
		fields: blueprint.fields,
		tabs: blueprint.tabs,
		...(await relatedChoices(project, access, people, blueprint, locale, userId)),
		place: collection.handle === PAGES ? await placeOf(root, access, key) : undefined,
		originLocale: origin,
		seesLibrary: canSection(access, 'assets', 'view'),
		choices: canSection(access, 'taxonomies', 'view')
			? await readChoices(root, blueprint, locale, origin)
			: undefined,
		mayCreateTerms: canSection(access, 'taxonomies', 'manage'),
		locales: config.sites
			.filter((site) => can(access, 'view', collection.handle, site.locale))
			.map((site) => {
				const entry = all.find((entry) => entry.locale === site.locale);
				const isLate =
					site.locale !== origin && isOutdated(entry, originEntry, originOnly(blueprint));
				return {
					...localeStatus(site.locale, entry, isLate),
					...(entry &&
						site.locale !== origin && { missing: countMissing(entry, originEntry, blueprint) }),
				};
			}),
		may: {
			edit: can(access, 'edit', collection.handle, locale),
			design: can(access, 'design', collection.handle, locale),
			publish: can(access, 'publish', collection.handle, locale),
			remove: versionsOfKey.every((entry) =>
				can(access, 'delete', collection.handle, entry.locale),
			),
		},
		review,
		layouts: collection.route ? await layoutChoices(project.root, collection) : undefined,
	} satisfies EntryView);
}

/** `GET …/entries/<key>`: the entry as its form shows it. */
export async function answerView(context: EntryContext): Promise<Response> {
	const { project, access, query, userId, people, collection, locales, key } = context;
	const locale = query.get('locale') ?? locales[0]!;
	return (
		refuse(context, 'view', locale) ??
		(await readView(project, access, collection, key, locale, userId, people))
	);
}

/** `GET …/entries/<key>/checks` */
export async function answerChecks(context: EntryContext): Promise<Response> {
	const { project, query, people, collection, key } = context;
	const target = { ...refOf(context), locale: query.get('locale') ?? '' };
	const refused =
		refuse(context, 'edit', target.locale) ??
		((await isVisible(context, key)) ? undefined : notFound());
	if (refused) return refused;
	return await answer(async () => {
		const { copy, release } = await people.copies.acquire(project, target);
		const values = valuesOf(copy);
		release();
		const { taken, ...found } = await checkValues(project, target, values);
		const errors = taken ? [...found.errors, takenError(taken)] : found.errors;
		return json({
			issues: [
				...errors.map(toIssue),
				...(await findWarnings(project, target, found)),
				...(collection.route && collection.seo?.fields !== false
					? await findSeoWarnings(project, people, target, found.data)
					: []),
			],
		} satisfies PageChecks);
	});
}

/** The page of the working copy, if the person may see it. */
function previewOf(context: EntryContext) {
	const { project, access, query, people, collection, key } = context;
	const id = `${collection.handle}/${key}.${query.get('locale')}`;
	return readPreview(project, people.copies, access, id);
}

/** `GET …/entries/<key>/preview` */
export async function answerPreview(context: EntryContext): Promise<Response> {
	const preview = await previewOf(context);
	if (!preview) return notFound();
	return json({ href: previewHref(preview) } satisfies PreviewAddress);
}

/** `GET …/entries/<key>/seo` */
export async function answerSeo(context: EntryContext): Promise<Response> {
	const { project, people, collection, key } = context;
	const preview = await previewOf(context);
	if (!preview) return notFound();
	const { entry, address } = preview;
	const { data } = await readSeo(project.root);
	const { general, siteName, image, xSettings } = describePages(project, people, data);
	return json({
		address,
		siteName: await siteName(entry.locale),
		...(await general(entry)),
		cards: {
			social: await showPicture(image(entry, 'social', false)),
			x: await showPicture(image(entry, 'x', false)),
			card: xSettings().card,
		},
		indexing: {
			self: `${collection.handle}/${key}`,
			isLocked: isIndexingLocked(),
			site: visibilityOf(data),
			collection: visibilityOf(data, collection.seo),
		},
	} satisfies PageSeo);
}

export const versionsOf = (
	{ project, access, people, collection }: CollectionContext,
	ref: EntryRef,
	entry: Entry | undefined,
) => versions(project, access, people, collection, ref, entry);

export const copyContext = ({ project, people, collection }: CollectionContext, ref: EntryRef) => ({
	versionsOf: (access: Access, entry: Entry | undefined, ...related: unknown[]) =>
		versions(project, access, people, collection, ref, entry, ...related),
});

/** Whoever has the entry open sees the new files at once. */
export async function showChanged(context: CollectionContext, ref: EntryRef): Promise<void> {
	const { project, people } = context;
	if (!people.copies.opened(ref)) return;
	const { copy, refresh, release } = await people.copies.acquire(project, ref);
	if (await refresh()) castState(copyContext(context, ref), copy);
	release();
}
