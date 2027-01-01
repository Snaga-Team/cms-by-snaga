import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import type { SnagaConfig } from '../index.ts';
import { createAuth, type Auth } from './access/auth.ts';
import { findBranding } from './settings/branding.ts';
import { createCleanup } from './cleanup.ts';
import {
	demoLink,
	ignoredServices,
	isDemoMode,
	readDemoPeople,
	requireDemoRole,
	withGuest,
} from './demo-mode/demo-mode.ts';
import { registerDeletedAssetsCleanup } from './assets/asset-changes.ts';
import { registerMovedAssetsCleanup } from './assets/asset-details.ts';
import { registerDeletedEntriesCleanup } from './content/deleted.ts';
import type { SiteComposition, SiteTheme } from '../site/composition.ts';
import { hasListPage, hasQuery } from './visual/list-pages.ts';
import { openComponents } from './visual/components.ts';
import { fontsCss } from './styles/site-fonts.ts';
import { openTheme, shownStyles, themeCss } from './styles/shared-styles.ts';
import { openDisks } from './assets/disks.ts';
import { findLiveEntries, type LiveEntry, type LiveValues } from './content/live-entries.ts';
import { readGitSettings } from './git/git.ts';
import { registerFormsCleanup } from './forms/forms.ts';
import { registerImportsCleanup } from './import/imports.ts';
import { registerWpImportsCleanup } from './import/wordpress/wordpress-imports.ts';
import { registerDeletedSetsCleanup } from './globals/global-changes.ts';
import { findGlobal, GLOBAL_SETS, type LiveGlobal } from './globals/globals.ts';
import { isPreview, previewedAt } from './visual/preview-request.ts';
import { createHandle, loadAdmin, type AdminData } from './handle.ts';
import { findMenu, MENUS_KIND, type SiteMenu, type SiteMenuItem } from './navigation/menus.ts';
import {
	findFiles,
	findImages,
	richTextOf,
	withPictures,
	type SiteFile,
	type SiteImage,
} from './assets/public-assets.ts';
import { findComposition, findLayout, findListPage } from './visual/public-composition.ts';
import {
	findTerm,
	findTermsIn,
	type SiteTerm,
	type SiteTermPage,
} from './taxonomies/public-terms.ts';
import { findForms, type SiteForm } from './forms/public-forms.ts';
import {
	findEntriesIn,
	findLink,
	findPeople,
	type SiteEntry,
	type SiteLink,
} from './content/public-relations.ts';
import { readSso, ssoView, type SsoSettings } from './access/sso.ts';
import { findMetadata, type SiteMetadata } from './seo/seo.ts';
import type { SeoSubject } from './seo/seo-owners.ts';
import { homeOf } from '../sites.ts';
import { addressHere, siteHere } from './settings/request-site.ts';
import { registerDeletedSitesCleanup, refreshSites } from './settings/site-changes.ts';
import { isIndexingLocked } from './seo/site-index.ts';
import type { SiteScripts } from '../scripts.ts';
import { findScripts } from './settings/site-scripts.ts';
import { SECTIONS_KIND, TEMPLATES_KIND } from './templates/templates.ts';
import { registerDeletedTaxonomiesCleanup } from './taxonomies/taxonomy-changes.ts';
import { cmsVersion } from './utilities/updates.ts';
import { withRole } from './access/users-api.ts';
import { passwordResetMail, readMailer, type Mailer } from './access/mail.ts';
import { searchSite, updateSearch } from './search/site-search.ts';
import type { SearchQuestion, SiteSearch } from './search/site-search-types.ts';
import { errorLog, note, useLog } from './log.ts';

const logError = errorLog('Server');

export type { SiteComposition, SiteTheme } from '../site/composition.ts';
export type { LiveEntry } from './content/live-entries.ts';
export type { LiveGlobal } from './globals/globals.ts';
export type { AdminData } from './handle.ts';
export type { SiteMenu, SiteMenuItem } from './navigation/menus.ts';
export type { SiteFile, SiteImage } from './assets/public-assets.ts';
export type { SiteForm } from './forms/public-forms.ts';
export type { SiteEntry, SiteLink } from './content/public-relations.ts';
export type { SiteMetadata } from './seo/seo.ts';
export type {
	ExcerptPart,
	SearchQuestion,
	SearchResult,
	SiteSearch,
} from './search/site-search-types.ts';
export type { SiteTerm, SiteTermPage } from './taxonomies/public-terms.ts';

export interface Cms {
	config: SnagaConfig;
	/**
	 * Finds the live version behind a public URL. In a preview, which only people with the right to
	 * see the entry get, it is the working copy. Nobody else ever gets a draft. Undefined also when the
	 * visitor asks for a page of its Collection List that is not there, such as `?page=99`.
	 */
	findLiveEntry(pathname: string): Promise<LiveEntry | undefined>;
	/**
	 * Live values of a global set, such as contacts. Undefined when the set is deleted or was never
	 * applied: show a text of your own then. `findImages`, `findFiles` and `findTerms` take it too.
	 */
	findGlobal(handle: string, locale: string): Promise<LiveGlobal | undefined>;
	/**
	 * The live items of a menu, with links that follow the addresses of their pages. Undefined when the
	 * menu is deleted or was never applied. Items take `findImages`, `findFiles` and `findTerms` too.
	 */
	findMenu(handle: string, locale: string): Promise<SiteMenu | undefined>;
	/**
	 * Every `field` below can be a path into groups and rows: `billing.logo`, `slides.0.image`. Rows are
	 * counted in `entry.data`.
	 *
	 * Pictures of a field, ready for `<img {...image} sizes="…" />`. A file that is gone is left out.
	 */
	findImages(entry: LiveValues, field: string): Promise<SiteImage[]>;
	/** Files of a field that are not pictures, for links. */
	findFiles(entry: LiveValues, field: string): Promise<SiteFile[]>;
	/** Terms of a field. A term that is gone is left out. */
	findTerms(entry: LiveValues, field: string): Promise<SiteTerm[]>;
	/** Attributes and text of a field of type `link`. Undefined when its page is not on the site. */
	findLink(entry: LiveValues, field: string): Promise<SiteLink | undefined>;
	/** Live entries of a field in the same locale. What is not published is left out. */
	findEntries(entry: LiveValues, field: string): Promise<SiteEntry[]>;
	/** Names of the people in a field. */
	findPeople(entry: LiveValues, field: string): Promise<{ name: string }[]>;
	/**
	 * Forms of a field, for `<Form>` from `@snaga/cms/site`. Visitors send them to the page itself, and
	 * `handle` takes them. A form that is deleted is left out.
	 */
	findForms(entry: LiveValues, field: string): Promise<SiteForm[]>;
	/** Elements of a field of type `visual_editor`, for `<Composition>` from `@snaga/cms/site`. */
	findComposition(entry: LiveValues, field: string): Promise<SiteComposition>;
	/**
	 * The page of an entry in its template, for the same `<Composition>`. Undefined when no published
	 * template is chosen for it: show the entry with your own markup then.
	 */
	findLayout(entry: LiveEntry): Promise<SiteComposition | undefined>;
	/**
	 * The variables of the theme with the values that people gave them, for `<Theme>` from
	 * `@snaga/cms/site`. After it the CSS of the site can use them: `var(--snaga-ink)`.
	 */
	findTheme(): Promise<SiteTheme>;
	/**
	 * Title, description, icon, social cards and rules for robots of the page of an entry or of a term, for `<Metadata>` from
	 * `@snaga/cms/site`. People edit them in SEO and on the SEO tab of the entry.
	 */
	findMetadata(page: SeoSubject): Promise<SiteMetadata>;
	/**
	 * Integrations and custom scripts for the page at this path, for `<Scripts>` from
	 * `@snaga/cms/site`. Empty in a preview. Ask in the `load` of the layout with `url.pathname`.
	 */
	findScripts(pathname: string): Promise<SiteScripts>;
	/**
	 * Safe HTML of a field of type `rich_text`, for `{@html}`, with its pictures. They are only there
	 * in values that came from the methods here.
	 */
	richText(entry: LiveValues, field: string): string;
	/**
	 * The language of a page and the address of its home page, also where there is no entry. Use it
	 * instead of the prefix: a language can have a domain of its own.
	 */
	findSite(pathname: string): { locale: string; home: string };
	/** Finds the term behind a public URL, if its taxonomy has a route, with its live entries. */
	findTerm(pathname: string): Promise<SiteTermPage | undefined>;
	/**
	 * Published entries with all words of the query, in any form, the best first. People choose the
	 * collections in Settings. Show `excerpt` as text, never with `{@html}`, and look at `status`: an
	 * index that is not ready and too many searches are not the same as nothing found.
	 */
	search(question: SearchQuestion): Promise<SiteSearch>;
	/** For `init` in `hooks.server.ts`: opens the database and stops a misconfigured server. */
	init(): Promise<void>;
	/** For `handle` in `hooks.server.ts`: protects `/admin` and answers `/admin/api`. */
	handle: Handle;
	/** For `load` of the admin route. */
	loadAdmin(event: RequestEvent): AdminData;
}

function readSecret(): string {
	const secret = process.env.SNAGA_SECRET;
	if (secret && secret.length >= 32) return secret;
	if (import.meta.env.DEV && !secret) return 'development-only-secret-not-for-production';
	throw new Error(
		'SNAGA_SECRET must be set to at least 32 random characters, for example: openssl rand -hex 32',
	);
}

/** `root` is the site project: the folder that holds `content/`, `collections/` and `blueprints/`. */
export function createCms(config: SnagaConfig, root: string = process.cwd()): Cms {
	// Right away, so a build stops at a mistake too.
	openComponents(root, config);
	openTheme(root, config);
	// Opened by `init`, not on import: a build imports this module too.
	let auth: Promise<Auth> | undefined;
	let mailer: Mailer | undefined;
	let sso: SsoSettings | undefined;
	const getAuth = async () => (auth ??= open());
	const readOrigin = () =>
		process.env.ORIGIN ?? (import.meta.env.DEV ? 'http://localhost:5173' : undefined);
	async function open() {
		const origin = readOrigin();
		const isDemo = isDemoMode();
		if (isDemo) await requireDemoRole(root);
		const sender = (mailer = isDemo ? undefined : readMailer(process.env, origin));
		sso = isDemo ? undefined : readSso(process.env, origin);
		const opened = await createAuth(
			join(root, 'data/snaga.db'),
			readSecret(),
			origin,
			sender &&
				((email, token) => {
					// The browser keeps the part after `#` to itself, so the token stays out of access logs.
					const link = `${new URL(origin!).origin}/admin/reset-password#${token}`;
					void findBranding({ root, config })
						.then(({ name }) => sender.send(email, passwordResetMail(name, link)))
						.catch(logError);
				}),
			sso && { ...sso, withRole: (role, assign) => withRole(root, role, assign) },
		);
		useLog(opened.log);
		if (isDemo) {
			for (const warning of ignoredServices(process.env)) {
				console.warn(warning);
				note('warning', 'Server', warning);
			}
			demoLink();
			return withGuest(opened, await readDemoPeople(root));
		}
		if (opened.needsSetup()) {
			// Not for `note`: the code must stay out of the log in the admin.
			console.log(
				`There are no accounts yet. Open ${origin ? new URL(origin).origin : ''}/admin and create the administrator with this code: ${opened.setupCode}`,
			);
		}
		return opened;
	}
	return {
		config,
		async findLiveEntry(pathname) {
			const previewed = previewedAt(pathname);
			const [live] = previewed
				? []
				: await findLiveEntries({ root, config }, addressHere(config, pathname));
			const found = previewed ?? live;
			// A page of a list that is not there is no page at all.
			if (found && !(await hasListPage({ root, config }, pathname, found))) return undefined;
			if (!found) return undefined;
			// The list is shared and frozen, and a site can add something of its own to what it gets.
			return withPictures({ root, config }, { ...found, inherited: [...found.inherited] });
		},
		async findGlobal(handle, locale) {
			const found = await findGlobal({ root, config }, handle, locale);
			return found && withPictures({ root, config }, found);
		},
		async findMenu(handle, locale) {
			const menu = await findMenu({ root, config }, handle, locale);
			const prepare = async (item: SiteMenuItem): Promise<SiteMenuItem> => ({
				...(await withPictures({ root, config }, item)),
				items: await Promise.all(item.items.map(prepare)),
			});
			return menu && { ...menu, items: await Promise.all(menu.items.map(prepare)) };
		},
		findImages: (entry, field) => findImages({ root, config }, entry, field),
		findFiles: (entry, field) => findFiles({ root, config }, entry, field),
		findTerms: (entry, field) => findTermsIn({ root, config }, entry, field),
		findLink: (entry, field) => findLink({ root, config }, entry, field),
		findEntries: async (entry, field) =>
			Promise.all(
				(await findEntriesIn({ root, config }, entry, field)).map((found) =>
					withPictures({ root, config }, found),
				),
			),
		findForms: (entry, field) => findForms({ root, config }, entry, field),
		findPeople: async (entry, field) => findPeople(await getAuth(), entry, field),
		findComposition: async (entry, field) =>
			findComposition({ root, config }, await getAuth(), entry, field),
		findLayout: async (entry) => findLayout({ root, config }, await getAuth(), entry),
		findTheme: async () => {
			const shared = await shownStyles(root);
			const parts = [await fontsCss(root, shared.variables), themeCss(shared, isPreview())];
			return { css: parts.filter(Boolean).join('\n') };
		},
		findMetadata: async (page) =>
			findMetadata(
				{ root, config },
				await getAuth(),
				page,
				readOrigin(),
				'data' in page ? await findListPage({ root, config }, page) : undefined,
				'data' in page && (await hasQuery({ root, config }, page)),
			),
		findScripts: (pathname) => findScripts({ root, config }, pathname),
		richText: richTextOf,
		findTerm: (pathname) => findTerm({ root, config }, addressHere(config, pathname)),
		findSite(pathname) {
			const shown = previewedAt(pathname)?.locale;
			const site =
				config.sites.find(({ locale }) => locale === shown) ?? siteHere(config, pathname);
			return { locale: site.locale, home: homeOf(site) };
		},
		search: (question) => searchSite({ root, config }, question),
		async init() {
			openDisks(root, config);
			isIndexingLocked();
			await refreshSites({ root, config });
			const { submissions, imports, wpImports } = await getAuth();
			// Left by uploads that a stop of the server cut off.
			await rm(join(root, 'data/tmp'), { recursive: true, force: true });
			// A problem in Deleted is no reason to stop the site.
			const cleanup = createCleanup(logError);
			const project = { root, config };
			registerDeletedEntriesCleanup(cleanup, project);
			registerDeletedAssetsCleanup(cleanup, project);
			registerMovedAssetsCleanup(cleanup, project);
			registerDeletedTaxonomiesCleanup(cleanup, project);
			for (const kind of [GLOBAL_SETS, MENUS_KIND, TEMPLATES_KIND, SECTIONS_KIND]) {
				registerDeletedSetsCleanup(cleanup, project, kind);
			}
			registerDeletedSitesCleanup(cleanup, project);
			registerFormsCleanup(cleanup, project, submissions);
			registerImportsCleanup(cleanup, project, imports);
			registerWpImportsCleanup(cleanup, project, wpImports);
			// The content of a demo stays as it was made.
			if (!isDemoMode()) await cleanup.start();
			// The site does not wait for the index, which can take a while to make.
			void updateSearch(project);
			note('info', 'Server', `Started, Snaga CMS ${cmsVersion}`);
		},
		handle: createHandle(
			getAuth,
			{ root, config },
			() => mailer,
			isDemoMode() ? undefined : readGitSettings(process.env),
		),
		loadAdmin: (event) => loadAdmin(event, config, mailer !== undefined, sso && ssoView(sso)),
	};
}
