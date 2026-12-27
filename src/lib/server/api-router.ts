import { isHttpError, isRedirect, json, type RequestEvent } from '@sveltejs/kit';
import { readAccess } from './access/access.ts';
import { handleAllEntriesApi } from './dashboard/all-entries.ts';
import { setupSchema } from './access/accounts.ts';
import { AUTH_PATH } from './access/auth-settings.ts';
import type { Auth } from './access/auth.ts';
import {
	DEMO_BODY,
	DEMO_OPENED,
	DEMO_REQUESTS,
	demoAnswerTo,
	isDemoMode,
	isLiveEntry,
	refuseInDemo,
} from './demo-mode/demo-mode.ts';
import { createLimit } from './forms/public-forms.ts';
import { refuseStream } from './visual/copy-api.ts';
import { handleAssetsApi, isUpload } from './assets/assets-api.ts';
import { handleBlueprintsApi } from './blueprints/blueprints-api.ts';
import { handleContentApi } from './content/content-api.ts';
import { handleEntryChoicesApi } from './content/entry-choices-api.ts';
import { handleDashboardApi } from './dashboard/dashboard-api.ts';
import type { Project } from './content/entry-files.ts';
import type { Mailer } from './access/mail.ts';
import { handleFormsApi } from './forms/forms-api.ts';
import { handleGitApi } from './git/git-api.ts';
import type { GitSettings } from './git/git.ts';
import { GLOBALS_API, handleSetsApi } from './globals/globals-api.ts';
import { MENUS_API } from './navigation/menus-api.ts';
import { handleGroupsApi } from './access/groups-api.ts';
import { handleNotificationsApi } from './content/notifications-api.ts';
import { z } from 'zod';
import { apiError, diskError, limitBody, notFound, readBody } from './responses.ts';
import { DiskError } from './assets/s3.ts';
import { InvalidFileError, logBrokenFile } from './storage/files.ts';
import { RedirectsNotSavedError } from './seo/redirects.ts';
import { handleRolesApi } from './access/roles-api.ts';
import { handleAddressesApi, handleSeoApi } from './seo/seo-api.ts';
import { handleSharedApi } from './visual/share-api.ts';
import { handleSearchApi } from './search/search-api.ts';
import { handleSettingsApi } from './settings/settings-api.ts';
import { handleSignInApi } from './access/sign-in-api.ts';
import {
	handleLayoutsApi,
	handleSourcesApi,
	SECTIONS_API,
	TEMPLATES_API,
} from './templates/templates-api.ts';
import { handleComponentsApi } from './visual/demos-api.ts';
import { handleStylesApi } from './styles/styles-api.ts';
import { handleTaxonomiesApi } from './taxonomies/taxonomies-api.ts';
import { handleInviteApi, handleProfileApi, handleUsersApi } from './access/users-api.ts';
import { handlePreferencesApi } from './utilities/preferences.ts';
import { type Updates } from './utilities/updates.ts';
import { handleUtilitiesApi } from './utilities/utilities-api.ts';
import { describeError, errorLog, note } from './log.ts';
import type { ApiContext } from './api-context.ts';
import { returnPath } from './admin-page.ts';
import { clientAddress } from './settings/request-site.ts';

const logError = errorLog('Server');

const ssoSchema = z.strictObject({ next: z.string() });
/** Of a request that is not an upload. */
const MAX_BODY = 512 * 1024;
const demoLimit = createLimit();

type ApiHandler = (context: ApiContext) => Promise<Response>;

const templates: ApiHandler = (context) => handleLayoutsApi(TEMPLATES_API, context);
const sections: ApiHandler = (context) => handleLayoutsApi(SECTIONS_API, context);

/** Paths that have a handler of their own, looked up before the area. */
const PATHS = new Map<string, ApiHandler>([
	['addresses', handleAddressesApi],
	['entries/choices', handleEntryChoicesApi],
	['profile', handleProfileApi],
	['profile/preferences', handlePreferencesApi],
]);

/**
 * First segment of the path → handler. What is not here is content. A `Map`, so that a name
 * such as `constructor` finds nothing.
 */
const AREAS = new Map<string, ApiHandler>([
	['roles', handleRolesApi],
	['utilities', handleUtilitiesApi],
	['groups', handleGroupsApi],
	['settings', handleSettingsApi],
	['seo', handleSeoApi],
	['users', handleUsersApi],
	// The rest of the profile is how the person signs in.
	['profile', handleSignInApi],
	['notifications', handleNotificationsApi],
	['assets', handleAssetsApi],
	['git', handleGitApi],
	['taxonomies', handleTaxonomiesApi],
	['blueprints', handleBlueprintsApi],
	['styles', handleStylesApi],
	['components', handleComponentsApi],
	['forms', handleFormsApi],
	['templates', templates],
	['sections', sections],
	['sources', handleSourcesApi],
	['globals', (context) => handleSetsApi(GLOBALS_API, context)],
	['navigation', (context) => handleSetsApi(MENUS_API, context)],
	['dashboard', handleDashboardApi],
	['entries', handleAllEntriesApi],
	['search', handleSearchApi],
]);

async function handleApi(
	event: RequestEvent,
	auth: Auth,
	project: Project,
	pathname: string,
	mailer: Mailer | undefined,
	git: GitSettings | undefined,
	updates: Updates,
): Promise<Response> {
	const { url } = event;
	let { request } = event;
	const changes = request.method !== 'GET' && request.method !== 'HEAD';
	const path = pathname.slice('/admin/api/'.length);
	const isDemo = isDemoMode();
	if (isDemo) {
		// Before everything else: sign-in and invitations are answered without a session.
		const decision = demoAnswerTo(request.method, path);
		if (decision === 'closed') return refuseInDemo();
		if (decision === 'hidden') return notFound();
		if (changes && !demoLimit('demo', clientAddress(event), DEMO_REQUESTS)) {
			return apiError(429, 'limited', 'Too many requests. Try again in a minute.');
		}
		if (isLiveEntry(path) && !demoLimit('live', clientAddress(event), DEMO_OPENED)) {
			return refuseStream('Too many pages were opened. Reload this one in a minute.');
		}
	}
	if (changes && request.headers.get('origin') !== url.origin) {
		return apiError(403, 'cross-site', 'Cross-site requests are not allowed');
	}
	// The limit of the server has to let files through, so the rest is limited here.
	if (changes && !isUpload(request.method, path)) {
		const limited = await limitBody(request, isDemo ? DEMO_BODY : MAX_BODY);
		if (!limited) return apiError(413, 'too-large', 'The request is too large');
		request = limited;
	}

	if (pathname.startsWith(`${AUTH_PATH}/`)) {
		const response = await auth.respond(request, pathname, clientAddress(event));
		return response ?? notFound();
	}
	if (pathname === '/admin/api/setup' && request.method === 'POST' && auth.needsSetup()) {
		const body = await readBody(request, setupSchema);
		if (body.response) return body.response;
		const { code, ...account } = body.data;
		if (!auth.isSetupCode(code)) {
			const message = 'This is not the code from the latest start of the server';
			return apiError(403, 'setup-code', message, { errors: [{ handle: 'code', message }] });
		}
		return (await auth.createFirstAdmin(account))
			? json({ created: true }, { status: 201 })
			: apiError(409, 'setup-done', 'An administrator already exists. Sign in instead.');
	}

	if (pathname === '/admin/api/sso' && request.method === 'POST') {
		const body = await readBody(request, ssoSchema);
		if (body.response) return body.response;
		const started = await auth.startSso(request, returnPath(body.data.next), clientAddress(event));
		if (!started) return apiError(502, 'sso-unavailable', 'The sign-in service does not answer');
		const response = json({ url: started.url });
		for (const cookie of started.setCookie) response.headers.append('set-cookie', cookie);
		return response;
	}

	const area = path.split('/')[0]!;
	if (area === 'invite') return handleInviteApi(project, auth, request, path);
	if (path === 'shared') return handleSharedApi(project, auth, request);

	const session = await auth.getSession(request.headers);
	if (!session) return apiError(401, 'signed-out', 'Sign in to continue');
	const context: ApiContext = {
		project,
		auth,
		access: await readAccess(project.root, session.user),
		session,
		userId: session.user.id,
		request,
		path,
		query: url.searchParams,
		mailer,
		git,
		updates,
		clientAddress: clientAddress(event),
		recheck: async () => {
			const now = await auth.getSession(request.headers, { extend: false });
			return now && readAccess(project.root, now.user);
		},
	};
	const handler = PATHS.get(path) ?? AREAS.get(area) ?? handleContentApi;
	const response = await handler(context);
	for (const cookie of session.setCookie) response.headers.append('set-cookie', cookie);
	return response;
}

/** Answers `/admin/api/`: errors become answers, and nothing of it is cached. */
export async function answerApi(
	event: RequestEvent,
	auth: Auth,
	project: Project,
	pathname: string,
	mailer: Mailer | undefined,
	git: GitSettings | undefined,
	updates: Updates,
): Promise<Response> {
	// Files are a part of entries too, so any answer can need another disk.
	const response = await handleApi(event, auth, project, pathname, mailer, git, updates).catch(
		(error: unknown) => {
			if (error instanceof DiskError) return diskError(error);
			if (error instanceof RedirectsNotSavedError) {
				logError(error);
				return apiError(
					500,
					'redirects',
					'The change is made, but redirects from the old addresses were not saved. Add them in SEO → Redirects.',
				);
			}
			if (error instanceof InvalidFileError) {
				logBrokenFile(error);
				// Its name can belong to an entry that is closed to this person.
				return apiError(
					500,
					'broken-file',
					'A file of the site cannot be read. Its name is in Utilities → Application logs.',
				);
			}
			// SvelteKit writes it to the output of the server.
			if (!isHttpError(error) && !isRedirect(error)) {
				note('error', 'Server', describeError(error));
			}
			throw error;
		},
	);
	if (!response.headers.has('cache-control')) response.headers.set('cache-control', 'no-store');
	return response;
}
