import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { assetUses, isImage, type AssetType, type AssetUse } from '../../asset-types.ts';
import { socialImages, socialTexts } from '../../field-types.ts';
import { NO_DEFAULT, visibilitySettings, type ImagePreview } from '../../indexing.ts';
import { siteSchemas } from '../../schema-config.ts';
import { siteSchemaNames } from '../../schema-names.ts';
import type { Texts } from '../../taxonomy.ts';
import { can, canSection, type Access } from '../access/access.ts';
import { findAssets } from '../assets/assets.ts';
import type { Auth } from '../access/auth.ts';
import { readBlueprint, readTaxonomyFields } from '../blueprints/blueprint-read.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { listCollections, type SeoDefaults } from '../storage/collections.ts';
import { InvalidFieldsError, invalid } from '../content/entry-errors.ts';
import { listLiveEntries } from '../content/live-entries.ts';
import { type Project } from '../content/entry-files.ts';
import { hashOf, inWriteQueue, readYaml, writeAll } from '../storage/files.ts';
import { requireEditor } from '../templates/leases.ts';
import { showTerm } from '../taxonomies/public-terms.ts';
import { describePages, type SiteMetadata } from './seo.ts';
import { isSameOwner, ownerOf, type SeoSubject } from './seo-owners.ts';
import { listVariables, variablesIn } from './seo-variables.ts';
import { PARAGRAPH } from './seo-texts.ts';
import type { SeoOwner, SeoVariable } from './seo-types.ts';
import {
	ownerPath,
	readSeo,
	seoPath,
	seoTexts,
	serializeOwner,
	serializeSeo,
	type SeoSettings,
	type SeoText,
	type XCard,
} from './seo-settings.ts';
import { checkMap, checkSchema } from './schema-sources.ts';
import { flattenSchemas } from './structured-data.ts';
import type { SchemaMap } from './structured-data-types.ts';
import { robotsProblem } from './robots.ts';
import { conflictsIn, isIndexingLocked, ownerId, readSiteIndex } from './site-index.ts';
import { listTaxonomies, readTermPages, textsOf } from '../taxonomies/taxonomies.ts';
import { noteOutdated } from '../taxonomies/taxonomy-changes.ts';
import type { SeoFieldChoice } from './seo-changes-types.ts';

/** The settings have one editor at a time. */
export const SEO_AREA = { area: 'seo' };
export const SEO_KEY = 'settings';

export interface SeoChanges {
	/** By text and locale. An empty one removes the text. */
	texts?: Partial<Record<SeoText, Record<string, string>>> | undefined;
	description_fallback?: boolean | undefined;
	favicon?: { asset: string }[] | undefined;
	verification?: { name: string; content: string }[] | undefined;
	social_image?: AssetUse[] | undefined;
	x_image?: AssetUse[] | undefined;
	x_card?: XCard | undefined;
	/** An empty one removes it. */
	x_account?: string | undefined;
	index?: boolean | undefined;
	follow?: boolean | undefined;
	image_index?: boolean | undefined;
	snippets?: boolean | undefined;
	image_preview?: ImagePreview | undefined;
	hreflang?: boolean | undefined;
	default_locale?: string | undefined;
	hreflang_exclude?: string[] | undefined;
	sitemap?: boolean | undefined;
	sitemap_exclude?: string[] | undefined;
	robots?: string | undefined;
	/** Sources by property. An empty one turns the schema off. */
	organization?: SchemaMap | undefined;
	website?: SchemaMap | undefined;
}

/** The settings are not those that the change was made from. */
export class SeoChangedError extends Error {
	override name = 'SeoChangedError';
}
/** Nobody has looked at what the change does to the site, or it does something else by now. */
export class ReviewError extends Error {
	override name = 'ReviewError';
	readonly review: SeoReview;
	/** The person has seen another one. */
	readonly isStale: boolean;
	constructor(review: SeoReview, isStale: boolean) {
		super(isStale ? 'The review is out of date' : 'Look at the changes first');
		this.review = review;
		this.isStale = isStale;
	}
}

/** A page that anyone can open now. */
interface SeoPage {
	address: string;
	title: string;
	subject: SeoSubject;
	/** Collection or taxonomy. */
	source: string;
	mayView: boolean;
}
/** By address: the first page there wins, as on the site. */
export async function listSeoPages(
	project: Project,
	access: Access,
	owner?: SeoOwner,
): Promise<SeoPage[]> {
	const { root, config } = project;
	const pages = new Map<string, SeoPage>();
	const titles = new Map((await listCollections(root)).map((one) => [one.handle, one.title]));
	for (const { entry, address } of await listLiveEntries(project)) {
		if (pages.has(address)) continue;
		pages.set(address, {
			address,
			title: entry.data.title || entry.key,
			subject: entry,
			source: titles.get(entry.collection)!,
			mayView: can(access, 'view', entry.collection, entry.locale),
		});
	}
	const seesTerms = canSection(access, 'taxonomies', 'view');
	for (const [address, { taxonomy, term, locale }] of await readTermPages(root, config)) {
		if (pages.has(address)) continue;
		const subject = { ...showTerm(project, taxonomy, term, locale), locale };
		pages.set(address, {
			address,
			title: subject.title,
			subject,
			source: taxonomy.title,
			mayView: seesTerms,
		});
	}
	const all = [...pages.values()];
	return owner ? all.filter(({ subject }) => isSameOwner(ownerOf(subject), owner)) : all;
}

export interface PageTexts {
	title: string;
	description: string;
}
interface Row {
	label: string;
	before: string;
	after: string;
}
export interface SeoReview {
	/** Sent back with the change. */
	seen: string;
	/** Published pages that change. Pages that the person may not see are only counted. */
	total: number;
	hidden: number;
	/** What the change does to the whole site. */
	notes: string[];
	groups: { title: string; pages: number }[];
	/** Not all of them when there are many. */
	pages: {
		address: string;
		title: string;
		source: string;
		before: PageTexts;
		after: PageTexts;
		/** What only social networks show. */
		social: Row[];
		/** What only robots read. */
		indexing: Row[];
	}[];
}
const MOST_PAGES = 100;

const textsIn = ({ title, description = '' }: SiteMetadata): PageTexts => ({ title, description });

type Describer = ReturnType<typeof describePages>;
/** What changes in the cards besides what the texts for search engines tell already. */
async function compareCards(
	subject: SeoSubject,
	was: Describer,
	will: Describer,
	search: { before: PageTexts; after: PageTexts },
): Promise<Row[]> {
	const read = async (from: Describer, reader: 'social' | 'x') => {
		const { title, description, image } = await from.card(subject, reader);
		return { title, description, image: image?.file.name ?? '', src: image?.image.src };
	};
	const rows: Row[] = [];
	type Known = Partial<Record<'title' | 'description' | 'image' | 'src', string | undefined>>;
	let known: { before: Known; after: Known } = search;
	for (const [reader, name] of [
		['social', 'Social'],
		['x', 'X'],
	] as const) {
		const before = await read(was, reader);
		const after = await read(will, reader);
		for (const part of ['title', 'description', 'image'] as const) {
			const key = part === 'image' ? 'src' : part;
			if (before[key] === after[key]) continue;
			// X repeats Open Graph, and Open Graph repeats what search engines show.
			if (before[key] === known.before[key] && after[key] === known.after[key]) continue;
			const isCut = before[part] === after[part];
			const now = isCut ? `${after[part]}, another crop` : after[part];
			rows.push({ label: `${name} ${part}`, before: before[part], after: now });
		}
		known = { before, after };
	}
	const [from, to] = [was.xSettings(), will.xSettings()];
	if (from.card !== to.card) {
		rows.push({ label: 'X card', before: cardNames[from.card], after: cardNames[to.card] });
	}
	if (from.account !== to.account) {
		rows.push({ label: 'X account', before: from.account ?? '', after: to.account ?? '' });
	}
	return rows;
}
const cardNames: Record<XCard, string> = {
	summary_large_image: 'Summary with large image',
	summary: 'Summary',
};

function compareIndexing(from: SiteMetadata, to: SiteMetadata): Row[] {
	const show = ({ robots, alternates }: SiteMetadata) => [
		['Robots', robots],
		['Languages', alternates.map(({ locale }) => locale).join(', ')],
	];
	const after = show(to);
	const rows = show(from).flatMap(([label, before], at) =>
		before === after[at]![1] ? [] : [{ label: label!, before: before!, after: after[at]![1]! }],
	);
	const [was, will] = [flattenSchemas(from.schemas), flattenSchemas(to.schemas)];
	for (const label of new Set([...was.keys(), ...will.keys()])) {
		const [before = '', after = ''] = [was.get(label), will.get(label)];
		if (before !== after) rows.push({ label, before, after });
	}
	return rows;
}

/** Compares what every page, or every one of the owner, says before and after. */
async function reviewSeo(
	project: Project,
	access: Access,
	/** Everything that the change starts from and leads to. Another one needs another review. */
	basis: unknown,
	was: ReturnType<typeof describePages>,
	will: ReturnType<typeof describePages>,
	{ owner, notes = [] }: { owner?: SeoOwner; notes?: string[] } = {},
): Promise<SeoReview> {
	const changed: { page: SeoPage; from: SiteMetadata; to: SiteMetadata }[] = [];
	for (const page of await listSeoPages(project, access, owner)) {
		const from = await was.metadata(page.subject);
		const to = await will.metadata(page.subject);
		if (!isDeepStrictEqual(from, to)) changed.push({ page, from, to });
	}
	const visible = changed.filter(({ page }) => page.mayView);
	const groups = new Map<string, number>();
	for (const { page } of visible) groups.set(page.source, (groups.get(page.source) ?? 0) + 1);
	return {
		seen: hashOf(
			JSON.stringify([basis, notes, changed.map(({ page, from, to }) => [page.address, from, to])]),
		),
		total: changed.length,
		hidden: changed.length - visible.length,
		notes,
		groups: [...groups].map(([title, pages]) => ({ title, pages })),
		pages: await Promise.all(
			visible.slice(0, MOST_PAGES).map(async ({ page, from, to }) => {
				const { address, title, source, subject } = page;
				const texts = { before: textsIn(from), after: textsIn(to) };
				const social = await compareCards(subject, was, will, texts);
				const indexing = compareIndexing(from, to);
				return { address, title, source, ...texts, social, indexing };
			}),
		),
	};
}

function requireSeen(review: SeoReview, seen: string | undefined) {
	const isSmall = review.total === 0 && review.notes.length === 0;
	if (!isSmall && review.seen !== seen) throw new ReviewError(review, seen !== undefined);
}

/** A variable that was there before stays, even when it is closed to the person. */
function templateErrors(
	handle: string,
	text: string,
	former: string | undefined,
	variables: readonly SeoVariable[],
): FieldError[] {
	const known = [...variables.map(({ name }) => name), ...variablesIn(former ?? '')];
	const wrong = variablesIn(text).find((one) => !known.includes(one));
	// The same words for a variable that is closed to the person.
	const message = `There is no variable {${wrong}}. Remove it or choose another one`;
	return wrong ? [{ handle, message }] : [];
}
/** Undefined without any text. */
function mergeTexts(former: Texts, edited: Texts = {}): Texts | undefined {
	const all = Object.entries({ ...former, ...edited }).filter(([, text]) => text);
	return all.length > 0 ? Object.fromEntries(all) : undefined;
}

/** A new picture must be one of the library. */
/** Only a new choice is checked: a file that is gone is no reason to refuse the rest. */
export async function imageErrors(
	{ root }: Pick<Project, 'root'>,
	name: string,
	next: readonly AssetUse[] | undefined,
	former: unknown,
): Promise<FieldError[]> {
	const [use] = next ?? [];
	if (!use || assetUses(former)[0]?.asset === use.asset) return [];
	const file = (await findAssets(root, new Set([use.asset]))).get(use.asset);
	if (file && isImage(file.type)) return [];
	return [{ handle: name, message: 'Choose an image from the library' }];
}

/** The settings with the change. Throws when something in it is wrong. */
export async function applySeo(
	project: Project,
	access: Access,
	before: SeoSettings,
	{ texts = {}, ...shared }: SeoChanges,
	confirmed: Record<string, readonly string[]> = {},
): Promise<SeoSettings> {
	const locales = project.config.sites.map(({ locale }) => locale);
	const next: SeoSettings = { ...before };
	const errors: FieldError[] = [];
	const variables = await listVariables(project, access);
	for (const name of seoTexts) {
		const former = textsOf(before, name);
		for (const [locale, text] of Object.entries(texts[name] ?? {})) {
			if (!locales.includes(locale)) throw invalid(name, 'The site has no such locale');
			if (name === 'site_name') continue;
			errors.push(...templateErrors(`${name}.${locale}`, text, former[locale], variables));
		}
		const all = mergeTexts(former, texts[name]);
		if (all) next[name] = all;
		else delete next[name];
	}
	for (const [name, value] of Object.entries(shared)) {
		if (value !== undefined) next[name] = value;
	}
	for (const name of ['favicon', ...socialImages] as const) {
		errors.push(...(await imageErrors(project, name, shared[name], before[name])));
	}
	errors.push(...(await indexErrors(project, access, before, shared)));
	for (const name of siteSchemaNames) {
		const map = shared[name];
		if (!map) continue;
		const isOff = Object.values(map).every((source) => !source);
		if (isOff) delete next[name];
		else {
			const schema = siteSchemas[name];
			next[name] = await checkMap(project, access, name, schema, map, before[name], errors);
		}
	}
	// What says nothing is not in the file.
	for (const name of socialImages) if (next[name]?.length === 0) delete next[name];
	if (!next.x_account) delete next.x_account;
	for (const name of ['index', 'follow', 'image_index', 'snippets', 'hreflang', 'sitemap'] as const)
		if (next[name]) delete next[name];
	if (next.image_preview === 'large') delete next.image_preview;
	if (next.default_locale === locales[0]) delete next.default_locale;
	for (const name of ['hreflang_exclude', 'sitemap_exclude'] as const) {
		if (next[name]?.length === 0) delete next[name];
		else if (next[name]) next[name] = [...new Set(next[name])].sort();
	}
	if (!next.robots) delete next.robots;
	if (errors.length > 0) throw new InvalidFieldsError(errors);
	return noteOutdated(
		project,
		before,
		next,
		texts as Record<string, Record<string, string>>,
		confirmed,
	);
}

/** Mistakes on the tab Indexing. */
async function indexErrors(
	project: Project,
	access: Access,
	before: SeoSettings,
	changes: Omit<SeoChanges, 'texts'>,
): Promise<FieldError[]> {
	const { default_locale, hreflang_exclude = [], sitemap_exclude = [], robots } = changes;
	const errors: FieldError[] = [];
	const add = (handle: string, message: string) => errors.push({ handle, message });
	if (isIndexingLocked()) {
		// Nobody would see what it does: the file goes to the open site through Git.
		const [locked] = visibilitySettings.filter((name) => changes[name] !== undefined);
		if (locked) add(locked, 'The environment prevents indexing on this site');
	}
	const locales = project.config.sites.map(({ locale }) => locale);
	if (default_locale && ![...locales, NO_DEFAULT].includes(default_locale)) {
		add('default_locale', 'The site has no such locale');
	}
	if (hreflang_exclude.some((locale) => !locales.includes(locale))) {
		add('hreflang_exclude', 'The site has no such locale');
	}
	const owners = [
		...(await listOwners(project, access)).map(ownerId),
		...(before.sitemap_exclude ?? []),
	];
	if (sitemap_exclude.some((id) => !owners.includes(id))) {
		add('sitemap_exclude', 'There is no such collection');
	}
	const problem = robots && robotsProblem(robots);
	if (problem) add('robots', problem);
	return errors;
}
/** What needs a look although no page says anything else. */
async function siteNotes(project: Project, before: SeoSettings, after: SeoSettings) {
	const notes: string[] = [];
	if (before.index !== false && after.index === false) {
		const { pages } = await readSiteIndex(project, after);
		if (pages.size > 0) notes.push('Published pages may disappear from search results');
	}
	if (before.robots !== after.robots) {
		const known = await conflictsIn(project, before);
		const found = await conflictsIn(project, after);
		notes.push(...found.filter((one) => !known.includes(one)).map((one) => `robots.txt: ${one}`));
	}
	return notes;
}

/** Writes at once when no published page changes. Otherwise the person has to see it first. */
export function saveSeo(
	project: Project,
	people: Pick<Auth, 'account'>,
	access: Access,
	userId: string,
	changes: SeoChanges,
	confirmed: Record<string, readonly string[]>,
	version: string | undefined,
	seen: string | undefined,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		requireEditor(root, SEO_AREA, SEO_KEY, userId);
		const current = await readSeo(root);
		if (current.version !== version) throw new SeoChangedError('The settings changed');
		const next = await applySeo(project, access, current.data, changes, confirmed);
		const review = await reviewSeo(
			project,
			access,
			[version, serializeSeo(next)],
			describePages(project, people, current.data),
			describePages(project, people, next),
			{ notes: await siteNotes(project, current.data, next) },
		);
		requireSeen(review, seen);
		await writeAll([{ path: seoPath(root), version, text: serializeSeo(next) }]);
	});
}

/** A collection or a taxonomy with the settings of its pages. */
export interface OwnerSeo extends SeoOwner {
	title: string;
	/** Undefined: there are no pages, so there is nothing to set. */
	route: string | undefined;
	defaults: SeoDefaults;
}
/** Those that the person may see. */
export async function listOwners({ root, config }: Project, access: Access): Promise<OwnerSeo[]> {
	const isOpen = ({ handle }: { handle: string }) =>
		config.sites.some(({ locale }) => can(access, 'view', handle, locale));
	const collections = (await listCollections(root)).filter(isOpen);
	const taxonomies = canSection(access, 'taxonomies', 'view') ? await listTaxonomies(root) : [];
	const show =
		(kind: SeoOwner['kind']) =>
		({ handle, title, route, seo = {} }: (typeof collections | typeof taxonomies)[number]) => ({
			kind,
			handle,
			title,
			route,
			defaults: seo,
		});
	const byTitle = (a: { title: string }, b: { title: string }) =>
		a.title.localeCompare(b.title, 'en');
	return [
		...collections.sort(byTitle).map(show('collections')),
		...taxonomies.sort(byTitle).map(show('taxonomies')),
	];
}

/** What can describe a page of the owner. */
export async function listSources(
	{ root }: Project,
	{ kind, handle }: SeoOwner,
): Promise<SeoFieldChoice[]> {
	const collection = (await listCollections(root)).find((one) => one.handle === handle);
	const fields =
		kind === 'taxonomies'
			? await readTaxonomyFields(root, handle)
			: collection
				? (await readBlueprint(root, collection)).fields
				: [];
	const types = kind === 'taxonomies' ? ['text', 'textarea'] : ['text', 'textarea', 'rich_text'];
	const hasParagraphs =
		kind === 'collections' &&
		fields.some(({ type }) => type === 'rich_text' || type === 'visual_editor');
	return [
		...fields
			.filter(({ type, system }) => types.includes(type) && !system)
			.map(({ handle: value, label }) => ({ value, label })),
		...(hasParagraphs ? [{ value: PARAGRAPH, label: 'First text paragraph' }] : []),
	];
}

/** Fields that can give a picture to a page of the owner. Terms have none. */
export async function listImageSources(
	{ root }: Project,
	{ kind, handle }: SeoOwner,
): Promise<SeoFieldChoice[]> {
	const collection = (await listCollections(root)).find((one) => one.handle === handle);
	if (kind === 'taxonomies' || !collection) return [];
	return (await readBlueprint(root, collection)).fields
		.filter((field) => field.type === 'assets' && !field.system && takesImages(field.types))
		.map(({ handle: value, label }) => ({ value, label }));
}
const takesImages = (types: readonly AssetType[] | undefined) => !types || types.some(isImage);

export const ownerTexts = ['title', ...socialTexts] as const;
export type OwnerText = (typeof ownerTexts)[number];
export interface DefaultsChanges {
	fields?: boolean | undefined;
	/** `false` closes pages of the owner to search engines, or the links on them. */
	index?: boolean | undefined;
	follow?: boolean | undefined;
	/** By template and locale. An empty one removes the template. */
	texts?: Partial<Record<OwnerText, Record<string, string>>> | undefined;
	description?: string[] | undefined;
	images?: string[] | undefined;
	social_image?: AssetUse[] | undefined;
	x_image?: AssetUse[] | undefined;
	/** Without a type its pages have none. */
	schema?: { type: string; map: SchemaMap } | undefined;
}
/** The settings of the owner with the change. Throws when something in it is wrong. */
export async function applyDefaults(
	project: Project,
	access: Access,
	owner: OwnerSeo,
	{ fields, index, follow, texts = {}, description, images, schema, ...pictures }: DefaultsChanges,
	confirmed: Record<string, readonly string[]> = {},
): Promise<SeoDefaults> {
	const before = owner.defaults;
	const next: SeoDefaults = { ...before };
	const errors: FieldError[] = [];
	const variables = await listVariables(project, access, owner);
	for (const name of ownerTexts) {
		const former = textsOf(before, name);
		for (const [locale, text] of Object.entries(texts[name] ?? {})) {
			if (!project.config.sites.some((site) => site.locale === locale)) {
				throw invalid(name, 'The site has no such locale');
			}
			errors.push(...templateErrors(`${name}.${locale}`, text, former[locale], variables));
		}
		const all = mergeTexts(former, texts[name]);
		if (all) next[name] = all;
		else delete next[name];
	}
	for (const [name, list, choices] of [
		['description', description, await listSources(project, owner)],
		['images', images, await listImageSources(project, owner)],
	] as const) {
		if (!list) continue;
		const known = [...choices.map(({ value }) => value), ...(before[name] ?? [])];
		list.forEach((source, at) => {
			const isRepeated = list.indexOf(source) !== at;
			const message = isRepeated ? 'This source is already in the list' : 'Choose a source';
			if (isRepeated || !known.includes(source)) errors.push({ handle: `${name}.${at}`, message });
		});
		if (list.length > 0) next[name] = list;
		else delete next[name];
	}
	for (const name of socialImages) {
		const picture = pictures[name];
		if (!picture) continue;
		errors.push(...(await imageErrors(project, name, picture, before[name])));
		if (picture.length > 0) next[name] = picture.map((use) => ({ ...use }));
		else delete next[name];
	}
	if (schema) {
		const checked = await checkSchema(project, access, owner, schema, before.schema, errors);
		if (checked) next.schema = checked;
		else delete next.schema;
	}
	for (const [name, value] of Object.entries({ fields, index, follow })) {
		if (value === false) next[name] = false;
		else if (value) delete next[name];
	}
	if (errors.length > 0) throw new InvalidFieldsError(errors);
	return noteOutdated(
		project,
		before,
		next,
		texts as Record<string, Record<string, string>>,
		confirmed,
	);
}

/** Undefined without the file. */
export const ownerVersion = async (root: string, owner: SeoOwner) =>
	(await readYaml(ownerPath(root, owner), z.unknown()))?.version;

/** The same review as for the site. The settings of the site are not touched. */
export function saveDefaults(
	project: Project,
	people: Pick<Auth, 'account'>,
	access: Access,
	{ kind, handle }: SeoOwner,
	changes: DefaultsChanges,
	confirmed: Record<string, readonly string[]>,
	version: string,
	seen: string | undefined,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const owner = (await listOwners(project, access)).find((one) =>
			isSameOwner(one, { kind, handle }),
		);
		if (!owner?.route || (await ownerVersion(root, owner)) !== version) {
			throw new SeoChangedError('The settings changed');
		}
		const next = await applyDefaults(project, access, owner, changes, confirmed);
		const { data: settings } = await readSeo(root);
		const review = await reviewSeo(
			project,
			access,
			[version, next],
			describePages(project, people, settings),
			describePages(project, people, settings, { owner, defaults: next }),
			{ owner },
		);
		requireSeen(review, seen);
		const path = ownerPath(root, owner);
		await writeAll([{ path, version, text: await serializeOwner(root, owner, next) }]);
	});
}
