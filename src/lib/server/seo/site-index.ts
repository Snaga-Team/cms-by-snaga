import { canonicalIn, canonicalProblem, NO_DEFAULT, type Visibility } from '../../indexing.ts';
import { addressOn, domainOf, pathOf, siteWithHost } from '../../sites.ts';
import { listCollections, type SeoDefaults } from '../storage/collections.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { originOf } from '../content/entry-files.ts';
import type { EntryRef, Project } from '../content/entry-types.ts';
import { readPublic } from '../storage/files.ts';
import { robotsConflicts, robotsText } from './robots.ts';
import type { SeoOwner } from './seo-types.ts';
import { readSeo, type SeoSettings } from './seo-settings.ts';
import { idOf, listTaxonomies, nameOf, readTermPages } from '../taxonomies/taxonomies.ts';

/**
 * `SNAGA_INDEXING=off` closes a copy of the site, such as staging, to search engines. Nothing in the
 * settings opens it. A value with a mistake stops the server: it would open the copy silently.
 */
export function isIndexingLocked(): boolean {
	const value = process.env.SNAGA_INDEXING?.trim().toLowerCase() || 'on';
	if (value !== 'on' && value !== 'off') throw new Error('SNAGA_INDEXING must be "on" or "off"');
	return value === 'off';
}

/** A level can only close what the levels above it leave open. */
export const visibilityOf = (
	settings: SeoSettings,
	defaults: SeoDefaults = {},
	page: Record<string, unknown> = {},
): Visibility => ({
	index: settings.index !== false && defaults.index !== false && page.seo_index !== false,
	follow: settings.follow !== false && defaults.follow !== false && page.seo_follow !== false,
	image_index: settings.image_index !== false,
	snippets: settings.snippets !== false,
	image_preview: settings.image_preview ?? 'large',
});

interface IndexedPage {
	/** The same for all translations: `collections/blog/one`. */
	id: string;
	title: string;
	locale: string;
	address: string;
	owner: SeoOwner;
	visibility: Visibility;
	/** A path of this site or a full address of another one. */
	canonical: string;
	modified: number;
}
interface Alternate {
	/** Or `x-default`. */
	locale: string;
	address: string;
}
export type SiteIndex = Awaited<ReturnType<typeof readSiteIndex>>;

export const ownerId = ({ kind, handle }: SeoOwner) => `${kind}/${handle}`;
/** Search engines may show the page, and at this very address. */
const isIndexed = ({ visibility, canonical, address }: IndexedPage) =>
	visibility.index && canonical === address;

/**
 * Every page that is on the site now, with what it says to search engines. The environment is not in
 * it: a review on a locked copy shows what happens where indexing is allowed. `settings` and `edited`
 * can be ones that nobody has saved yet.
 */
export async function readSiteIndex(
	project: Project,
	settings: SeoSettings,
	siteUrl?: string,
	edited?: { owner: SeoOwner; defaults: SeoDefaults },
) {
	const { root, config } = project;
	const owners = new Map<string, SeoDefaults>();
	for (const { handle, seo = {} } of await listCollections(root)) {
		owners.set(ownerId({ kind: 'collections', handle }), seo);
	}
	for (const { handle, seo = {} } of await listTaxonomies(root, readPublic)) {
		owners.set(ownerId({ kind: 'taxonomies', handle }), seo);
	}
	if (edited) owners.set(ownerId(edited.owner), edited.defaults);
	const live = await listLiveEntries(project);
	const addresses = new Map(
		live.map(({ entry, address }) => [`${entry.collection}/${entry.key}.${entry.locale}`, address]),
	);

	/** `address` is what the page has without a choice of people. */
	function canonicalOf(value: unknown, locale: string, address: string): string {
		const chosen = canonicalIn(value);
		if (!chosen) return address;
		// Without a version in this locale the page speaks for itself.
		if ('entry' in chosen) return addresses.get(`${chosen.entry}.${locale}`) ?? address;
		if (canonicalProblem(chosen.url)) return address;
		const url = new URL(chosen.url);
		const own = siteWithHost(config.sites, url.host);
		if (!own && (!siteUrl || url.origin !== new URL(siteUrl).origin)) return url.href;
		return addressOn(own ?? {}, url.pathname.replace(/(?<=.)\/+$/, '') + url.search);
	}

	const pages = new Map<string, IndexedPage>();
	const add = (page: IndexedPage) => {
		// The first one wins, as it does on the site.
		if (!pages.has(page.address)) pages.set(page.address, page);
	};
	for (const { entry, address, modified } of live) {
		const { collection: handle, key, locale, data } = entry;
		const owner: SeoOwner = { kind: 'collections', handle };
		add({
			id: `${ownerId(owner)}/${key}`,
			title: data.title || key,
			locale,
			address,
			owner,
			visibility: visibilityOf(settings, owners.get(ownerId(owner)), data),
			canonical: canonicalOf(data.canonical, locale, address),
			modified,
		});
	}
	for (const [address, { taxonomy, term, locale }] of await readTermPages(
		root,
		config,
		readPublic,
	)) {
		const owner: SeoOwner = { kind: 'taxonomies', handle: taxonomy.handle };
		add({
			id: `taxonomies/${idOf(term)}`,
			title: nameOf(term, locale, originOf(project)),
			locale,
			address,
			owner,
			visibility: visibilityOf(settings, owners.get(ownerId(owner))),
			canonical: address,
			modified: term.modified,
		});
	}

	const excluded = settings.hreflang_exclude ?? [];
	const translations = new Map<string, IndexedPage[]>();
	for (const page of pages.values()) {
		if (settings.hreflang === false || !isIndexed(page) || excluded.includes(page.locale)) continue;
		translations.set(page.id, [...(translations.get(page.id) ?? []), page]);
	}
	/** The page itself is there too: every version names the same ones. */
	function alternatesOf(address: string): Alternate[] {
		const page = pages.get(address);
		const all = (page && translations.get(page.id)) ?? [];
		if (!page || all.length < 2 || !all.includes(page)) return [];
		const wanted = settings.default_locale ?? originOf(project);
		const main = wanted === NO_DEFAULT ? undefined : all.find(({ locale }) => locale === wanted);
		return [
			...all.map(({ locale, address }) => ({ locale, address })),
			...(main ? [{ locale: 'x-default', address: main.address }] : []),
		];
	}
	/** Undefined for an entry that is not on the site. */
	const addressOf = ({ collection, key, locale }: EntryRef) =>
		addresses.get(`${collection}/${key}.${locale}`);
	return { pages, addressOf, canonicalOf, alternatesOf };
}

const hasSitemap = ({ index, sitemap }: SeoSettings) => index !== false && sitemap !== false;
/** What the site answers at `/robots.txt`, and what is worth a look in it. */
export async function showRobots(
	project: Project,
	settings: SeoSettings,
	siteUrl: string,
	isLocked: boolean,
): Promise<{ text: string; conflicts: string[] }> {
	// Robots have to open a page to see that it is closed, so a locked copy does not keep them out.
	if (isLocked) return { text: robotsText(undefined, undefined), conflicts: [] };
	const sitemap = hasSitemap(settings) ? new URL('/sitemap.xml', siteUrl).href : undefined;
	const text = robotsText(settings.robots, sitemap);
	return { text, conflicts: await conflictsIn(project, settings, text) };
}
export async function conflictsIn(
	project: Project,
	settings: SeoSettings,
	text = robotsText(settings.robots, undefined),
): Promise<string[]> {
	if (!settings.robots) return [];
	const { pages } = await readSiteIndex(project, settings);
	return robotsConflicts(
		text,
		[...pages.values()].filter(isIndexed).map(({ address }) => pathOf(address)),
	);
}

const escape = (text: string) =>
	text.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);
async function sitemapXml(project: Project, settings: SeoSettings, siteUrl: string) {
	const { pages } = await readSiteIndex(project, settings, siteUrl);
	const excluded = settings.sitemap_exclude ?? [];
	const own = siteWithHost(project.config.sites, new URL(siteUrl).host);
	const main = own ? undefined : siteUrl;
	const urls = [...pages.values()]
		// A sitemap speaks only for its own domain.
		.filter(({ address }) => (domainOf(address) ?? main) === siteUrl)
		.filter((page) => isIndexed(page) && !excluded.includes(ownerId(page.owner)))
		.sort((a, b) => (a.address < b.address ? -1 : 1))
		.map(({ address, modified }) => {
			const day = new Date(modified).toISOString().slice(0, 10);
			const place = escape(new URL(address, siteUrl).href);
			return `<url><loc>${place}</loc><lastmod>${day}</lastmod></url>\n`;
		});
	return (
		'<?xml version="1.0" encoding="UTF-8"?>\n' +
		`<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('')}</urlset>\n`
	);
}

/** Answers for robots. Undefined: the site answers by itself. */
export async function serveIndexFile(
	project: Project,
	{ origin, pathname }: Pick<URL, 'origin' | 'pathname'>,
): Promise<Response | undefined> {
	if (pathname !== '/robots.txt' && pathname !== '/sitemap.xml') return undefined;
	const { data: settings } = await readSeo(project.root, readPublic);
	const isLocked = isIndexingLocked();
	const answer = (text: string, type: string) =>
		new Response(text, {
			headers: { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-cache' },
		});
	if (pathname === '/robots.txt') {
		return answer((await showRobots(project, settings, origin, isLocked)).text, 'text/plain');
	}
	if (isLocked || !hasSitemap(settings)) return undefined;
	return answer(await sitemapXml(project, settings, origin), 'application/xml');
}
