import { json } from '@sveltejs/kit';
import { can, canSection } from '../access/access.ts';
import type { EntryVersions } from '../content/content-types.ts';
import {
	listRefs,
	listShownEntries,
	loadEntries,
	loadShownEntry,
	originOf,
	titleOf,
} from '../content/entry-files.ts';
import { modified } from '../content/entry-list.ts';
import type { Versions } from '../content/entry-types.ts';
import { describeVersions, readChoices } from '../content/entry-view.ts';
import { MOST_CHOICES, relatedChoices } from '../content/related.ts';
import { listSets, type GlobalSet } from '../globals/globals.ts';
import { forbidden } from '../responses.ts';
import { listCollections } from '../storage/collections.ts';
import type { LayoutContext, LayoutsContext, VariantContext } from './layouts-context.ts';
import { reviewOf } from './template-changes.ts';
import { fieldsOfAll, listVariants, readVariantBlueprint, titleOfVariant } from './templates.ts';
import type {
	Sample,
	TemplateList,
	TemplateRow,
	TemplateSamples,
	TemplateView,
	VariantReview,
} from './templates-types.ts';

async function describe(
	{ own, project, access }: LayoutsContext,
	layout: GlobalSet,
): Promise<TemplateRow> {
	const variants = await listVariants(project.root, own.kind, layout.handle);
	const { places, entries } = await own.findUses(project, access, layout.handle);
	const rows = [...variants].map(([handle, versions]) => ({
		handle,
		title: titleOfVariant(handle, versions),
		state: versions.state,
		entries: entries.filter((one) => one.variants.includes(handle)).length,
		updated: new Date(modified(versions)).toISOString(),
	}));
	const times = [layout.modified, ...[...variants.values()].map(modified)];
	return {
		handle: layout.handle,
		title: layout.title,
		collections: places,
		entries: entries.length,
		updated: new Date(Math.max(...times)).toISOString(),
		variants: rows,
	};
}

/** `related`: other data shown next to the variant. */
export const versionsOf = async (
	{ own, project, access, people }: LayoutsContext,
	versions: Versions | undefined,
	...related: unknown[]
): Promise<EntryVersions> => ({
	...(await describeVersions(
		project,
		access,
		people,
		readVariantBlueprint(project.root, own.kind),
		originOf(project),
		versions,
		undefined,
		...related,
	)),
	liveAddress: undefined,
});

/** Only entries of its own collections, in the languages that the person may see. */
async function samplesOf({
	own,
	isSection,
	project,
	access,
	layout,
}: LayoutContext): Promise<Sample[]> {
	const origin = originOf(project);
	const samples: Sample[] = [];
	for (const { handle: collection } of await own.collections(project, layout)) {
		const found = new Map<string, Sample>();
		for (const entry of await listShownEntries(project.root, collection)) {
			const { key, locale } = entry;
			if (!can(access, 'view', collection, locale)) continue;
			const sample = found.get(key) ?? { collection, key, title: titleOf(entry), locales: [] };
			if (locale === origin) sample.title = titleOf(entry);
			sample.locales.push(locale);
			found.set(key, sample);
		}
		samples.push(...found.values());
	}
	if (!isSection) return samples;
	// The pages that have the section come first.
	const { entries } = await own.findUses(project, access, layout.handle);
	const isUse = (one: Sample) =>
		entries.some(({ collection, key }) => collection === one.collection && key === one.key);
	return [...samples.filter(isUse), ...samples.filter((one) => !isUse(one))];
}

/** Whether it is one of `samplesOf`, without reading all of them. */
export async function isSample(
	{ own, project, access, layout }: LayoutContext,
	{ collection, key }: Omit<Sample, 'title' | 'locales'>,
): Promise<boolean> {
	const collections = await own.collections(project, layout);
	if (!collections.some(({ handle }) => handle === collection)) return false;
	const refs = (await listRefs(project.root, collection)).filter(
		(ref) => ref.key === key && can(access, 'view', collection, ref.locale),
	);
	// The page of a file that cannot be read cannot be shown.
	return (await loadEntries(project.root, refs, loadShownEntry)).some(({ broken }) => !broken);
}

/** `GET <area>/<handle>/samples`: by typing. The collection is a part of what is searched. */
export async function answerSamples(context: LayoutContext): Promise<Response> {
	const { own, project, query, layout } = context;
	const titles = new Map(
		(await own.collections(project, layout)).map(({ handle, title }) => [handle, title]),
	);
	const search = (query.get('search') ?? '').trim().toLowerCase();
	const found = (await samplesOf(context)).filter(({ collection, title }) =>
		`${title}\n${titles.get(collection)}`.toLowerCase().includes(search),
	);
	return json({
		samples: found.slice(0, MOST_CHOICES),
		more: found.length > MOST_CHOICES,
	} satisfies TemplateSamples);
}

/** `GET <area>` */
export async function answerLayouts(context: LayoutsContext): Promise<Response> {
	const { own, isSection, project, access, mayManage } = context;
	const { root, config } = project;
	const sets = await listSets(root, own.kind);
	const rows = await Promise.all(sets.map((layout) => describe(context, layout)));
	const all = isSection ? [] : await listCollections(root);
	const collections = all
		.filter(({ route }) => route)
		.filter((one) => config.sites.some(({ locale }) => can(access, 'view', one.handle, locale)))
		.map(({ handle, title }) => ({ handle, title }));
	return json({ rows, mayManage, collections } satisfies TemplateList);
}

/** `GET <area>/<handle>/usage`, also of one variant. */
export const answerUsage = async (
	{ own, project, access, layout }: LayoutContext,
	variant?: string,
): Promise<Response> => json(await own.usage(project, access, layout, variant));

/** `GET <area>/<handle>/variants/<variant>` */
export async function answerVariant(context: VariantContext): Promise<Response> {
	const { own, isSection, project, access, people, userId, mayManage, layout, variant, versions } =
		context;
	const { root } = project;
	const origin = originOf(project);
	const blueprint = readVariantBlueprint(root, own.kind);
	const row = await describe(context, layout);
	// The elements of a section are shown with any entry, so they take nothing from it.
	const collections = isSection ? [] : await own.collections(project, layout);
	const fields = await fieldsOfAll(root, collections);
	return json({
		...(await versionsOf(context, versions)),
		handle: layout.handle,
		title: layout.title,
		variant,
		variants: row.variants,
		used: row.entries,
		collections: collections.map(({ handle, title }, index) => ({
			handle,
			title,
			fields: fields[index]!,
		})),
		isUnused: row.collections.length === 0,
		samples: (await samplesOf(context)).slice(0, MOST_CHOICES),
		locale: origin,
		originLocale: origin,
		fields: blueprint.fields,
		tabs: undefined,
		...(await relatedChoices(project, access, people, blueprint, origin, userId)),
		seesLibrary: canSection(access, 'assets', 'view'),
		choices: canSection(access, 'taxonomies', 'view')
			? await readChoices(root, blueprint, origin, origin)
			: undefined,
		mayCreateTerms: canSection(access, 'taxonomies', 'manage'),
		may: { edit: mayManage },
	} satisfies TemplateView);
}

/** `GET …/variants/<variant>/review` */
export async function answerReview(context: VariantContext): Promise<Response> {
	const { own, project, access, mayManage, layout, variant, versions } = context;
	if (!mayManage) return forbidden();
	const review = (await reviewOf(own.kind)(project, access, layout, variant))!;
	return json({
		...review,
		current: await versionsOf(context, versions, review.before, review.after),
	} satisfies VariantReview);
}
