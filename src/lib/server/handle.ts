import type { Handle } from '@sveltejs/kit/hooks';
import { CLOSED } from '../indexing.ts';
import { type Auth } from './access/auth.ts';
import { isDemoMode, isReading, refuseInDemo } from './demo-mode/demo-mode.ts';
import type { Project } from './content/entry-types.ts';
import type { Mailer } from './access/mail.ts';
import { isPublicAsset } from './assets/public-assets.ts';
import type { GitSettings } from './git/git.ts';
import { isIndexingLocked } from './seo/site-index.ts';
import { onHost, siteOfHost } from './settings/request-site.ts';
import { refreshSites } from './settings/site-changes.ts';
import { createUpdates } from './utilities/updates.ts';
import { adminPage, isAdminPath } from './admin-page.ts';
import { answerApi } from './api-router.ts';
import { withSafeHeaders } from './access/security-headers.ts';
import { createSiteResponder } from './visit.ts';

export { loadAdmin, returnPath, type AdminData, type SignedInData } from './admin-page.ts';

/** Undefined for an address such as `/%ff`, which is not text. */
function decoded(pathname: string): string | undefined {
	try {
		return decodeURI(pathname);
	} catch {
		return undefined;
	}
}

/** `getMailer` is asked after `getAuth`. Undefined: the site sends no email. */
export function createHandle(
	getAuth: () => Promise<Auth>,
	project: Project,
	getMailer: () => Mailer | undefined = () => undefined,
	git: GitSettings | undefined = undefined,
): Handle {
	const updates = createUpdates(project.root);
	const site = createSiteResponder(getAuth, project, getMailer);
	const respond: Handle = async ({ event, resolve }) => {
		// Routes match the decoded path, so `/%61dmin` is the admin too.
		const pathname = decoded(event.url.pathname);
		if (pathname === undefined) return new Response('Malformed address', { status: 400 });
		const isAsset = isPublicAsset(pathname);
		const isAdmin = isAdminPath(pathname) || isAdminPath(event.route.id ?? '');
		// Sessions and links in emails are of the main domain, so people must not sign in elsewhere.
		if (isAdmin && siteOfHost(project.config)) return new Response('Not found', { status: 404 });
		if (isAsset || !isAdmin) return site(event, resolve, pathname, isAsset);

		const auth = await getAuth();
		if (pathname.startsWith('/admin/api/')) {
			return answerApi({ event, auth, project, pathname, mailer: getMailer(), git, updates });
		}
		if (isDemoMode() && !isReading(event.request.method)) return refuseInDemo();
		return adminPage(event, resolve, auth, project, pathname);
	};
	return async (input) => {
		await refreshSites(project);
		const isApi = decoded(input.event.url.pathname)?.startsWith('/admin/api/') ?? false;
		const answer = await onHost(input.event.request, () => respond(input));
		const response = withSafeHeaders(answer, { isApi });
		// Also for files and for pages that the site makes without the CMS.
		if (isIndexingLocked()) response.headers.set('x-robots-tag', CLOSED);
		return response;
	};
}
