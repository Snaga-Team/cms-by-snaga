import { SEARCH_LIST, searchFields } from '../../bindings.ts';
import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { compositionProblem, type CompositionNode } from '../../composition.ts';
import { can, canSection, type Access } from '../access/access.ts';
import { readBlueprint, readGlobalBlueprint } from '../blueprints/blueprint-read.ts';
import { termIdsIn } from '../blueprints/references-in.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import { CLOSED_TERMS, knowsTerms } from '../content/content-errors.ts';
import { describeVersions, readChoices } from '../content/entry-view.ts';
import { modified } from '../content/entry-list.ts';
import type { EntryVersions } from '../content/content-types.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import {
	listRefs,
	listShownEntries,
	loadEntries,
	loadShownEntry,
	originOf,
	titleOf,
	type EntryData,
	type Project,
} from '../content/entry-files.ts';
import type { Versions } from '../content/entry-types.ts';
import {
	eraseSet,
	listDeletedSets,
	requireSet,
	restoreSet,
	SetConflictError,
} from '../globals/global-changes.ts';
import { findGlobal, GLOBAL_SETS, listSets, type GlobalSet } from '../globals/globals.ts';
import { globalsError, newSetFields } from '../globals/globals-api.ts';
import { leaseActions, NotEditorError, requireEditor, useLease } from './leases.ts';
import { previewEdit } from '../visual/preview.ts';
import {
	listable,
	MOST_CHOICES,
	relatedChoices,
	relatedProblem,
	sourceProblem,
} from '../content/related.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import type { People } from '../content/review-api.ts';
import type { DeletedThings } from '../taxonomies/taxonomies-types.ts';
import {
	createSection,
	createTemplate,
	createVariant,
	deleteSection,
	deleteTemplate,
	deleteVariant,
	discardVariant,
	publishVariant,
	replacementsFor,
	reviewOf,
	saveVariant,
} from './template-changes.ts';
import { findSectionUsage, findSectionUses } from './section-impact.ts';
import { findTemplateUsage } from './template-impact.ts';
import {
	collectionsOf,
	fieldsOfAll,
	findUses,
	isVariantHandle,
	listVariants,
	readVariantBlueprint,
	SECTIONS_KIND,
	TEMPLATES_KIND,
	titleOfVariant,
	type LayoutKind,
	type LayoutUse,
} from './templates.ts';
import type {
	LeaseView,
	Sample,
	TemplateSamples,
	SourcesView,
	TemplateList,
	TemplatePreview,
	TemplateRow,
	TemplateView,
	VariantReview,
} from './templates-types.ts';

const newTemplateSchema = z.strictObject({ ...newSetFields, collection: z.string() });
const newVariantSchema = z.strictObject(newSetFields);
export const nameOfPerson = (people: Pick<People, 'account'>) => (id: string) =>
	people.account(id)?.name ?? 'A deleted user';
export function showLease(
	lease: ReturnType<typeof useLease>,
	access: Access,
	people: Pick<People, 'account'>,
	userId: string,
): LeaseView {
	const person = (id: string) => ({ id, name: nameOfPerson(people)(id) });
	const isMine = lease?.by === userId;
	return {
		editor: lease && person(lease.by),
		isMine,
		isWaiting: lease?.waiting.has(userId) ?? false,
		requests: isMine ? [...lease!.waiting.keys()].map(person) : [],
		mayTake: access.admin,
	};
}
export const leaseSchema = z.strictObject({
	action: z.enum(leaseActions),
	to: z.string().optional(),
});
export const seenSchema = z.strictObject({
	live: z.string().optional(),
	draft: z.string().optional(),
});
const saveSchema = z.strictObject({
	/** The form sends it for every kind of draft. */
	locale: z.string().optional(),
	changes: z.record(z.string(), z.unknown()),
	seen: seenSchema,
});
const discardSchema = z.strictObject({ seen: seenSchema });
const publishSchema = z.strictObject({ seen: z.string() });
const deleteSchema = z.strictObject({ seen: z.string(), to: z.string().optional() });
const previewSchema = z.strictObject({
	editor: z.custom<CompositionNode[]>((nodes) => compositionProblem(nodes) === undefined),
	sample: z.strictObject({ collection: z.string(), key: z.string(), locale: z.string() }),
});

/**
 * Answers `/admin/api/sources`: global sets for bindings, with their live values, and the fields of
 * collections in lists.
 */
export async function handleSourcesApi({
	project,
	access,
	request,
	query,
}: Pick<ApiContext, 'project' | 'access' | 'request' | 'query'>): Promise<Response> {
	if (request.method !== 'GET') return notFound();
	const locale = query.get('locale') ?? originOf(project);
	const globals: SourcesView['globals'] = [];
	if (canSection(access, 'globals', 'view')) {
		for (const { handle, title } of await listSets(project.root, GLOBAL_SETS)) {
			const fields = (await readGlobalBlueprint(project.root, handle))?.fields ?? [];
			const values = (await findGlobal(project, handle, locale))?.data ?? {};
			globals.push({ handle, title, fields, values });
		}
	}
	const collections = await Promise.all(
		(await listable(project, access)).map(async (one) => ({
			handle: one.handle,
			title: one.title,
			fields: (await readBlueprint(project.root, one)).fields,
			hasPages: one.route !== undefined,
		})),
	);
	collections.push({
		handle: SEARCH_LIST,
		title: 'Search results',
		fields: [...searchFields],
		hasPages: true,
	});
	return json({ globals, collections } satisfies SourcesView);
}

/** Where a template or a section is used. Only what the person may see. */
interface LayoutUses {
	/** Titles for people. */
	places: string[];
	/** The variant that each entry asks for. */
	entries: (Pick<LayoutUse, 'collection' | 'key' | 'locale'> & { variants: string[] })[];
}
/** What is not the same for templates and shared sections. */
interface LayoutsApi {
	kind: LayoutKind;
	/** Title of the list. */
	title: string;
	findUses(project: Project, access: Access, handle: string): Promise<LayoutUses>;
	/** Collections whose entries show it, and whose fields the elements can take values from. */
	collections(project: Project, layout: GlobalSet): Promise<Collection[]>;
	usage(project: Project, access: Access, layout: GlobalSet, variant?: string): Promise<object>;
}

export const TEMPLATES_API: LayoutsApi = {
	kind: TEMPLATES_KIND,
	title: 'Templates',
	async findUses(project, access, handle) {
		const { collections, entries } = await findUses(project, handle);
		return {
			places: collections.map(({ title }) => title),
			entries: entries
				.filter(({ collection, locale }) => can(access, 'view', collection, locale))
				.map((use) => ({ ...use, variants: [(use.draft ?? use.live)!] })),
		};
	},
	collections: collectionsOf,
	usage: async (project, access, template, variant) => {
		const others = variant === undefined ? await replacementsFor(project, template.handle) : [];
		return (await findTemplateUsage(project, access, template, variant, others)).usage;
	},
};

export const SECTIONS_API: LayoutsApi = {
	kind: SECTIONS_KIND,
	title: 'Shared sections',
	async findUses(project, access, handle) {
		const { pages, templates } = await findSectionUses(project, handle);
		const visible = pages.filter(({ collection, locale }) =>
			can(access, 'view', collection, locale),
		);
		const own = visible.filter(({ inTemplate }) => !inTemplate);
		return {
			places: [...new Set([...templates, ...own].map(({ title }) => title))],
			entries: visible.map((page) => ({ ...page, variants: page.wanted })),
		};
	},
	/** Any page can have a section, so all of them can show it. */
	collections: async ({ root }) => (await listCollections(root)).filter(({ route }) => route),
	usage: async (project, access, section, variant) =>
		(await findSectionUsage(project, access, section, variant)).usage,
};

/**
 * Answers `/admin/api/templates…` and `/admin/api/sections…`. The session is already checked, the
 * rights are not.
 */
export async function handleLayoutsApi(
	own: LayoutsApi,
	{
		project,
		access,
		auth: people,
		userId,
		request,
		path,
		query,
	}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path' | 'query'> & {
		auth: Pick<People, 'account' | 'users' | 'copies'>;
	},
): Promise<Response> {
	if (!canSection(access, 'templates', 'view')) return notFound();
	const { kind } = own;
	const isSection = kind.area === 'sections';
	const { root, config } = project;
	const { method } = request;
	const mayManage = canSection(access, 'templates', 'manage');
	const locales = config.sites.map(({ locale }) => locale);
	const origin = originOf(project);
	const blueprint = readVariantBlueprint(root, kind);
	const [, handle, area, name, action, ...rest] = path.split('/');
	if (rest.length > 0) return notFound();

	async function describe(template: GlobalSet): Promise<TemplateRow> {
		const variants = await listVariants(root, kind, template.handle);
		const { places, entries } = await own.findUses(project, access, template.handle);
		const rows = [...variants].map(([handle, versions]) => ({
			handle,
			title: titleOfVariant(handle, versions),
			state: versions.state,
			entries: entries.filter((one) => one.variants.includes(handle)).length,
			updated: new Date(modified(versions)).toISOString(),
		}));
		const times = [template.modified, ...[...variants.values()].map(modified)];
		return {
			handle: template.handle,
			title: template.title,
			collections: places,
			entries: entries.length,
			updated: new Date(Math.max(...times)).toISOString(),
			variants: rows,
		};
	}

	const versionsOf = async (
		versions: Versions | undefined,
		...related: unknown[]
	): Promise<EntryVersions> => ({
		...(await describeVersions(
			project,
			access,
			people,
			blueprint,
			origin,
			versions,
			undefined,
			...related,
		)),
		liveAddress: undefined,
	});

	/** Only entries of its own collections, in the languages that the person may see. */
	async function samplesOf(layout: GlobalSet): Promise<Sample[]> {
		const samples: Sample[] = [];
		for (const { handle: collection } of await own.collections(project, layout)) {
			const found = new Map<string, Sample>();
			for (const entry of await listShownEntries(root, collection)) {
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
	async function isSample(
		layout: GlobalSet,
		{ collection, key }: Omit<Sample, 'title' | 'locales'>,
	) {
		const collections = await own.collections(project, layout);
		if (!collections.some(({ handle }) => handle === collection)) return false;
		const refs = (await listRefs(root, collection)).filter(
			(ref) => ref.key === key && can(access, 'view', collection, ref.locale),
		);
		// The page of a file that cannot be read cannot be shown.
		return (await loadEntries(root, refs, loadShownEntry)).some(({ broken }) => !broken);
	}

	/** By typing. The collection is a part of what is searched. */
	async function findSamples(layout: GlobalSet): Promise<TemplateSamples> {
		const titles = new Map(
			(await own.collections(project, layout)).map(({ handle, title }) => [handle, title]),
		);
		const search = (query.get('search') ?? '').trim().toLowerCase();
		const found = (await samplesOf(layout)).filter(({ collection, title }) =>
			`${title}\n${titles.get(collection)}`.toLowerCase().includes(search),
		);
		return { samples: found.slice(0, MOST_CHOICES), more: found.length > MOST_CHOICES };
	}

	let yours: Record<string, unknown> | undefined;
	try {
		if (handle === undefined) {
			if (method === 'GET') {
				const rows = await Promise.all((await listSets(root, kind)).map(describe));
				const all = isSection ? [] : await listCollections(root);
				const collections = all
					.filter(({ route }) => route)
					.filter((one) => locales.some((locale) => can(access, 'view', one.handle, locale)))
					.map(({ handle, title }) => ({ handle, title }));
				return json({ rows, mayManage, collections } satisfies TemplateList);
			}
			if (method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			if (isSection) {
				const body = await readBody(request, newVariantSchema);
				if (body.response) return body.response;
				await createSection(project, body.data);
				return json({ handle: body.data.handle }, { status: 201 });
			}
			const body = await readBody(request, newTemplateSchema);
			if (body.response) return body.response;
			// A closed collection is the same as no collection.
			if (!locales.some((locale) => can(access, 'view', body.data.collection, locale))) {
				throw new InvalidFieldsError([
					{ handle: 'collection', message: 'Choose a collection with pages' },
				]);
			}
			await createTemplate(project, body.data);
			return json({ handle: body.data.handle }, { status: 201 });
		}

		if (handle === 'deleted') {
			// `templates/deleted/<handle>/restore`: here `area` is the handle.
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
			const isRestore = name === 'restore' && method === 'POST';
			if (action !== undefined) return notFound();
			if (!isRestore && !(name === undefined && method === 'DELETE')) return notFound();
			if (!mayManage) return forbidden();
			await (isRestore ? restoreSet : eraseSet)(root, kind, area);
			return json({ handle: area });
		}

		const template = await requireSet(root, kind, handle);
		if (area === undefined || area === 'usage') {
			if (name !== undefined) return notFound();
			if (area === 'usage' && method === 'GET') {
				return json(await own.usage(project, access, template));
			}
			if (area !== undefined || method !== 'DELETE') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, deleteSchema);
			if (body.response) return body.response;
			requireEditor(root, kind, handle, userId);
			await (isSection
				? deleteSection(project, access, handle, undefined, userId, body.data.seen)
				: deleteTemplate(project, access, handle, userId, body.data));
			return json({ deleted: true });
		}
		if (area === 'copy' && isSection) {
			if (name !== undefined || method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, newVariantSchema);
			if (body.response) return body.response;
			await createSection(project, body.data, handle);
			return json({ handle: body.data.handle }, { status: 201 });
		}
		if (area === 'lease') {
			if (name !== undefined || method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, leaseSchema);
			if (body.response) return body.response;
			const { action, to } = body.data;
			if (action === 'take' && !access.admin) return forbidden();
			const lease = useLease(root, kind, handle, userId, action, to);
			return json(showLease(lease, access, people, userId));
		}

		if (area === 'samples') {
			if (name !== undefined || method !== 'GET') return notFound();
			return json(await findSamples(template));
		}

		if (area !== 'variants') return notFound();
		if (name === undefined) {
			if (method !== 'POST') return notFound();
			if (!mayManage) return forbidden();
			const body = await readBody(request, newVariantSchema);
			if (body.response) return body.response;
			requireEditor(root, kind, handle, userId);
			await createVariant(project, kind, handle, body.data);
			return json({ handle: body.data.handle }, { status: 201 });
		}

		// `templates/<handle>/variants/<variant>…`
		const variant = name;
		if (!isVariantHandle(variant)) return notFound();
		const variants = await listVariants(root, kind, handle);
		const versions = variants.get(variant);
		const isSaving = action === undefined && method === 'PUT';
		// Saving gives a conflict that keeps what was typed.
		if (!versions && !isSaving) return notFound();

		if (action === undefined && method === 'GET') {
			const row = await describe(template);
			// The elements of a section are shown with any entry, so they take nothing from it.
			const collections = isSection ? [] : await own.collections(project, template);
			const fields = await fieldsOfAll(root, collections);
			return json({
				...(await versionsOf(versions)),
				handle,
				title: template.title,
				variant,
				variants: row.variants,
				used: row.entries,
				collections: collections.map(({ handle, title }, index) => ({
					handle,
					title,
					fields: fields[index]!,
				})),
				isUnused: row.collections.length === 0,
				samples: (await samplesOf(template)).slice(0, MOST_CHOICES),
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
		if (action === 'review' && method === 'GET') {
			if (!mayManage) return forbidden();
			const review = (await reviewOf(kind)(project, access, template, variant))!;
			return json({
				...review,
				current: await versionsOf(versions, review.before, review.after),
			} satisfies VariantReview);
		}
		if (action === 'usage' && method === 'GET') {
			return json(await own.usage(project, access, template, variant));
		}

		/** What the person already sees in the template can stay or come back. */
		const readSeen = async () =>
			[...variants.values()].flatMap(({ live, draft }) => [live?.data, draft?.data]);
		const refuse = async (sent: Record<string, unknown>) => {
			if (termIdsIn(sent).size > 0 && !knowsTerms(access, sent, await readSeen())) {
				return forbidden(CLOSED_TERMS);
			}
			const problem =
				(await relatedProblem(project, access, people, userId, [sent], readSeen)) ??
				(await sourceProblem(project, access, sent, await readSeen()));
			return problem ? forbidden(problem) : undefined;
		};
		if (action === 'preview' && method === 'POST') {
			const body = await readBody(request, previewSchema);
			if (body.response) return body.response;
			const { editor, sample } = body.data;
			// The page would show what the elements name.
			const refused = await refuse({ editor });
			if (refused) return refused;
			const found = (await isSample(template, sample))
				? await previewEdit(project, people.copies, access, userId, sample, {
						area: kind.area,
						handle,
						part: variant,
						data: { editor },
					})
				: undefined;
			return json({ href: found?.href, data: found?.data } satisfies TemplatePreview);
		}

		if (!mayManage) return forbidden();
		requireEditor(root, kind, handle, userId);
		if (isSaving) {
			const body = await readBody(request, saveSchema);
			if (body.response) return body.response;
			const { changes, seen } = body.data;
			const refused = await refuse(changes);
			if (refused) return refused;
			yours = changes;
			return json(
				await versionsOf(await saveVariant(project, kind, handle, variant, changes, seen)),
			);
		}
		if (action === 'draft' && method === 'DELETE') {
			const body = await readBody(request, discardSchema);
			if (body.response) return body.response;
			return json(
				await versionsOf(await discardVariant(project, kind, handle, variant, body.data.seen)),
			);
		}
		if (action === 'publish' && method === 'POST') {
			const body = await readBody(request, publishSchema);
			if (body.response) return body.response;
			return json(
				await versionsOf(
					await publishVariant(project, access, kind, handle, variant, body.data.seen),
				),
			);
		}
		if (action === undefined && method === 'DELETE') {
			const body = await readBody(request, deleteSchema);
			if (body.response) return body.response;
			await (isSection
				? deleteSection(project, access, handle, variant, userId, body.data.seen)
				: deleteVariant(project, access, handle, variant, body.data));
			return json({ deleted: true });
		}
		return notFound();
	} catch (error) {
		if (error instanceof SetConflictError) {
			return apiError(409, 'conflict', `The ${kind.thing} changed after you opened it`, {
				current: await versionsOf(error.current),
				yours,
			});
		}
		if (error instanceof NotEditorError) {
			return apiError(409, 'not-editor', `Someone else edits this ${kind.thing} now`);
		}
		return globalsError(error);
	}
}
