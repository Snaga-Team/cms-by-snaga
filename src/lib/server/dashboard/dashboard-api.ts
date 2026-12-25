import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { adminPath, PAGES } from '../../admin-path.ts';
import { lacksAlt } from '../../asset-types.ts';
import { layoutSchema, setupSteps, widgetTypes, type WidgetType } from '../../widgets.ts';
import { can, canSection, canSubmissions } from '../access/access.ts';
import {
	collectEntries,
	ME,
	visibleCollections,
	type AllFilters,
	type Viewer,
} from './all-entries.ts';
import type { AllRow } from './all-entries-types.ts';
import { listContainers, readLibrary } from '../assets/assets.ts';
import type { Auth } from '../access/auth.ts';
import { findDates } from '../settings/branding.ts';
import { DAY } from '../content/deleted.ts';
import { loadEntry, originOf, titleOf } from '../content/entry-files.ts';
import { readOrSkip } from '../storage/files.ts';
import { listForms } from '../forms/forms.ts';
import { dayOf, lastDays, startOfPeriod } from './periods.ts';
import { notFound, readBody } from '../responses.ts';
import { cmsVersion, type Updates } from '../utilities/updates.ts';
import type {
	ActionsData,
	CountLink,
	CountsData,
	DashboardView,
	EntriesData,
	LiveData,
	SetupView,
	StatData,
	SubmissionsData,
	Tone,
	UpdatesData,
} from './dashboard-types.ts';
import { languageName } from '../../language-names.ts';

const saveSchema = z.strictObject({ layout: layoutSchema });
const setupSchema = z.union([
	z.strictObject({ skip: z.enum(setupSteps) }),
	z.strictObject({ hide: z.literal(true) }),
	z.strictObject({ restore: z.literal(true) }),
]);

const SHOWN = 5;
const WEEK = 7;

/** An address that only this computer or its network knows. */
export const isLocalHost = (host: string) =>
	!host.includes('.') ||
	/^[\d.]+$/.test(host) ||
	host.startsWith('[') ||
	/\.(local|localhost|test|internal|lan)$/.test(host);

interface Context extends Viewer {
	auth: Pick<Auth, 'account' | 'reviews' | 'copies' | 'submissions' | 'dashboards'>;
	updates: Updates;
	sendsEmail: boolean;
}

type DashboardRequest = Pick<
	ApiContext,
	'project' | 'access' | 'userId' | 'updates' | 'mailer' | 'request' | 'path' | 'query'
> & { auth: Context['auth'] & Viewer['people'] };

/** Answers `/admin/api/dashboard…`. Every signed-in person has one, each widget checks its rights. */
export async function handleDashboardApi(api: DashboardRequest): Promise<Response> {
	const { project, access, updates, mailer, request, path, query } = api;
	const context: Context = {
		project,
		access,
		people: api.auth,
		auth: api.auth,
		userId: api.userId,
		updates,
		sendsEmail: mailer !== undefined,
	};
	const { auth, userId } = context;
	const { method, url } = request;
	const { hostname, host } = new URL(url);
	if (path === 'dashboard' && method === 'GET') return json(await show());
	if (path === 'dashboard' && method === 'PUT') {
		const body = await readBody(request, saveSchema);
		if (body.response) return body.response;
		auth.dashboards.save(userId, body.data.layout);
		return json(await show());
	}
	if (path === 'dashboard/setup' && method === 'POST') {
		const body = await readBody(request, setupSchema);
		if (body.response) return body.response;
		if ('skip' in body.data) auth.dashboards.skip(userId, body.data.skip);
		else if ('hide' in body.data) auth.dashboards.hideSetup(userId);
		else auth.dashboards.restoreSetup(userId);
		return json(await show());
	}
	const type = widgetTypes.find((one) => path === `dashboard/widgets/${one}`);
	if (!type || method !== 'GET' || !(await availableTo(context)).includes(type)) return notFound();
	const data = await readWidget(context, type, query);
	return data ? json(data) : notFound();

	async function show(): Promise<DashboardView> {
		const { layout, skipped, setupHidden } = auth.dashboards.of(userId);
		const available = await availableTo(context);
		const { config, root } = context.project;
		const steps = [
			{ step: 'languages', done: config.sites.length > 1 },
			{ step: 'domain', done: !isLocalHost(hostname) },
			{ step: 'email', done: context.sendsEmail },
		] satisfies SetupView['steps'];
		const left = steps.filter(({ step }) => !skipped.includes(step));
		const maySetUp = canSection(context.access, 'settings', 'manage');
		const showsSetup = maySetUp && !setupHidden && left.some(({ done }) => !done);
		return {
			layout: layout.filter((widget) => available.includes(widget.type)),
			available,
			collections: (await visibleCollections(context)).map(({ handle, title }) => ({
				handle,
				title,
			})),
			forms: available.includes('submissions')
				? (await listForms(root)).map(({ handle, title }) => ({ handle, title }))
				: [],
			setup: showsSetup
				? { steps: left, locales: config.sites.map(({ locale }) => locale), host }
				: undefined,
			canRestoreSetup:
				maySetUp && (setupHidden || skipped.length > 0) && steps.some(({ done }) => !done),
		};
	}
}

/** Widgets with something to show for the person. */
async function availableTo(context: Context): Promise<WidgetType[]> {
	const { access } = context;
	const seesContent = (await visibleCollections(context)).length > 0;
	const seesAssets = canSection(access, 'assets', 'view');
	const { create, mayUpload, mayClearCache } = await readActions(context);
	const open: Record<WidgetType, boolean> = {
		recent: seesContent,
		attention: seesContent || seesAssets,
		unfinished: seesContent,
		live: seesContent,
		submissions: canSubmissions(access, 'view'),
		seo: seesContent || seesAssets,
		git: canSection(access, 'git', 'view'),
		updates: canSection(access, 'utilities', 'view'),
		actions: create.length > 0 || mayUpload || mayClearCache,
		entries: seesContent,
		published: seesContent,
		assets: seesAssets,
		outdated: seesContent,
		drafts: seesContent,
		breakdown: seesContent,
	};
	return widgetTypes.filter((type) => open[type]);
}

/** Undefined: what the widget is set to is not there for the person. */
async function readWidget(context: Context, type: WidgetType, query: URLSearchParams) {
	switch (type) {
		case 'entries': {
			const rows = await collectEntries(context, {});
			const since = new Date(Date.now() - WEEK * DAY).toISOString();
			const changed = rows.filter(({ updated }) => updated >= since).length;
			return {
				total: rows.length,
				note: rows.length === 0 ? 'No entries yet' : `${changed} updated this week`,
				isProblem: false,
				groups: [{ label: 'By collection', rows: byCollection(rows, {}) }],
			} satisfies StatData;
		}
		case 'published': {
			const rows = await collectEntries(context, { status: 'live' });
			return {
				total: rows.length,
				note: 'Live entries',
				isProblem: false,
				groups: [{ label: 'By collection', rows: byCollection(rows, { status: 'live' }) }],
			} satisfies StatData;
		}
		case 'drafts': {
			const drafts = await collectEntries(context, { status: 'draft' });
			const waiting = await collectEntries(context, { status: 'awaiting-review' });
			return {
				total: drafts.length,
				note: `${waiting.length || 'None'} awaiting your review`,
				tone: waiting.length > 0 ? 'warning' : undefined,
				isProblem: waiting.length > 0 && drafts.length > 0,
				groups: [
					{ label: 'By collection', rows: byCollection(drafts, { status: 'draft' }) },
					{
						label: 'Awaiting your review',
						rows: byCollection(waiting, { status: 'awaiting-review' }),
					},
				],
			} satisfies StatData;
		}
		case 'outdated': {
			const status = 'outdated';
			const rows = await collectEntries(context, { status });
			const languages = countBy(rows, ({ locale }) => locale);
			const tone = rows.length === 0 ? undefined : rows.length < 5 ? 'warning' : 'danger';
			return {
				total: rows.length,
				note:
					[...languages].map(([locale, { length }]) => `${locale} ${length}`).join(' · ') ||
					'All up to date',
				tone,
				isProblem: rows.length > 0,
				groups: [
					{
						label: 'By language',
						rows: [...languages].map(([locale, { length }]) => ({
							label: languageName(locale),
							count: length,
							href: linkTo({ status, locale }),
						})),
					},
					{ label: 'By collection', rows: byCollection(rows, { status }) },
				],
			} satisfies StatData;
		}
		case 'assets': {
			const containers = await countAssets(context);
			const sum = (of: 'all' | 'missing') => containers.reduce((total, one) => total + one[of], 0);
			const missing = sum('missing');
			const link = (handle: string) => `/admin/assets?container=${encodeURIComponent(handle)}`;
			return {
				total: sum('all'),
				note:
					missing > 0
						? `${missing} missing alt`
						: sum('all') > 0
							? 'None missing alt'
							: 'No files yet',
				tone: missing > 0 ? 'danger' : undefined,
				isProblem: false,
				groups: [
					{
						label: 'By container',
						rows: containers.map(({ handle, title, all }) => ({
							label: title,
							count: all,
							href: link(handle),
						})),
					},
					{ label: 'Missing alt', rows: withoutAlt(containers, (title) => title) },
				],
			} satisfies StatData;
		}
		case 'breakdown': {
			const rows = byCollection(await collectEntries(context, {}), {});
			return { rows } satisfies CountsData;
		}
		case 'attention': {
			const [outdated, waiting] = await Promise.all(
				(['outdated', 'awaiting-review'] as const).map((status) =>
					collectEntries(context, { status }),
				),
			);
			const rows: CountLink[] = [
				countOf('Outdated translations', outdated!, 'outdated', 'danger'),
				countOf('Awaiting your review', waiting!, 'awaiting-review', 'warning'),
				...(await seoWarnings(context)),
			];
			return { rows: rows.filter(({ count }) => count > 0) } satisfies CountsData;
		}
		case 'seo': {
			const rows = await seoWarnings(context);
			return { rows: rows.filter(({ count }) => count > 0) } satisfies CountsData;
		}
		case 'recent': {
			const collection = query.get('collection') || undefined;
			const isKnown = (await visibleCollections(context)).some((one) => one.handle === collection);
			if (collection && !isKnown) return undefined;
			const author = query.has('mine') ? ME : undefined;
			return { rows: latest(await collectEntries(context, { collection, author })) };
		}
		case 'unfinished':
			return {
				rows: latest(await collectEntries(context, { status: 'unfinished', author: ME })),
			} satisfies EntriesData;
		case 'live':
			return readLive(context);
		case 'submissions':
			return readSubmissions(context, query.get('form') || undefined);
		case 'updates':
			return { version: cmsVersion, ...(await context.updates()) } satisfies UpdatesData;
		case 'actions':
			return readActions(context);
		case 'git':
			// The section Git answers it, so both show the same.
			return undefined;
	}
}

const latest = (rows: AllRow[]) =>
	rows.toSorted((a, b) => b.updated.localeCompare(a.updated)).slice(0, SHOWN);

function linkTo(filters: AllFilters): string {
	const given = Object.entries(filters).filter(([, value]) => value) as [string, string][];
	return `/admin/entries?${new URLSearchParams(given)}`;
}
function countBy<T>(rows: readonly T[], nameOf: (row: T) => string): Map<string, T[]> {
	const found = new Map<string, T[]>();
	for (const row of rows) found.set(nameOf(row), [...(found.get(nameOf(row)) ?? []), row]);
	return found;
}
const byCollection = (rows: readonly AllRow[], filters: AllFilters): CountLink[] =>
	[...countBy(rows, ({ collection }) => collection)].map(([collection, found]) => ({
		label: found[0]!.collectionTitle,
		count: found.length,
		href: linkTo({ ...filters, collection }),
	}));
const countOf = (
	label: string,
	rows: readonly AllRow[],
	status: AllFilters['status'],
	tone: Tone,
): CountLink => ({ label, count: rows.length, href: linkTo({ status }), tone });

interface ContainerCount {
	handle: string;
	title: string;
	all: number;
	missing: number;
}
async function countAssets({ project, access }: Context): Promise<ContainerCount[]> {
	if (!canSection(access, 'assets', 'view')) return [];
	const origin = originOf(project);
	const counts: ContainerCount[] = [];
	for (const container of await listContainers(project.root)) {
		const { assets } = await readLibrary(project.root, container);
		counts.push({
			handle: container.handle,
			title: container.title,
			all: assets.length,
			missing: assets.filter((asset) => lacksAlt(asset, origin)).length,
		});
	}
	return counts;
}
/** The library shows one container at a time, so each has a line of its own. */
const withoutAlt = (
	containers: readonly ContainerCount[],
	label: (title: string) => string,
): CountLink[] =>
	containers
		.filter(({ missing }) => missing > 0)
		.map(({ handle, title, missing }) => ({
			label: label(title),
			count: missing,
			href: `/admin/assets?container=${encodeURIComponent(handle)}&missing=alt`,
			tone: 'danger',
		}));

async function seoWarnings(context: Context): Promise<CountLink[]> {
	const containers = await countAssets(context);
	const text = 'Images without alt';
	const isOne = containers.filter(({ missing }) => missing > 0).length === 1;
	return [
		...withoutAlt(containers, (title) => (isOne ? text : `${text} · ${title}`)),
		countOf(
			'Missing descriptions',
			await collectEntries(context, { status: 'no-description' }),
			'no-description',
			'warning',
		),
		countOf(
			'Duplicate titles',
			await collectEntries(context, { status: 'duplicate-title' }),
			'duplicate-title',
			'warning',
		),
	];
}

/** Others who have an entry open that the person may see too. */
async function readLive({ project, access, auth, userId }: Context): Promise<LiveData> {
	const rows = new Map<string, LiveData['rows'][number]>();
	for (const { client, ref } of auth.copies.everyone()) {
		const { collection, key, locale } = ref;
		if (client.user.id === userId || !can(access, 'view', collection, locale)) continue;
		const id = `${client.user.id} ${collection}/${key}.${locale}`;
		if (rows.has(id)) continue;
		const entry = await loadEntry(project.root, ref, readOrSkip);
		if (!entry) continue;
		rows.set(id, {
			id,
			name: client.user.name,
			title: titleOf(entry),
			view: client.look.view,
			href: `/admin/${adminPath(collection, key)}?locale=${locale}`,
		});
	}
	return { rows: [...rows.values()] };
}

/** By the same days as the period in the list of submissions. */
async function readSubmissions(
	{ project, auth }: Context,
	wanted: string | undefined,
): Promise<SubmissionsData | undefined> {
	const { root } = project;
	const all = await listForms(root);
	const chosen = wanted ? all.filter(({ handle }) => handle === wanted) : all;
	if (wanted && chosen.length === 0) return undefined;
	const { timeZone } = await findDates(root);
	const since = startOfPeriod(WEEK, timeZone);
	const before = startOfPeriod(2 * WEEK, timeZone);
	let previous = 0;
	const forms = chosen
		.map(({ id, handle, title }) => {
			const times = auth.submissions.list(id).map(({ submitted }) => submitted);
			previous += times.filter((time) => time >= before && time < since).length;
			const days = times.filter((time) => time >= since).map((time) => dayOf(time, timeZone));
			return { handle, title, days };
		})
		.sort((a, b) => b.days.length - a.days.length);
	return {
		total: forms.reduce((sum, { days }) => sum + days.length, 0),
		previous,
		forms: forms.map(({ handle, title, days }) => ({ handle, title, total: days.length })),
		days: lastDays(WEEK, timeZone).map((date) => {
			const day = date.toString();
			return { day, counts: forms.map(({ days }) => days.filter((one) => one === day).length) };
		}),
	};
}

/** Also for the search of the admin. */
export async function readActions(
	context: Pick<Viewer, 'project' | 'access'>,
): Promise<ActionsData> {
	const { project, access } = context;
	const create = (await visibleCollections(context)).flatMap(({ handle, title, route }) => {
		const locale = project.config.sites.find((site) => can(access, 'create', handle, site.locale));
		return locale ? [{ collection: handle, title, locale: locale.locale, route }] : [];
	});
	return {
		create: create.sort((a, b) => Number(a.collection !== PAGES) - Number(b.collection !== PAGES)),
		mayUpload: canSection(access, 'assets', 'manage'),
		mayClearCache: canSection(access, 'utilities', 'manage'),
	};
}
