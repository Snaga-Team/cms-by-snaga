import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { allBindings } from '../../bindings.ts';
import { can, canSection, type Access } from '../access/access.ts';
import { termIdsIn } from '../blueprints/references-in.ts';
import { type Blueprint } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { CLOSED_TERMS, knowsTerms } from '../content/content-errors.ts';
import { describeVersions, readChoices } from '../content/entry-view.ts';
import { isOutdated, localeStatus, modified } from '../content/entry-list.ts';
import { publishSchema, saveSchema } from '../content/entry-actions.ts';
import type { EntryVersions, LocaleStatus } from '../content/content-types.ts';
import { listCollections } from '../storage/collections.ts';
import { KeyTakenError } from '../content/deleted.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { listShownEntries, titleOf, type EntryData, type Project } from '../content/entry-files.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { requireDraft } from '../content/drafts.ts';
import type { Versions } from '../content/entry-types.ts';
import {
	applySetDraft,
	createSet,
	deleteSet,
	discardSetDraft,
	eraseSet,
	ImpactChangedError,
	listDeletedSets,
	requireSet,
	restoreSet,
	saveSetDraft,
	SetConflictError,
	SetNotFoundError,
} from './global-changes.ts';
import { reviewApply, reviewDeletion } from './global-impact.ts';
import {
	dataOf,
	GLOBAL_SETS,
	listSets,
	listVersions,
	type GlobalSet,
	type SetKind,
} from './globals.ts';
import { keepEdit } from '../visual/preview.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import { readTermPages } from '../taxonomies/taxonomies.ts';
import type { DeletedThings } from '../taxonomies/taxonomies-types.ts';
import { MOST_CHOICES, relatedChoices, relatedProblem } from '../content/related.ts';
import { findSectionUses } from '../templates/section-impact.ts';
import { listVariants, nodesOf, sectionChoices, SECTIONS_KIND } from '../templates/templates.ts';
import { originOnly } from '../content/translations.ts';
import type {
	GlobalReview,
	GlobalView,
	SampleChoices,
	SetList,
	SetPreview,
	SetRow,
	SetSample,
	SetSamples,
} from './globals-types.ts';

const NO_SAMPLES: SetSamples = {
	samples: [],
	more: false,
	live: 0,
	drafts: 0,
	sections: [],
	section: '',
};

/** For the title and the handle of a new set. */
export const newSetFields = {
	title: z
		.string()
		.trim()
		.min(1, 'Title is required')
		.max(100, 'Use up to 100 characters')
		.regex(/^[^\p{Cc}]*$/u, 'Use one line'),
	handle: z
		.string()
		.trim()
		.min(1, 'Handle is required')
		.max(60, 'Handle is too long')
		.regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, digits and _, starting with a letter'),
};
const previewSchema = z.strictObject({
	locale: z.string(),
	/** Everything that the form has now. */
	data: z.record(z.string(), z.unknown()),
});
const applySchema = z.strictObject({ locale: z.string(), seen: z.string() });
const deleteSchema = z.strictObject({ seen: z.string() });

/** A set with everything that is known about it. */
export interface KnownSet {
	set: GlobalSet;
	/** Of all locales. */
	versions: ReadonlyMap<string, Versions>;
	blueprint: Blueprint;
	locales: LocaleStatus[];
}

/** What is not the same for global sets and menus. */
export interface SetsApi {
	kind: SetKind;
	/** The right in a role. */
	section: 'globals' | 'navigation';
	/** Title of the section. */
	title: string;
	/** Checks a new set. `blueprint` is for its file, besides the title. */
	create: z.ZodType<{ title: string; handle: string; blueprint: object }>;
	describeRow(project: Project, known: KnownSet): object | Promise<object>;
	describeView(
		project: Project,
		access: Access,
		known: KnownSet,
		locale: string,
	): object | Promise<object>;
	/** `GET …/<handle>/<area>?locale=…`: what a field of the form finds by typing. */
	choices: {
		area: string;
		find(project: Project, access: Access, locale: string, query: URLSearchParams): Promise<object>;
	};
	/** Links in `changes` to what the person does not see. */
	refuse(
		project: Project,
		access: Access,
		known: KnownSet,
		locale: string,
		changes: Record<string, unknown>,
	): Promise<FieldError[]>;
}

const isLocalized = ({ fields }: Blueprint) => fields.some(({ localizable }) => localizable);

/** Entries that the person may see in this language: those that are on the site first. */
async function listSamples(project: Project, access: Access, locale: string): Promise<SetSample[]> {
	const { root } = project;
	const live = new Set(
		(await listLiveEntries(project)).flatMap(({ entry }) =>
			entry.locale === locale ? [idOf(entry)] : [],
		),
	);
	const samples: SetSample[] = [];
	for (const { handle, route } of await listCollections(root)) {
		if (!route || !can(access, 'view', handle, locale)) continue;
		for (const entry of await listShownEntries(root, handle)) {
			if (entry.locale !== locale) continue;
			const id = idOf(entry);
			samples.push({ id, title: titleOf(entry), isLive: live.has(id) });
		}
	}
	return samples.sort((a, b) => Number(b.isLive) - Number(a.isLive));
}

const idOf = ({ collection, key }: { collection: string; key: string }) => `${collection}/${key}`;

async function pagesWith(project: Project, section: string, locale: string): Promise<Set<string>> {
	const { pages } = await findSectionUses(project, section);
	return new Set(pages.filter((page) => page.locale === locale).map(idOf));
}

/** `of`: all that can be chosen. `id` asks for the chosen one, wherever it is in the list. */
function chooseSamples(of: SetSample[], search = '', id?: string): SampleChoices {
	const wanted = search.trim().toLowerCase();
	const found = of.filter((one) => `${one.title}\n${one.id}`.toLowerCase().includes(wanted));
	const live = of.filter(({ isLive }) => isLive).length;
	return {
		samples: found.slice(0, MOST_CHOICES),
		more: found.length > MOST_CHOICES,
		live,
		drafts: of.length - live,
		selected: of.find((one) => one.id === id),
	};
}

async function samplesFor(
	project: Project,
	access: Access,
	global: string,
	locale: string,
): Promise<SetSamples> {
	const { root } = project;
	const all = await listSamples(project, access, locale);
	const sections: SetSamples['sections'] = [];
	let first: { handle: string; pages: Set<string> } | undefined;
	for (const { handle, title } of await sectionChoices(root)) {
		const pages = await pagesWith(project, handle, locale);
		if (!all.some(({ id }) => pages.has(id))) continue;
		const variants = [...(await listVariants(root, SECTIONS_KIND, handle)).values()];
		const sources = variants.flatMap(({ live }) => (live ? allBindings(nodesOf(live.data)) : []));
		const isBound = sources.some(({ source }) => 'global' in source && source.global === global);
		sections.push({ handle, title });
		// The set is most likely seen in a section that takes values from it.
		if (isBound) first ??= { handle, pages };
	}
	const shown = first ? all.filter(({ id }) => first.pages.has(id)) : all;
	return { ...chooseSamples(shown), sections, section: first?.handle ?? '' };
}

/** `GET globals/<handle>/samples`: pages for the preview, all of them or those with a section. */
async function findSamples(
	project: Project,
	access: Access,
	locale: string,
	query: URLSearchParams,
): Promise<SampleChoices> {
	const all = await listSamples(project, access, locale);
	const section = query.get('section');
	// A handle that no section has finds nothing: it never becomes a path.
	const known = (await sectionChoices(project.root)).some(({ handle }) => handle === section);
	const pages = section && known ? await pagesWith(project, section, locale) : undefined;
	const of = section ? all.filter(({ id }) => pages?.has(id)) : all;
	return chooseSamples(of, query.get('search') ?? '', query.get('id') ?? undefined);
}

export const GLOBALS_API: SetsApi = {
	kind: GLOBAL_SETS,
	section: 'globals',
	title: 'Globals',
	create: z.strictObject(newSetFields).transform((set) => ({ ...set, blueprint: { fields: [] } })),
	describeRow: (_project, { set, blueprint, locales }) => ({
		standard: set.standard,
		fields: blueprint.fields.length,
		locales: isLocalized(blueprint) || blueprint.fields.length === 0 ? locales : undefined,
	}),
	describeView: async (project, access, { set, blueprint, locales }, locale) => ({
		locales: isLocalized(blueprint) ? locales : locales.slice(0, 1),
		preview: await samplesFor(project, access, set.handle, locale),
	}),
	refuse: async () => [],
	choices: { area: 'samples', find: findSamples },
};

/**
 * Answers `/admin/api/globals…` and `/admin/api/navigation…`. The session is already checked, the
 * rights are not.
 */
export async function handleSetsApi(
	own: SetsApi,
	{
		project,
		access,
		auth: people,
		userId,
		request,
		path,
		query,
	}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
		auth: Pick<People, 'account' | 'users'>;
	},
): Promise<Response> {
	const { kind, section } = own;
	if (!canSection(access, section, 'view')) return notFound();
	const { root, config } = project;
	const { method } = request;
	const mayManage = canSection(access, section, 'manage');
	const locales = config.sites.map(({ locale }) => locale);
	const origin = locales[0]!;
	const [, handle, area, action, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();

	async function know(set: GlobalSet): Promise<KnownSet> {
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
	async function versionsOf(
		set: string,
		locale: string,
		current?: Versions,
		...related: unknown[]
	): Promise<EntryVersions> {
		const versions = await listVersions(root, kind, set);
		const blueprint = await kind.readBlueprint(root, set, dataOf(versions));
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

	async function countLivePages(locale: string) {
		const entries = (await listLiveEntries(project)).filter(
			({ entry }) => entry.locale === locale && can(access, 'view', entry.collection, locale),
		);
		if (!canSection(access, 'taxonomies', 'view')) return entries.length;
		const terms = [...(await readTermPages(root, config)).values()];
		return entries.length + terms.filter((page) => page.locale === locale).length;
	}

	let conflict: { locale: string; yours?: Record<string, unknown> } | undefined;
	try {
		if (handle === undefined) {
			if (method === 'GET') {
				const rows: SetRow[] = [];
				for (const set of await listSets(root, kind)) {
					const known = await know(set);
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
			if (method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, own.create);
			if (body.response) return body.response;
			const { blueprint, ...set } = body.data;
			await createSet(project, kind, set, blueprint);
			return json({ handle: set.handle }, { status: 201 });
		}

		if (handle === 'deleted') {
			// `globals/deleted/<handle>/restore`: here `area` is the handle.
			if (area === undefined) {
				if (method !== 'GET') return notFound();
				const rows = (await listDeletedSets(root, kind)).map((set) => ({
					name: set.handle,
					title: set.title,
					by: (set.by && people.account(set.by)?.name) ?? 'A deleted user',
					deleted: set.deletedAt,
					expires: set.expires,
				}));
				return json({ title: own.title, rows, mayManage } satisfies DeletedThings);
			}
			const isRestore = action === 'restore' && method === 'POST';
			if (!isRestore && !(action === undefined && method === 'DELETE')) return notFound();
			if (!mayManage) return forbidden();
			await (isRestore ? restoreSet : eraseSet)(root, kind, area);
			return json({ handle: area });
		}

		if (action !== undefined) return notFound();
		const set = await requireSet(root, kind, handle);

		if (area === own.choices.area && method === 'GET') {
			const locale = query.get('locale') ?? origin;
			if (!locales.includes(locale)) return notFound();
			return json(await own.choices.find(project, access, locale, query));
		}

		if (area === undefined && method === 'GET') {
			const locale = query.get('locale') ?? origin;
			if (!locales.includes(locale)) return notFound();
			const known = await know(set);
			const { blueprint } = known;
			return json({
				...(await versionsOf(handle, locale)),
				handle,
				title: set.title,
				blueprint: { title: blueprint.title, path: `blueprints/${kind.area}/${handle}.yaml` },
				locale,
				originLocale: origin,
				fields: blueprint.fields,
				tabs: blueprint.tabs,
				...(await relatedChoices(project, access, people, blueprint, locale, userId)),
				locales: known.locales,
				livePages: await countLivePages(locale),
				seesLibrary: canSection(access, 'assets', 'view'),
				choices: canSection(access, 'taxonomies', 'view')
					? await readChoices(root, blueprint, locale, origin)
					: undefined,
				mayCreateTerms: canSection(access, 'taxonomies', 'manage'),
				preview: NO_SAMPLES,
				may: { edit: mayManage },
				...(await own.describeView(project, access, known, locale)),
			} satisfies GlobalView);
		}
		if (area === 'impact' && method === 'GET') {
			return json(await reviewDeletion(project, access, kind, set));
		}
		if (area === 'review' && method === 'GET') {
			if (!mayManage) return forbidden();
			const locale = query.get('locale') ?? '';
			if (!locales.includes(locale)) return notFound();
			const review = await reviewApply(project, access, kind, set, locale);
			const values = review.changes.flatMap(({ before, after }) => [before, after]);
			return json({
				...review,
				current: await versionsOf(handle, locale, undefined, values),
			} satisfies GlobalReview);
		}

		/** What the person already sees in the set can stay or come back. */
		const readSeen = async () =>
			[...(await listVersions(root, kind, set.handle)).values()].flatMap(({ live, draft }) => [
				live?.data,
				draft?.data,
			]);
		const refuse = async (locale: string, changes: Record<string, unknown>, more = {}) => {
			const sent = [changes, more];
			if (termIdsIn(sent).size > 0 && !knowsTerms(access, sent, await readSeen())) {
				return forbidden(CLOSED_TERMS);
			}
			const errors = await own.refuse(project, access, await know(set), locale, changes);
			if (errors.length > 0) throw new InvalidFieldsError(errors);
			const problem = await relatedProblem(project, access, people, userId, sent, readSeen);
			return problem ? forbidden(problem) : undefined;
		};
		if (area === 'preview' && method === 'POST') {
			const body = await readBody(request, previewSchema);
			if (body.response) return body.response;
			const { locale, data: sent } = body.data;
			if (!locales.includes(locale)) return notFound();
			// The page would show what the values name.
			const refused = await refuse(locale, sent);
			if (refused) return refused;
			const data = requireDraft(await kind.readBlueprint(root, handle, [sent as EntryData]), sent);
			const edit = keepEdit(project, userId, { area: kind.area, handle, part: locale, data });
			return json({ edit } satisfies SetPreview);
		}

		const isKnown =
			(area === undefined && (method === 'PUT' || method === 'DELETE')) ||
			(area === 'draft' && method === 'DELETE') ||
			(area === 'apply' && method === 'POST');
		if (!isKnown) return notFound();
		if (!mayManage) return forbidden();

		if (area === 'draft') {
			const body = await readBody(request, publishSchema);
			if (body.response) return body.response;
			const { locale, seen } = body.data;
			conflict = { locale };
			await discardSetDraft(project, kind, handle, locale, seen);
			return json(await versionsOf(handle, locale));
		}
		if (area === 'apply') {
			const body = await readBody(request, applySchema);
			if (body.response) return body.response;
			const { locale, seen } = body.data;
			await applySetDraft(project, access, kind, handle, locale, seen);
			return json(await versionsOf(handle, locale));
		}
		if (method === 'DELETE') {
			const body = await readBody(request, deleteSchema);
			if (body.response) return body.response;
			await deleteSet(project, access, kind, handle, userId, body.data.seen);
			return json({ deleted: true });
		}
		const body = await readBody(request, saveSchema);
		if (body.response) return body.response;
		const { locale, changes, seen, origin: seenOrigin } = body.data;
		const refused = await refuse(locale, changes, seenOrigin);
		if (refused) return refused;
		conflict = { locale, yours: changes };
		const saved = await saveSetDraft(project, kind, handle, locale, changes, seen, seenOrigin);
		return json(await versionsOf(handle, locale, saved));
	} catch (error) {
		if (error instanceof SetConflictError && conflict) {
			const { locale, yours } = conflict;
			return apiError(409, 'conflict', `The ${kind.thing} changed after you opened it`, {
				current: await versionsOf(handle!, locale, error.current),
				yours,
			});
		}
		return globalsError(error);
	}
}

export function globalsError(error: unknown): Response {
	if (error instanceof SetNotFoundError) return notFound();
	if (error instanceof InvalidFieldsError) {
		return apiError(422, 'invalid', 'Check the highlighted fields', { errors: error.errors });
	}
	if (error instanceof ImpactChangedError) {
		return apiError(409, 'impact-changed', 'Something changed after you looked. Look at it again.');
	}
	if (error instanceof KeyTakenError) {
		return apiError(409, 'key-taken', `${error.message}. Delete one of the two first.`);
	}
	return diskError(error);
}
