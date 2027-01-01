import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { integrationsSchema, scriptsSchema, TEST_LOADER } from '../../scripts.ts';
import { siteSchema } from '../../sites.ts';
import { can, canSection, canSettings } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { toRow } from '../assets/asset-answers.ts';
import { findAssets } from '../assets/assets.ts';
import { assetIdsIn } from '../blueprints/references-in.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import type { Project } from '../content/entry-types.ts';
import { describeNote, isOver } from '../content/deleted-folders.ts';
import { FileChangedError, inWriteQueue, writeAll } from '../storage/files.ts';
import {
	accentSchema,
	datesOf,
	formatSchema,
	logoSchema,
	nameSchema,
	readSettings,
	serializeSettings,
	settingsPath,
	zoneSchema,
	type ProjectSettings,
} from './project-settings.ts';
import { apiError, diskError, forbidden, notFound, readBody } from '../responses.ts';
import { updateSearch } from '../search/site-search.ts';
import { listCollections } from '../storage/collections.ts';
import { listLivePages, movedSchema } from '../seo/redirects.ts';
import { choicesOf } from '../seo/seo-api.ts';
import type { PageChoice } from '../seo/seo-types.ts';
import { imageErrors } from '../seo/seo-changes.ts';
import { environmentNow, readScripts, scriptsPath, serializeScripts } from './site-scripts.ts';
import { eraseSite, saveSites, SitesReviewError } from './site-changes.ts';
import type { SettingsView } from './settings-types.ts';

const bodySchema = z.strictObject({
	changes: z
		.strictObject({
			name: nameSchema,
			time_zone: zoneSchema,
			date_format: formatSchema,
			logo: logoSchema,
			accent: accentSchema.nullable(),
			// What is wrong with the list is said by language, see `siteProblems`.
			sites: z
				.array(siteSchema.extend({ domain: z.string().max(260).optional() }))
				.min(1)
				.max(200),
			integrations: integrationsSchema,
			search: z.array(z.string()).max(1000),
			scripts: scriptsSchema,
		})
		.partial(),
	version: z.string().optional(),
	scriptsVersion: z.string().optional(),
	/** Of the review of the languages. */
	seen: z.string().optional(),
	redirect: movedSchema,
});
const eraseSchema = z.strictObject({ version: z.string().optional() });

const zones = () => ['UTC', ...Intl.supportedValuesOf('timeZone').filter((zone) => zone !== 'UTC')];

/** Live entries, each once: a script is on a page in all languages. */
async function listPages(project: Project): Promise<PageChoice[]> {
	const found = new Map<string, PageChoice>();
	const origin = project.config.sites[0]!.locale;
	for (const { ref, address, title } of await listLivePages(project)) {
		if (!('entry' in ref)) continue;
		const { entry, locale } = ref;
		if (locale === origin || !found.has(entry)) found.set(entry, { entry, address, title });
	}
	return [...found.values()];
}

/** Collections with pages that the person may see in some language. */
async function listSearchable({ root, config }: Project, access: Access) {
	return (await listCollections(root))
		.filter(({ route }) => route !== undefined)
		.filter(({ handle }) => config.sites.some(({ locale }) => can(access, 'view', handle, locale)))
		.map(({ handle, title }) => ({ handle, title }));
}

/** Answers `/admin/api/settings`, `/admin/api/settings/pages` and `/admin/api/settings/deleted-sites/<locale>`. The session is already checked, the rights are not. */
/**
 * A page of its own, not `srcdoc`: that one would take over the policy of the admin, which stops
 * scripts of people. `sandbox` keeps it closed also when somebody opens the address by itself.
 */
const testHeaders = {
	'content-type': 'text/html; charset=utf-8',
	'content-security-policy': "sandbox allow-scripts; frame-ancestors 'self'",
	'referrer-policy': 'no-referrer',
};

export async function handleSettingsApi({
	project,
	access,
	userId,
	request,
	path,
}: Pick<ApiContext, 'project' | 'access' | 'userId' | 'request' | 'path'>): Promise<Response> {
	const primary = new URL(request.url).origin;
	const [, erased] = /^settings\/deleted-sites\/([a-zA-Z-]+)$/.exec(path) ?? [];
	if (!canSection(access, 'settings', 'view')) return notFound();
	if (path === 'settings/pages' && request.method === 'GET' && canSettings(access, 'scripts')) {
		return json(choicesOf(await listPages(project), new URL(request.url).searchParams));
	}
	if (
		path === 'settings/script-test' &&
		request.method === 'GET' &&
		canSettings(access, 'scripts')
	) {
		return new Response(TEST_LOADER, { headers: testHeaders });
	}
	if (!(path === 'settings' || erased)) return notFound();
	const read = () => show(project, access, primary);
	if (request.method === 'GET' && !erased) return json(await read());
	if (request.method !== (erased ? 'DELETE' : 'PUT')) return notFound();
	const mayEdit = canSection(access, 'settings', 'manage');
	const mayIntegrate = canSettings(access, 'integrations');
	const mayScript = canSettings(access, 'scripts');
	if (erased ? !mayEdit : !(mayEdit || mayIntegrate || mayScript)) return forbidden();
	if (erased) {
		const body = await readBody(request, eraseSchema);
		if (body.response) return body.response;
		return answer(async () => {
			const isDone = await eraseSite(project, erased, body.data.version);
			return isDone ? json(await read()) : notFound();
		}, read);
	}
	// All tabs are checked at once: a mistake on one of them stops the others too.
	const body = await readBody(request, bodySchema);
	if (body.response) return body.response;
	const { integrations, scripts, ...others } = body.data.changes;
	if (
		(integrations && !mayIntegrate) ||
		(scripts && !mayScript) ||
		(Object.keys(others).length > 0 && !mayEdit)
	) {
		return forbidden();
	}
	return answer(async () => {
		await save(project, access, userId, primary, body.data);
		// So that the first visitor does not have to wait. The person does not wait either.
		if (others.search) void updateSearch(project);
		return json(await read());
	}, read);
}

async function answer(
	act: () => Promise<Response>,
	read: () => Promise<SettingsView>,
): Promise<Response> {
	try {
		return await act();
	} catch (error) {
		if (error instanceof SitesReviewError) {
			return apiError(409, 'review-needed', error.message, { review: error.review });
		}
		if (error instanceof FileChangedError) {
			const current = await read();
			return apiError(409, 'changed', 'Someone else changed the settings', { current });
		}
		if (error instanceof InvalidFieldsError) {
			return apiError(422, 'invalid', error.errors[0]!.message, { errors: error.errors });
		}
		return diskError(error);
	}
}

async function show(project: Project, access: Access, primary: string): Promise<SettingsView> {
	const { root, config } = project;
	const { data, version } = await readSettings(root);
	const mayScript = canSettings(access, 'scripts');
	const code = mayScript ? await readScripts(root) : undefined;
	const chosen = new Set(code?.scripts.flatMap(({ pages }) => pages));
	const { timeZone, format } = datesOf(data);
	const logo = (data.logo ?? []).map(({ asset }) => ({ asset }));
	const files = await findAssets(root, assetIdsIn(logo));
	const searchable = await listSearchable(project, access);
	const searched = new Set(data.search?.collections);
	return {
		version,
		scriptsVersion: code?.version,
		values: {
			name: data.name ?? config.name,
			time_zone: timeZone,
			date_format: format,
			logo,
			accent: data.accent ?? null,
			sites: config.sites,
			integrations: data.integrations ?? [],
			search: searchable.map(({ handle }) => handle).filter((handle) => searched.has(handle)),
			scripts: code?.scripts ?? [],
		},
		files: [...files.values()].map(toRow),
		zones: zones(),
		primary,
		deleted: (data.deleted_sites ?? [])
			.filter(({ deleted }) => !isOver(deleted, Date.now()))
			.map(({ deleted, by, ...site }) => ({
				...site,
				expires: describeNote({ deleted, by }).expires,
			})),
		mayEdit: canSection(access, 'settings', 'manage'),
		mayIntegrate: canSettings(access, 'integrations'),
		mayScript,
		consent: config.consent,
		environment: environmentNow(),
		collections: mayScript
			? (await listCollections(root)).map(({ handle, title }) => ({ handle, title }))
			: [],
		pages:
			chosen.size > 0 ? (await listPages(project)).filter(({ entry }) => chosen.has(entry!)) : [],
		searchable,
		seesLibrary: canSection(access, 'assets', 'view'),
	};
}

/** What the person cannot see stays as it is, and nothing tells them about it. */
async function chooseSearch(
	project: Project,
	access: Access,
	chosen: readonly string[],
	{ search }: ProjectSettings,
) {
	const seen = new Set((await listSearchable(project, access)).map(({ handle }) => handle));
	if (chosen.some((handle) => !seen.has(handle))) {
		const message = 'A chosen collection is not there any more';
		throw new InvalidFieldsError([{ handle: 'search', message }]);
	}
	const others = (search?.collections ?? []).filter((handle) => !seen.has(handle));
	return { ...search, collections: [...new Set([...others, ...chosen])] };
}

const save = (
	project: Project,
	access: Access,
	by: string,
	primary: string,
	{ changes, version, scriptsVersion, seen, redirect }: z.infer<typeof bodySchema>,
) =>
	inWriteQueue(async () => {
		const { root } = project;
		const { data, version: now } = await readSettings(root);
		if (now !== version) throw new FileChangedError('The settings changed');
		const errors = await imageErrors({ root }, 'logo', changes.logo, data.logo);
		if (errors.length > 0) throw new InvalidFieldsError(errors);
		const { accent = data.accent, sites, scripts, search, ...rest } = changes;
		const isScriptsOnly = Object.keys(changes).every((name) => name === 'scripts');
		const next = {
			...data,
			...rest,
			...(search && { search: await chooseSearch(project, access, search, data) }),
			accent: accent ?? undefined,
		};
		const write = (settings: ProjectSettings) =>
			writeAll([
				...(isScriptsOnly
					? []
					: [{ path: settingsPath(root), version, text: serializeSettings(settings) }]),
				...(scripts
					? [{ path: scriptsPath(root), version: scriptsVersion, text: serializeScripts(scripts) }]
					: []),
			]);
		if (!sites) return write(next);
		await saveSites(project, { sites, primary, access, by, seen, redirect }, next, write);
	});
