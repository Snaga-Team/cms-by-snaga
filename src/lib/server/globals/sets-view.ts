import { json } from '@sveltejs/kit';
import { can, canSection } from '../access/access.ts';
import type { EntryVersions } from '../content/content-types.ts';
import { isOutdated, localeStatus, modified } from '../content/entry-list.ts';
import type { Versions } from '../content/entry-types.ts';
import { describeVersions, readChoices } from '../content/entry-view.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { relatedChoices } from '../content/related.ts';
import { originOnly } from '../content/translations.ts';
import { forbidden, notFound } from '../responses.ts';
import { readTermPages } from '../taxonomies/taxonomies.ts';
import { reviewApply, reviewDeletion } from './global-impact.ts';
import { dataOf, listSets, listVersions, type GlobalSet } from './globals.ts';
import type { GlobalReview, GlobalView, SetList, SetRow } from './globals-types.ts';
import { NO_SAMPLES } from './samples.ts';
import type { KnownSet, SetContext, SetsContext } from './sets-context.ts';

export async function know(
	{ own: { kind }, project: { root }, locales, origin }: SetsContext,
	set: GlobalSet,
): Promise<KnownSet> {
	const versions = await listVersions(root, kind, set.handle);
	const blueprint = await kind.readBlueprint(root, set.handle, dataOf(versions));
	const locked = originOnly(blueprint);
	const describe = (locale: string) => {
		const own = versions.get(locale);
		const isLate = locale !== origin && isOutdated(own, versions.get(origin), locked);
		return localeStatus(locale, own, isLate);
	};
	return { set, versions, blueprint, locales: locales.map(describe) };
}

/** `current` is what is on disk now, when it is already known. */
export async function versionsOf(
	{ own: { kind }, project, access, people, origin, set: { handle } }: SetContext,
	locale: string,
	current?: Versions,
	...related: unknown[]
): Promise<EntryVersions> {
	const versions = await listVersions(project.root, kind, handle);
	const blueprint = await kind.readBlueprint(project.root, handle, dataOf(versions));
	return {
		...(await describeVersions(
			project,
			access,
			people,
			blueprint,
			locale,
			current ?? versions.get(locale),
			locale === origin ? undefined : versions.get(origin),
			...related,
		)),
		liveAddress: undefined,
	};
}

async function countLivePages({ project, access }: SetsContext, locale: string) {
	const entries = (await listLiveEntries(project)).filter(
		({ entry }) => entry.locale === locale && can(access, 'view', entry.collection, locale),
	);
	if (!canSection(access, 'taxonomies', 'view')) return entries.length;
	const terms = [...(await readTermPages(project.root, project.config)).values()];
	return entries.length + terms.filter((page) => page.locale === locale).length;
}

/** `GET <area>` */
export async function answerSets(context: SetsContext): Promise<Response> {
	const { own, project, mayManage } = context;
	const rows: SetRow[] = [];
	for (const set of await listSets(project.root, own.kind)) {
		const known = await know(context, set);
		const times = [set.modified, ...[...known.versions.values()].map(modified)];
		rows.push({
			handle: set.handle,
			title: set.title,
			updated: new Date(Math.max(...times)).toISOString(),
			...(await own.describeRow(project, known)),
		});
	}
	return json({ rows, mayManage } satisfies SetList<SetRow>);
}

/** `GET <area>/<handle>` */
export async function answerSet(context: SetContext): Promise<Response> {
	const { own, project, access, people, userId, query, mayManage, locales, origin, set } = context;
	const locale = query.get('locale') ?? origin;
	if (!locales.includes(locale)) return notFound();
	const known = await know(context, set);
	const { blueprint } = known;
	return json({
		...(await versionsOf(context, locale)),
		handle: set.handle,
		title: set.title,
		blueprint: { title: blueprint.title, path: `blueprints/${own.kind.area}/${set.handle}.yaml` },
		locale,
		originLocale: origin,
		fields: blueprint.fields,
		tabs: blueprint.tabs,
		...(await relatedChoices(project, access, people, blueprint, locale, userId)),
		locales: known.locales,
		livePages: await countLivePages(context, locale),
		seesLibrary: canSection(access, 'assets', 'view'),
		choices: canSection(access, 'taxonomies', 'view')
			? await readChoices(project.root, blueprint, locale, origin)
			: undefined,
		mayCreateTerms: canSection(access, 'taxonomies', 'manage'),
		preview: NO_SAMPLES,
		may: { edit: mayManage },
		...(await own.describeView(project, access, known, locale)),
	} satisfies GlobalView);
}

/** `GET <area>/<handle>/<own.choices.area>` */
export async function answerChoices(context: SetContext): Promise<Response> {
	const { own, project, access, query, locales, origin } = context;
	const locale = query.get('locale') ?? origin;
	if (!locales.includes(locale)) return notFound();
	return json(await own.choices.find(project, access, locale, query));
}

/** `GET <area>/<handle>/impact`: what the site loses with the set. */
export const answerImpact = async ({ own, project, access, set }: SetContext): Promise<Response> =>
	json(await reviewDeletion(project, access, own.kind, set));

/** `GET <area>/<handle>/review`: what the draft changes on the site. */
export async function answerReview(context: SetContext): Promise<Response> {
	const { own, project, access, query, mayManage, locales, set } = context;
	if (!mayManage) return forbidden();
	const locale = query.get('locale') ?? '';
	if (!locales.includes(locale)) return notFound();
	const review = await reviewApply(project, access, own.kind, set, locale);
	const values = review.changes.flatMap(({ before, after }) => [before, after]);
	return json({
		...review,
		current: await versionsOf(context, locale, undefined, values),
	} satisfies GlobalReview);
}
