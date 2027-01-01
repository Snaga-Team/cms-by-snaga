import { redirect, type RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { DEFAULT_DATES } from '../dates.ts';
import { readAccess, visibleSections, type Section } from './access/access.ts';
import { type Auth } from './access/auth.ts';
import type { User } from './access/access-types.ts';
import { demoLink, isDemoMode } from './demo-mode/demo-mode.ts';
import { adminPolicy } from './access/security-headers.ts';
import { findBranding, type Branding } from './settings/branding.ts';
import type { SnagaConfig } from '../index.ts';
import type { Project } from './content/entry-types.ts';
import { maySeeStyles } from './styles/styles-api.ts';
import { maySeeComponents } from './visual/demos.ts';
import { homeOf, hostOf } from '../sites.ts';
import { SSO_PAGE, type SsoView } from './access/sso.ts';
import { type Preferences, type SavedPreferences } from './utilities/preferences.ts';

const THEME_COOKIE = 'snaga-theme';
const SIDEBAR_COOKIE = 'snaga-sidebar';
const OPEN_PAGES = new Set([
	'/admin/invite',
	'/admin/forgot-password',
	'/admin/reset-password',
	'/admin/shared',
]);

/**
 * These are no sections of a role. Theme belongs to those who see shared styles, and Components to
 * those who see something made of them.
 */
export type AdminSection = Section | 'theme' | 'components';

export interface AdminData extends Omit<Branding, 'name'> {
	/** Name of the project from Settings. */
	siteName: string;
	/** The site can send email, so a forgotten password can be reset. */
	sendsEmail: boolean;
	/** Undefined: no single sign-on. */
	sso: SsoView | undefined;
	/** Path after `/admin/`. */
	path: string;
	/** Undefined on the screens before sign-in. */
	user: User | undefined;
	/** Sections the user may open, besides Dashboard. */
	sections: AdminSection[];
	/** Where to go after sign-in. */
	returnTo: string;
	/** Domains of the site when there are several, with the languages on them. */
	domains: { href: string; host: string; locales: string[] }[];
	theme: Preferences['theme'];
	/** Pointers of other people are shown on the canvas. */
	cursors: boolean;
	sidebarCollapsed: boolean;
	/** Undefined: an ordinary site, not a public demo. */
	demo: { href: string | undefined } | undefined;
}

export type SignedInData = AdminData & { user: User };

/** The site owns `App.Locals`, so the package reads its own key without declaring it. */
const locals = (event: RequestEvent) =>
	event.locals as {
		snagaUser?: User;
		snagaSections?: AdminSection[];
		snagaBranding?: Branding;
		snagaPreferences?: SavedPreferences | undefined;
	};

/** Only a page inside the admin. Anything else could send a new session to another site. */
export function returnPath(next: string | null): string {
	if (!next) return '/admin';
	const base = 'http://localhost';
	const url = URL.parse(next, base);
	if (url?.origin !== base || !isAdminPath(url.pathname)) return '/admin';
	return url.pathname + url.search;
}

export const isAdminPath = (pathname: string) =>
	pathname === '/admin' || pathname.startsWith('/admin/');

/** A screen of the admin: who may see it, and what has to be set before the first paint. */
export async function adminPage(
	event: RequestEvent,
	resolve: Parameters<Handle>[0]['resolve'],
	auth: Auth,
	project: Project,
	pathname: string,
): Promise<Response> {
	const session = await auth.getSession(event.request.headers);
	const isSetup = pathname === '/admin/setup';
	const isLogin = pathname === '/admin/login' || pathname === SSO_PAGE;
	// Open to everyone. The pages themselves know nothing: a link is checked by the API.
	const isOpen = OPEN_PAGES.has(pathname);
	// The guest of a demo has no way in and needs none.
	if (isDemoMode() && (isSetup || isLogin || isOpen)) redirect(303, '/admin');
	if (auth.needsSetup()) {
		if (!isSetup) redirect(303, '/admin/setup');
	} else if (!session) {
		const next = event.url.pathname + event.url.search;
		if (isSetup) redirect(303, '/admin/login');
		if (!isLogin && !isOpen) redirect(303, `/admin/login?next=${encodeURIComponent(next)}`);
	} else if (isSetup || isLogin) {
		redirect(303, returnPath(event.url.searchParams.get('next')));
	}

	locals(event).snagaBranding = await findBranding(project);
	if (session) {
		locals(event).snagaUser = session.user;
		const access = await readAccess(project.root, session.user);
		locals(event).snagaSections = [
			...visibleSections(access),
			...((await maySeeStyles(project, access)) ? (['theme'] as const) : []),
			...((await maySeeComponents(project, access)) ? (['components'] as const) : []),
		];
	}
	// A visitor of a demo has the theme only in a cookie.
	const preferences = isDemoMode() ? undefined : session && auth.preferences.of(session.user.id);
	locals(event).snagaPreferences = preferences;
	const theme = preferences?.theme ?? readTheme(event);
	const answer = await resolve(event, {
		// Set before the first paint: the admin has no SSR and its CSS arrives later.
		transformPageChunk: ({ html }) =>
			html
				.replace('<html', theme === 'system' ? '<html' : `<html data-theme="${theme}"`)
				.replace(
					'<head>',
					`<head><meta name="color-scheme" content="${theme === 'system' ? 'light dark' : theme}">`,
				),
	});
	const isPage = answer.headers.get('content-type')?.startsWith('text/html');
	const html = isPage ? await answer.text() : undefined;
	const response = new Response(html ?? answer.body, answer);
	for (const cookie of session?.setCookie ?? []) response.headers.append('set-cookie', cookie);
	response.headers.set('cache-control', 'no-store');
	if (html !== undefined) response.headers.set('content-security-policy', adminPolicy(html));
	response.headers.set('referrer-policy', 'same-origin');
	return response;
}

function readTheme({ cookies }: RequestEvent): AdminData['theme'] {
	const value = cookies.get(THEME_COOKIE);
	return value === 'light' || value === 'dark' ? value : 'system';
}

function domainsOf({ sites }: Pick<SnagaConfig, 'sites'>, origin: string): AdminData['domains'] {
	const own = sites.filter(({ domain }) => domain);
	if (own.length === 0) return [];
	const others = sites.filter(({ domain }) => !domain).map(({ locale }) => locale);
	return [
		{ href: homeOf(sites[0]!), host: hostOf(origin), locales: others },
		...own.map((site) => ({
			href: homeOf(site),
			host: hostOf(site.domain!),
			locales: [site.locale],
		})),
	];
}

export function loadAdmin(
	event: RequestEvent,
	config: Pick<SnagaConfig, 'name' | 'sites'>,
	sendsEmail = false,
	sso?: SsoView,
): AdminData {
	const { name, dates, logo, accent } = locals(event).snagaBranding ?? {
		name: config.name,
		dates: DEFAULT_DATES,
		logo: undefined,
		accent: undefined,
	};
	return {
		siteName: name,
		dates,
		logo,
		accent,
		sendsEmail,
		sso,
		path: event.url.pathname.replace(/^\/admin\/?/, ''),
		user: locals(event).snagaUser,
		sections: locals(event).snagaSections ?? [],
		returnTo: returnPath(event.url.searchParams.get('next')),
		// Who has not signed in needs none.
		domains: locals(event).snagaUser ? domainsOf(config, event.url.origin) : [],
		theme: locals(event).snagaPreferences?.theme ?? readTheme(event),
		cursors: locals(event).snagaPreferences?.cursors ?? true,
		sidebarCollapsed: event.cookies.get(SIDEBAR_COOKIE) === 'collapsed',
		demo: isDemoMode() ? { href: demoLink() } : undefined,
	};
}
