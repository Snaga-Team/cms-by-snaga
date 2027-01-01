import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import type { Cleanup } from '../cleanup.ts';
import type { SnagaConfig } from '../../index.ts';
import { siteProblems, type Site } from '../../sites.ts';
import { can, canSection } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { deletedFolder, isOver, trashOf } from '../content/deleted-folders.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import { parseEntryFileName } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import {
	FileChangedError,
	hashOf,
	inWriteQueue,
	listFiles,
	readYamlCached,
	writeAll,
} from '../storage/files.ts';
import { hideLocales, withHidden } from './hidden-locales.ts';
import {
	readSettings,
	serializeSettings,
	settingsPath,
	type ProjectSettings,
} from './project-settings.ts';
import { listLivePages, withRedirects } from '../seo/redirects.ts';
import type { PageRef } from '../seo/redirect-schemas.ts';
import type { LivePage } from '../seo/redirects-types.ts';
import { listTaxonomies, type TermData } from '../taxonomies/taxonomies.ts';
import { listTermFiles } from '../taxonomies/taxonomy-changes.ts';
import { BASES } from '../content/translations.ts';
import { errorLog } from '../log.ts';
import { languageName } from '../../language-names.ts';

const logError = errorLog('Sites');

/** The languages of `snaga.config.ts`, until the settings have their own. */
const given = new WeakMap<SnagaConfig, Site[]>();
/** Grows with every change, so that an older read does not undo it. */
let changes = 0;

/** All code reads `config.sites` at the moment it needs it, so the list changes in its place. */
function apply({ root, config }: Project, { sites, deleted_sites = [] }: ProjectSettings) {
	if (!given.has(config)) given.set(config, config.sites);
	const next = sites ?? given.get(config)!;
	if (!isDeepStrictEqual(config.sites, next)) config.sites = next;
	hideLocales(
		root,
		deleted_sites.map(({ locale }) => locale),
	);
}

/** Before every request: the file can also come from Git. A broken one changes nothing. */
export async function refreshSites(project: Project): Promise<void> {
	const before = changes;
	try {
		const { data } = await readSettings(project.root, readYamlCached);
		if (before === changes) apply(project, data);
	} catch (error) {
		logError(error);
	}
}

/** What a new list of languages does to the site. */
export interface SitesReview {
	/** Pages with another address, only those that the person may see. */
	moved: { title: string; locale: string; from: string; to: string }[];
	movedTotal: number;
	/** Languages that leave, with the number of their live pages. */
	deleted: { locale: string; pages: number }[];
	/** Sent back with the change: it stops when something above is different by then. */
	seen: string;
}
export class SitesReviewError extends Error {
	override name = 'SitesReviewError';
	readonly review: SitesReview;
	constructor(review: SitesReview) {
		super('Look at what changes on the site first');
		this.review = review;
	}
}

const MOST = 100;
const keyOf = (ref: PageRef) => JSON.stringify(ref);
const mayView = (access: Access, { ref }: LivePage) =>
	'entry' in ref
		? can(access, 'view', ref.entry.split('/')[0]!, ref.locale)
		: canSection(access, 'taxonomies', 'view');

interface SitesChange {
	sites: Site[];
	/** The address of the site where the CMS is. */
	primary: string;
	access: Access;
	by: string;
	seen: string | undefined;
	/** Whether pages are also found at their old addresses. */
	redirect: boolean;
}

/**
 * Saves the settings with another list of languages. A language that is not in it any more is
 * deleted, and one that is in it again comes back with everything it had. Runs in the write queue.
 */
export async function saveSites(
	project: Project,
	{ sites, primary, access, by, seen, redirect }: SitesChange,
	settings: ProjectSettings,
	write: (next: ProjectSettings) => Promise<void>,
): Promise<void> {
	const { config } = project;
	const now = config.sites;
	const problems = siteProblems(sites, now[0]!.locale, primary, languageName, now);
	const fail = (errors: typeof problems) =>
		new InvalidFieldsError(
			errors.map(({ handle, message }) => ({ handle: `changes.sites.${handle}`, message })),
		);
	if (problems.length > 0) throw fail(problems);

	const stays = new Set(sites.map(({ locale }) => locale));
	const leaving = now.filter(({ locale }) => !stays.has(locale));
	const deleted = [
		...(settings.deleted_sites ?? []).filter(({ locale }) => !stays.has(locale)),
		...leaving.map((site) => ({ ...site, deleted: new Date().toISOString(), by })),
	];

	const before = await listLivePages(project);
	const after = await withHidden(
		deleted.map(({ locale }) => locale),
		() => listLivePages({ ...project, config: { ...config, sites } }),
	);
	const old = new Map(before.map((page) => [keyOf(page.ref), page]));
	const moved = after.flatMap((page) => {
		const from = old.get(keyOf(page.ref))?.address;
		return from === undefined || from === page.address ? [] : [{ page, from }];
	});
	const holders = Map.groupBy(after, ({ address }) => address);
	for (const [address, pages] of holders) {
		if (pages.length < 2) continue;
		// What was so before is not the business of this change.
		const mover = pages.find((page) => old.get(keyOf(page.ref))?.address !== address);
		const other = pages.find((page) => page !== mover);
		if (!mover || !other) continue;
		const { locale } = mover.ref;
		const part = sites.find((site) => site.locale === locale)?.domain ? 'domain' : 'prefix';
		const title = mayView(access, other) ? `“${other.title}”` : 'Another page';
		const message = `${title} already uses ${decodeURI(address)}`;
		throw fail([{ handle: `${locale}.${part}`, message }]);
	}

	if (moved.length > 0 || leaving.length > 0) {
		const gone = leaving.map(({ locale }) => ({
			locale,
			pages: before.filter(({ ref }) => ref.locale === locale).length,
		}));
		const all = moved.map(({ page, from }) => ({
			title: page.title,
			locale: page.ref.locale,
			from,
			to: page.address,
		}));
		const review: SitesReview = {
			moved: all.filter((_, index) => mayView(access, moved[index]!.page)).slice(0, MOST),
			movedTotal: all.length,
			deleted: gone,
			seen: hashOf(JSON.stringify([all, gone])),
		};
		if (review.seen !== seen) throw new SitesReviewError(review);
	}
	await withRedirects(project, { moved: redirect }, async () => {
		const next = { ...settings, sites, deleted_sites: deleted };
		await write(next);
		changes++;
		apply(project, next);
	});
}

const isOf = (locale: string) => (name: string) => parseEntryFileName(name)?.locale === locale;
const isValuesOf = (locale: string) => (name: string) =>
	name === `${locale}.yaml` || name === `${locale}.draft.yaml`;

/** The texts of the term without the language. The same object when there are none. */
function withoutLocale(data: TermData, locale: string): TermData {
	let isChanged = false;
	const clean = (value: unknown): unknown => {
		if (typeof value !== 'object' || value === null || Array.isArray(value)) return value;
		if (!Object.hasOwn(value, locale)) return value;
		isChanged = true;
		const { [locale]: _, ...rest } = value as Record<string, unknown>;
		return rest;
	};
	const next = Object.fromEntries(
		Object.entries(data).map(([field, value]) => [
			field,
			field === BASES && typeof value === 'object' && value !== null
				? Object.fromEntries(Object.entries(value).map(([name, base]) => [name, clean(base)]))
				: clean(value),
		]),
	);
	return isChanged ? (next as TermData) : data;
}

/** Everything written in the language. Can be repeated when it was cut off. */
async function eraseLocale(root: string, locale: string): Promise<void> {
	const removeIn = async (folder: string, isDoomed: (name: string) => boolean) => {
		for (const name of (await listFiles(folder)).filter(isDoomed)) {
			await rm(join(folder, name), { force: true });
		}
	};
	const content = join(root, 'content');
	for (const collection of await listFiles(content)) {
		if (!/^[a-z0-9_-]+$/.test(collection)) continue;
		await removeIn(join(content, collection), isOf(locale));
	}
	for (const collection of await listFiles(join(content, '.deleted'))) {
		for (const key of await listFiles(join(content, '.deleted', collection))) {
			await removeIn(join(content, '.deleted', collection, key), isOf(locale));
		}
	}
	for (const area of ['globals', 'navigation'] as const) {
		for (const handle of await listFiles(join(root, area))) {
			if (!handle.startsWith('.')) await removeIn(join(root, area, handle), isValuesOf(locale));
		}
		for (const handle of await listFiles(trashOf(root, area))) {
			await removeIn(deletedFolder(root, area, handle), isValuesOf(locale));
		}
	}
	for (const { handle } of await listTaxonomies(root)) {
		for (const { path, version, data, write } of await listTermFiles(root, handle)) {
			const next = withoutLocale(data, locale);
			if (next !== data) await writeAll([{ path, version, text: write(next) }]);
		}
	}
}

async function erase(project: Project, locales: string[]): Promise<void> {
	const { root } = project;
	for (const locale of locales) await eraseLocale(root, locale);
	// Last: until then the language is still hidden.
	const { data, version } = await readSettings(root);
	const rest = (data.deleted_sites ?? []).filter(({ locale }) => !locales.includes(locale));
	const next = { ...data, deleted_sites: rest };
	await writeAll([{ path: settingsPath(root), version, text: serializeSettings(next) }]);
	changes++;
	apply(project, next);
}

/** False when there is no such deleted language. */
export const eraseSite = (project: Project, locale: string, version: string | undefined) =>
	inWriteQueue(async () => {
		const { data, version: now } = await readSettings(project.root);
		if (now !== version) throw new FileChangedError('The settings changed');
		if (!data.deleted_sites?.some((site) => site.locale === locale)) return false;
		await erase(project, [locale]);
		return true;
	});

/** Removes languages whose time is over. */
export const cleanDeletedSites = (project: Project, now = Date.now()) =>
	inWriteQueue(async () => {
		const { data } = await readSettings(project.root);
		const over = (data.deleted_sites ?? []).filter(({ deleted }) => isOver(deleted, now));
		if (over.length > 0) {
			await erase(
				project,
				over.map(({ locale }) => locale),
			);
		}
	});

export const registerDeletedSitesCleanup = (cleanup: Cleanup, project: Project) =>
	cleanup.daily(() => cleanDeletedSites(project));
