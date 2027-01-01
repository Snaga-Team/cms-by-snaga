import {
	redirectsSchema,
	type RedirectStatus,
	type PageRef,
	type Target,
	type Redirect,
} from './redirect-schemas.ts';
import { join } from 'node:path';
import { stringify } from 'yaml';
import { z } from 'zod';
import { addressOn, pathOf, siteWithHost, type Site as ConfigSite } from '../../sites.ts';
import { addressHere, requestHost } from '../settings/request-site.ts';
import { invalid, InvalidFieldsError } from '../content/entry-errors.ts';
import { loadShownEntry } from '../content/entry-files.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import type { Project } from '../content/entry-types.ts';
import { hashOf, inWriteQueue, readYaml, readPublic, writeFileAtomic } from '../storage/files.ts';
import { isPublicAsset } from '../assets/public-assets.ts';
import { toPath } from '../storage/collections.ts';
import { idOf, nameOf, readTermPages } from '../taxonomies/taxonomies.ts';
import type { LivePage, RedirectView } from './redirects-types.ts';

const hasDestination = (status: number) => status < 400;

export const redirectsPath = (root: string) => join(root, 'seo/redirects.yaml');
export const versionOf = (redirect: Redirect) => hashOf(JSON.stringify(redirect));
const keyOf = (ref: PageRef) =>
	`${'entry' in ref ? `entry:${ref.entry}` : `term:${ref.term}`}:${ref.locale}`;

export async function listLivePages(project: Project, read?: typeof readYaml): Promise<LivePage[]> {
	const { root, config } = project;
	const entries = (await listLiveEntries(project)).map(({ entry, address }) => {
		const { collection, key, locale, data } = entry;
		return { ref: { entry: `${collection}/${key}`, locale }, address, title: data.title || key };
	});
	const terms = [...(await readTermPages(root, config, read))].map(
		([address, { term, locale }]) => ({
			ref: { term: idOf(term), locale },
			address,
			title: nameOf(term, locale, config.sites[0]!.locale),
		}),
	);
	return [...entries, ...terms];
}

/** What is on the site, and which redirects work. */
interface Site {
	origin: string;
	sites: readonly ConfigSite[];
	at: ReadonlyMap<string, LivePage>;
	pages: ReadonlyMap<string, LivePage>;
	redirects: readonly Redirect[];
}
const siteOf = (
	{ config: { sites } }: Project,
	origin: string,
	live: readonly LivePage[],
	redirects: readonly Redirect[],
): Site => ({
	origin,
	sites,
	// The first one wins, as it does on the site.
	at: new Map(live.toReversed().map((page) => [page.address, page])),
	pages: new Map(live.map((page) => [keyOf(page.ref), page])),
	redirects: redirects.filter(({ disabled }) => !disabled),
});

/** As pages have it, see `addressOn`. Undefined on a domain of somebody else. */
function ownAddress({ origin, sites }: Pick<Site, 'origin' | 'sites'>, url: URL) {
	const own = siteWithHost(sites, url.host);
	const path = withoutSlash(url.pathname);
	if (own) return addressOn(own, path);
	return url.origin === origin ? path : undefined;
}

const withoutSlash = (path: string) => path.replace(/(?<=.)\/+$/, '');

type Way = { to: string } | { problem: 'missing' | 'loop' };
/** Goes through other redirects, so a visitor makes one step. */
function follow(site: Site, target: Target, passed: readonly Redirect[]): Way {
	const goOn = (next: Redirect | undefined): Way => {
		if (!next?.to) return { problem: 'missing' };
		return passed.includes(next) ? { problem: 'loop' } : follow(site, next.to, [...passed, next]);
	};
	if (!('url' in target)) {
		const key = keyOf(target);
		const page = site.pages.get(key);
		if (page) return { to: page.address };
		return goOn(site.redirects.find(({ of }) => of && keyOf(of) === key));
	}
	const { url } = target;
	const path = ownAddress(site, new URL(url, site.origin));
	if (path === undefined) {
		// A domain that a language had: its addresses can lead on.
		const former = site.redirects.find(({ from }) => from === withoutSlash(url));
		return former ? goOn(former) : { to: url };
	}
	if (site.at.has(path)) return { to: url };
	const next = site.redirects.find(({ from }) => from === path);
	// Only a full address can be of a page that the CMS knows nothing about.
	return !next && !url.startsWith('/') ? { to: url } : goOn(next);
}

interface RedirectAnswer {
	status: RedirectStatus;
	/** Undefined for 404 and 410. */
	to: string | undefined;
}
/** Undefined: the site answers by itself. A page always wins over a redirect. */
export async function findRedirect(
	project: Project,
	url: Pick<URL, 'origin' | 'pathname' | 'search'>,
): Promise<RedirectAnswer | undefined> {
	const redirects = (await readPublic(redirectsPath(project.root), redirectsSchema))?.data ?? [];
	const path = addressHere(project.config, withoutSlash(url.pathname));
	const host = requestHost();
	// A language can have left this domain while it still leads here.
	const former = host && [`https://${host}`, `http://${host}`].map((at) => at + pathOf(path));
	const working = redirects.filter(({ disabled }) => !disabled);
	const found =
		working.find(({ from }) => former && former.includes(from)) ??
		working.find(({ from }) => from === path);
	if (!found) return undefined;
	const site = siteOf(project, url.origin, await listLivePages(project, readPublic), redirects);
	if (site.at.has(found.from)) return undefined;
	if (!found.to) return { status: found.status, to: undefined };
	const way = follow(site, found.to, [found]);
	if (!('to' in way)) return undefined;
	const { to } = way;
	return { status: found.status, to: to.includes('?') || to.includes('#') ? to : to + url.search };
}

export async function listRedirects(project: Project, origin: string): Promise<RedirectView[]> {
	const redirects = (await readYaml(redirectsPath(project.root), redirectsSchema))?.data ?? [];
	const site = siteOf(project, origin, await listLivePages(project), redirects);
	/** Only a redirect of an import can lead to an entry that has never been on the site. */
	const isWaiting = async ({ source, to }: Redirect) => {
		if (source !== 'import' || !to || !('entry' in to)) return false;
		const [collection, key] = to.entry.split('/') as [string, string];
		return (
			(await loadShownEntry(project.root, { collection, key, locale: to.locale })) !== undefined
		);
	};
	return Promise.all(
		redirects.map(async (redirect): Promise<RedirectView> => {
			const { from, to: target, disabled } = redirect;
			const way = target && follow(site, target, [redirect]);
			const to = way && 'to' in way ? way.to : undefined;
			const page = target && !('url' in target) ? site.pages.get(keyOf(target)) : undefined;
			const state = disabled
				? 'disabled'
				: site.at.has(from)
					? 'occupied'
					: target && to === undefined
						? (await isWaiting(redirect))
							? 'waiting'
							: 'missing'
						: 'active';
			return { redirect, state, to, page };
		}),
	);
}

const write = (root: string, redirects: readonly Redirect[]) =>
	writeFileAtomic(
		redirectsPath(root),
		stringify(
			redirects.toSorted((a, b) => (a.from < b.from ? -1 : 1)),
			// Without aliases: the same page can be in two places of one redirect.
			{ lineWidth: 0, aliasDuplicateObjects: false },
		),
	);

export class RedirectChangedError extends Error {
	override name = 'RedirectChangedError';
}
export class RedirectNotFoundError extends Error {
	override name = 'RedirectNotFoundError';
}
const readable = (path: string) => decodeURI(path);

/** A path of this site as requests have it. */
function parsePath(text: string, origin: string, handle: string): URL {
	const url = URL.parse(text.trim(), origin);
	if (!url || !/^https?:$/.test(url.protocol)) throw invalid(handle, 'Enter an address');
	try {
		// The same letters can be encoded in two ways.
		url.pathname = withoutSlash(toPath(decodeURI(url.pathname)));
	} catch {
		throw invalid(handle, 'This is not a valid address');
	}
	return url;
}

function parseFrom(text: string, { origin, sites }: Pick<Site, 'origin' | 'sites'>): string {
	if (!text.trim()) throw invalid('from', 'Enter the old address');
	if (!/^\/|^https?:/.test(text.trim())) throw invalid('from', 'Start with /');
	const url = parsePath(text, origin, 'from');
	const address = ownAddress({ origin, sites }, url);
	if (!address) throw invalid('from', 'This address belongs to another site');
	if (url.search || url.hash) throw invalid('from', 'Leave out everything after ? or #');
	const path = decodeURI(url.pathname);
	if (/^\/admin(\/|$)/.test(path) || isPublicAsset(path)) {
		throw invalid('from', 'The CMS uses this address');
	}
	return address;
}

/** A page of the site becomes a reference, so the redirect follows it. */
function parseTarget(text: string, site: Site): Target {
	if (!text.trim()) throw invalid('to', 'Choose where it leads');
	if (!/^\/|^https?:\/\//.test(text.trim())) throw invalid('to', 'Start with / or https://');
	const url = parsePath(text, site.origin, 'to');
	const address = ownAddress(site, url);
	if (!address) return { url: url.href };
	const page = site.at.get(address);
	if (page && !url.search && !url.hash) return page.ref;
	const isFull = !text.trim().startsWith('/');
	const isKnown = page || site.redirects.some(({ from }) => from === address);
	return { url: isKnown || !isFull ? address + url.search + url.hash : url.href };
}

interface RedirectInput {
	from?: string | undefined;
	/** An address. */
	to?: string | undefined;
	status?: RedirectStatus | undefined;
	enabled?: boolean | undefined;
}

/** `was` is the redirect to change, with the version that the person saw. */
export function saveRedirect(
	project: Project,
	origin: string,
	input: RedirectInput,
	was?: { from: string; seen: string },
): Promise<Redirect> {
	return inWriteQueue(async () => {
		const { root } = project;
		const all = (await readYaml(redirectsPath(root), redirectsSchema))?.data ?? [];
		const current = was && requireSeen(all, was);
		const others = all.filter((redirect) => redirect !== current);
		const from =
			input.from === undefined && current
				? current.from
				: parseFrom(input.from ?? '', { origin, sites: project.config.sites });
		const site = siteOf(project, origin, await listLivePages(project), others);
		if (from !== current?.from) {
			if (others.some((redirect) => redirect.from === from)) {
				throw invalid('from', 'There is already a redirect from this address');
			}
			const page = site.at.get(from);
			if (page)
				throw invalid(
					'from',
					`“${page.title}” already uses ${readable(page.address)}. Enter a different path.`,
				);
		}
		const status = input.status ?? current?.status ?? 301;
		const target = !hasDestination(status)
			? undefined
			: input.to === undefined && current?.to
				? current.to
				: parseTarget(input.to ?? '', site);
		const isEdited =
			input.from !== undefined || input.to !== undefined || input.status !== undefined;
		const enabled = input.enabled ?? !current?.disabled;
		const next: Redirect = {
			from,
			...(target && { to: target }),
			status,
			source: current && !isEdited ? current.source : 'manual',
			...(!enabled && { disabled: true as const }),
			...(current?.of && current.from === from && { of: current.of }),
		};
		// Turning off is always possible, also when the page is gone.
		const isWaiting = next.source === 'import' && !isEdited;
		if (target && (isEdited || enabled) && !isWaiting) requireWay(site, next, target);
		await write(root, [...others, next]);
		return next;
	});
}

interface ImportedRedirect {
	/** The old address, also of another domain. */
	from: string;
	to: { entry: string; locale: string };
	/** Where the entry will be. Nothing is needed when it was there before. */
	address: string | undefined;
}

/**
 * From the old addresses to entries that may be not published yet, all in one step. What the site
 * has at an address stays. Returns the added addresses and, in the order of `wanted`, what is wrong.
 */
export function importRedirects(
	project: Project,
	wanted: readonly ImportedRedirect[],
): Promise<{ added: string[]; problems: (string | undefined)[] }> {
	return inWriteQueue(async () => {
		const { root, config } = project;
		const all = (await readYaml(redirectsPath(root), redirectsSchema))?.data ?? [];
		const next = new Map(all.map((redirect) => [redirect.from, redirect]));
		const pages = new Map((await listLivePages(project)).map((page) => [page.address, page]));
		const added: string[] = [];
		const problems = wanted.map(({ from: old, to, address }) => {
			let from: string;
			try {
				// The old domain is usually the one that the new site gets.
				const url = new URL(old, OWN_ORIGIN);
				const { domain = OWN_ORIGIN } = config.sites.find(({ locale }) => locale === to.locale)!;
				from = parseFrom(domain + url.pathname + url.search, {
					origin: OWN_ORIGIN,
					sites: config.sites,
				});
			} catch (error) {
				if (error instanceof InvalidFieldsError) return error.errors[0]!.message;
				return 'This is not a valid address';
			}
			if (from === address) return undefined;
			const page = pages.get(from);
			if (page) return `“${page.title}” already uses ${readable(from)}. It stays there.`;
			const current = next.get(from);
			if (current) {
				const isSame = current.to && 'entry' in current.to && keyOf(current.to) === keyOf(to);
				return isSame ? undefined : `There is already a redirect from ${readable(from)}. It stays.`;
			}
			next.set(from, { from, to, status: 301, source: 'import' });
			added.push(from);
			return undefined;
		});
		if (added.length > 0) await write(root, [...next.values()]);
		return { added, problems };
	});
}
/** Stands for a site without a domain of its own. */
const OWN_ORIGIN = 'http://localhost';

function requireWay(site: Site, next: Redirect, target: Target) {
	const active = { ...site, redirects: [...site.redirects, next] };
	const path = 'url' in target ? new URL(target.url, site.origin) : undefined;
	if (path && ownAddress(site, path) === next.from) {
		throw invalid('to', 'A redirect cannot lead to its own address');
	}
	const way = follow(active, target, [next]);
	if ('to' in way) return;
	if (way.problem === 'loop') {
		throw invalid('to', `This address leads back to ${readable(next.from)}`);
	}
	const hint = path
		? `. For a page that is not in the CMS use the full address: ${path.origin}${readable(path.pathname)}`
		: '';
	throw invalid('to', `There is no published page at this address${hint}`);
}

function requireSeen(all: readonly Redirect[], { from, seen }: { from: string; seen: string }) {
	const found = all.find((redirect) => redirect.from === from);
	if (!found) throw new RedirectNotFoundError('Redirect not found');
	if (versionOf(found) !== seen) throw new RedirectChangedError('The redirect changed');
	return found;
}

export const readRedirects = async (root: string): Promise<readonly Redirect[]> =>
	(await readYaml(redirectsPath(root), redirectsSchema))?.data ?? [];

/** All that are still the same, in one step. Returns how many. */
export function deleteRedirects(root: string, old: readonly Redirect[]): Promise<number> {
	return inWriteQueue(async () => {
		const versions = new Set(old.map(versionOf));
		const all = await readRedirects(root);
		const rest = all.filter((redirect) => !versions.has(versionOf(redirect)));
		if (rest.length < all.length) await write(root, rest);
		return all.length - rest.length;
	});
}

export function deleteRedirect(
	{ root }: Project,
	was: { from: string; seen: string },
): Promise<void> {
	return inWriteQueue(async () => {
		const all = (await readYaml(redirectsPath(root), redirectsSchema))?.data ?? [];
		const found = requireSeen(all, was);
		await write(
			root,
			all.filter((redirect) => redirect !== found),
		);
	});
}

/** The change is made, only the redirects are missing. */
export class RedirectsNotSavedError extends Error {
	override name = 'RedirectsNotSavedError';
}

/** In a request: whether pages that move redirect from their old addresses. */
export const movedSchema = z.boolean().default(true);
/** In a request: address of the page that takes the place of one that leaves the site. */
export const goneSchema = z.string().optional();

interface Redirecting {
	/** Pages that get another address are found at the old one too. */
	moved?: boolean | undefined;
	/** Address of the page that replaces those that leave the site. */
	gone?: string | undefined;
	/** Whether the page is about to leave. It cannot replace itself. */
	leaves?: (ref: PageRef) => boolean;
}

/**
 * Makes a change that can move live pages, and redirects from their former addresses. Who may make
 * the change may have the redirects as well: they are a part of it.
 */
export function withRedirects<T>(
	project: Project,
	{ moved = true, gone, leaves }: Redirecting,
	change: () => Promise<T>,
): Promise<T> {
	return inWriteQueue(async () => {
		const before = await listLivePages(project);
		const substitute = gone ? before.find(({ address }) => address === gone) : undefined;
		if (gone && !substitute) {
			throw invalid('redirect', 'The page to redirect to is no longer on the site');
		}
		if (substitute && leaves?.(substitute.ref)) {
			throw invalid('redirect', 'Choose a page that stays on the site');
		}
		const result = await change();
		try {
			await record(project, before, moved, substitute?.ref);
		} catch (error) {
			throw new RedirectsNotSavedError('Redirects were not saved', { cause: error });
		}
		return result;
	});
}

async function record(
	project: Project,
	before: readonly LivePage[],
	moved: boolean,
	substitute: PageRef | undefined,
): Promise<void> {
	const { root } = project;
	const after = await listLivePages(project);
	const now = new Map(after.map((page) => [keyOf(page.ref), page]));
	const taken = new Set(after.map(({ address }) => address));
	const all = (await readYaml(redirectsPath(root), redirectsSchema))?.data ?? [];
	// A page is back at its address, so what led away from it is over.
	const kept = all.filter(({ from, source }) => source === 'manual' || !taken.has(from));
	const next = new Map(kept.map((redirect) => [redirect.from, redirect]));
	for (const { ref, address } of before) {
		if (taken.has(address) || next.get(address)?.source === 'manual') continue;
		const isLive = now.has(keyOf(ref));
		if (isLive ? !moved : !substitute) continue;
		const translated = substitute && { ...substitute, locale: ref.locale };
		const to = isLive ? ref : translated && now.has(keyOf(translated)) ? translated : substitute!;
		next.set(address, {
			from: address,
			to,
			status: 301,
			source: 'automatic',
			...(!isLive && { of: ref }),
		});
	}
	const isSame = all.length === next.size && all.every((one) => next.get(one.from) === one);
	if (!isSame) await write(root, [...next.values()]);
}
