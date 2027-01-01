import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseDocument, stringify } from 'yaml';
import { z } from 'zod';
import { PAGES } from '../../admin-path.ts';
import { findOwner, openBlueprint, writeYaml } from '../blueprints/blueprint-files.ts';
import { allFields, entryBlueprintPath, readBlueprint } from '../blueprints/blueprint-read.ts';
import { type Blueprint } from '../blueprints/blueprint-schema.ts';
import {
	listCollections,
	routeAddress,
	routeSchema,
	type Collection,
} from '../storage/collections.ts';
import { exists } from './deleted-folders.ts';
import { EntryNotFoundError, invalid } from './entry-errors.ts';
import { listEntries, titleOf } from './entry-files.ts';
import type { Project } from './entry-types.ts';
import { listLiveEntries, requireLiveEntries } from './live-entries.ts';
import { readAddresses } from './addresses.ts';
import type { AffectedPage } from '../globals/global-impact-types.ts';
import { listSets, readSet } from '../globals/globals.ts';
import {
	fitErrors,
	listVariants,
	liveVariants,
	templateOf,
	TEMPLATES_KIND,
	variantFrom,
} from '../templates/templates.ts';
import { hashOf, inWriteQueue, readYaml, writeFileAtomic } from '../storage/files.ts';
import { listTaxonomies, readTermPages } from '../taxonomies/taxonomies.ts';
import type { MovedAddress } from './collection-changes-types.ts';

const title = z
	.string()
	.trim()
	.min(1, 'Title is required')
	.max(100, 'Use up to 100 characters')
	.regex(/^[^\p{Cc}]*$/u, 'Use one line');
const route = z
	.string()
	.trim()
	.max(200, 'The route is too long')
	.refine(
		(value) => value === '' || routeSchema.safeParse(value).success,
		'Use lowercase letters, digits and -, with {slug} at the end',
	)
	.transform((value) => value || undefined)
	.optional();

export const newCollectionSchema = z.strictObject({
	title,
	handle: z
		.string()
		.trim()
		.min(1, 'Handle is required')
		.max(60, 'Handle is too long')
		.regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, digits and _, starting with a letter'),
	/** Empty: entries have no public pages. */
	route,
	/** Handle of a collection whose blueprint is copied. */
	source: z.string().optional(),
});
export const collectionSettingsSchema = z.strictObject({
	title,
	route,
	seen: z.string(),
	/** `reviewed` of the addresses that the person saw. */
	reviewed: z.string().optional(),
	/** Handle of the template. Empty: the site has its own markup. Missing: as it is. */
	template: z.string().optional(),
	/** `reviewed` of the pages that get another look. */
	reviewedLook: z.string().optional(),
});

/** Live pages would move. The person has to see that first. */
export class RouteReviewError extends Error {
	override name = 'RouteReviewError';
	readonly moved: MovedAddress[];
	readonly reviewed: string;
	constructor(moved: MovedAddress[], reviewed: string) {
		super('The new route moves live pages');
		this.moved = moved;
		this.reviewed = reviewed;
	}
}

/** Live pages would look different. The person has to see that first. */
export class LookReviewError extends Error {
	override name = 'LookReviewError';
	readonly pages: AffectedPage[];
	readonly reviewed: string;
	constructor(pages: AffectedPage[], reviewed: string) {
		super('The new template changes live pages');
		this.pages = pages;
		this.reviewed = reviewed;
	}
}

export class CollectionChangedError extends Error {
	override name = 'CollectionChangedError';
}

export interface CollectionSettings {
	handle: string;
	title: string;
	/** Undefined for Pages, whose addresses come from the tree. */
	route: string | undefined;
	blueprint: { title: string; fields: number };
	/** Taxonomies that fields of the blueprint use. */
	taxonomies: { handle: string; title: string }[];
	/** Undefined: the site has its own markup. */
	template: string | undefined;
	/** Undefined without a route: there are no pages. */
	templates: { handle: string; title: string }[] | undefined;
	seen: string;
}

const pathOf = (root: string, handle: string) => join(root, 'collections', `${handle}.yaml`);

/** Two patterns that give one address to the same slug, and terms and pages in the way. */
async function requireFreeRoute(
	project: Project,
	handle: string,
	wanted: string | undefined,
): Promise<void> {
	if (!wanted) return;
	const { root, config } = project;
	// A page at the top level can have any slug.
	if (wanted === '/{slug}') {
		throw invalid('route', 'This is where pages are. Add a folder, such as /journal/{slug}');
	}
	for (const other of await listCollections(root)) {
		if (other.handle !== handle && other.handle !== PAGES && other.route === wanted) {
			throw invalid('route', `${other.title} already has this route`);
		}
	}
	for (const taxonomy of await listTaxonomies(root)) {
		if (taxonomy.route === wanted)
			throw invalid('route', `${taxonomy.title} already has this route`);
	}
	const prefixes = config.sites.map(({ locale }) =>
		routeAddress(config.sites, wanted, locale, 'x')!.slice(0, -1),
	);
	const taken = [
		...(await requireLiveEntries(project))
			.filter(({ entry }) => entry.collection !== handle)
			.map(({ address }) => address),
		...(await readTermPages(root, config)).keys(),
	].find((address) =>
		prefixes.some(
			(prefix) => address.startsWith(prefix) && !address.slice(prefix.length).includes('/'),
		),
	);
	if (taken) throw invalid('route', `${decodeURI(taken)} is already on the site under this route`);
}

/** Throws what stands in the way of a new collection. `isBegun`: its blueprint may be there. */
export async function requireFreeHandle(
	{ root }: Pick<Project, 'root'>,
	handle: string,
	isBegun = false,
): Promise<void> {
	const collections = await listCollections(root);
	// `deleted` is a part of addresses in the admin.
	if (handle === PAGES || handle === 'deleted' || handle === 'constructor') {
		throw invalid('handle', `“${handle}” is kept by the CMS. Use another handle.`);
	}
	if (collections.some((collection) => collection.handle === handle)) {
		throw invalid('handle', 'Another collection has this handle');
	}
	// Files of a collection that was removed by hand would come back to life here.
	if (
		(await exists(join(root, 'content', handle))) ||
		(await exists(join(root, 'content/.deleted', handle)))
	) {
		throw invalid('handle', `The folder content/${handle} already exists`);
	}
	const blueprints = join(root, 'blueprints/collections', handle);
	if (!isBegun && (await exists(blueprints))) {
		throw invalid('handle', `The folder blueprints/collections/${handle} already exists`);
	}
}

/** `begun`: the text of the blueprint, for work that a stop of the server can leave half done. */
export function createCollection(
	project: Project,
	{ title, handle, route, source }: z.infer<typeof newCollectionSchema>,
	begun?: string,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const collections = await listCollections(root);
		await requireFreeHandle(project, handle, begun !== undefined);
		await requireFreeRoute(project, handle, route);

		let text =
			begun ??
			stringify({
				title,
				fields: [
					{ handle: 'title', type: 'text', required: true },
					...(route ? [{ handle: 'slug', type: 'text', required: true }] : []),
				],
			});
		if (source !== undefined) {
			if (!collections.some((collection) => collection.handle === source)) {
				throw invalid('source', 'Choose a blueprint');
			}
			const owner = await findOwner(root, 'collections', source);
			const { draft, yaml } = await openBlueprint(root, owner);
			// A copy of the text, so comments and unknown settings come along.
			// Without a page there is nothing to compose.
			const fields = draft.fields.filter(({ type }) => route || type !== 'visual_editor');
			text = writeYaml(owner, yaml, { ...draft, title, fields });
		}
		const collection: Collection = { title, handle, blueprint: handle, route };
		// The blueprint first: a collection without one stops the pages that list collections.
		await writeFileAtomic(entryBlueprintPath(root, collection), text);
		await writeFileAtomic(
			pathOf(root, handle),
			stringify({ title, blueprint: handle, ...(route && { route }) }),
		);
	});
}

/** Expects a collection that exists. */
export async function readSettings(
	{ root }: Project,
	collection: Collection,
	{ title: blueprint, fields }: Blueprint,
): Promise<CollectionSettings> {
	const file = await readYaml(pathOf(root, collection.handle), z.unknown());
	if (!file) throw new EntryNotFoundError('Collection not found');
	const used = new Set(
		allFields(fields).flatMap((field) => (field.type === 'taxonomy' ? [field.taxonomy] : [])),
	);
	return {
		handle: collection.handle,
		title: collection.title,
		route: collection.handle === PAGES ? undefined : collection.route,
		blueprint: { title: blueprint, fields: fields.length },
		taxonomies: (await listTaxonomies(root))
			.filter(({ handle }) => used.has(handle))
			.map(({ handle, title }) => ({ handle, title })),
		template: collection.template,
		templates: collection.route
			? (await listSets(root, TEMPLATES_KIND)).map(({ handle, title }) => ({ handle, title }))
			: undefined,
		seen: file.version,
	};
}

/** What the route does to live entries. Two of them cannot end up at one address. */
async function findMoved(
	project: Project,
	collection: Collection,
	route: string | undefined,
): Promise<MovedAddress[]> {
	const { root } = project;
	const entries = await listEntries(root, collection.handle);
	const now = await readAddresses(project, collection, undefined, entries);
	const next = await readAddresses(project, { ...collection, route }, undefined, entries);
	const moved: MovedAddress[] = [];
	const taken = new Map<string, string>();
	for (const entry of entries) {
		const { key, locale, live } = entry;
		if (!live) continue;
		const from = now.live(entry, live.data.slug);
		const to = next.live(entry, live.data.slug);
		const title = titleOf(entry);
		const other = to && taken.get(to);
		if (other) throw invalid('route', `${title} and ${other} would both be at ${decodeURI(to)}`);
		if (to) taken.set(to, title);
		if (from !== to) moved.push({ key, locale, title, from, to });
	}
	return moved;
}

/** Live pages that another template changes. Those with a template of their own stay. */
async function findRestyled(
	project: Project,
	collection: Collection,
	template: string | undefined,
): Promise<AffectedPage[]> {
	const { root } = project;
	const read = async (handle: string | undefined) =>
		liveVariants(handle ? await listVariants(root, TEMPLATES_KIND, handle) : new Map());
	const [now, next] = [await read(collection.template), await read(template)];
	return (await listLiveEntries(project)).flatMap(({ entry, address }) => {
		const { data, key, locale } = entry;
		if (entry.collection !== collection.handle) return [];
		const isOwn = templateOf({ handle: collection.handle }, data) !== undefined;
		const hasLook = variantFrom(now, data) ?? variantFrom(next, data);
		return isOwn || !hasLook ? [] : [{ title: data.title || key, address, locale }];
	});
}
/** Shows the pages first. A template that lacks a source in these entries is refused. */
async function requireTemplate(
	project: Project,
	collection: Collection,
	template: string | undefined,
	reviewed: string | undefined,
): Promise<void> {
	if (template) {
		if (!(await readSet(project.root, TEMPLATES_KIND, template))) {
			throw invalid('template', 'Choose a template');
		}
		const { fields } = await readBlueprint(project.root, collection);
		const [message] = await fitErrors(project, template, fields);
		if (message) throw invalid('template', message);
	}
	const pages = await findRestyled(project, collection, template);
	const token = hashOf(JSON.stringify([template, pages]));
	if (pages.length > 0 && reviewed !== token) throw new LookReviewError(pages, token);
}

export function saveSettings(
	project: Project,
	handle: string,
	{
		title,
		route,
		seen,
		reviewed,
		template,
		reviewedLook,
	}: z.infer<typeof collectionSettingsSchema>,
): Promise<void> {
	return inWriteQueue(async () => {
		const { root } = project;
		const collection = (await listCollections(root)).find((one) => one.handle === handle);
		const path = pathOf(root, handle);
		const file = await readYaml(path, z.unknown());
		if (!collection || !file) throw new EntryNotFoundError('Collection not found');
		if (file.version !== seen) throw new CollectionChangedError('The settings changed');
		const isMoved = handle !== PAGES && route !== collection.route;
		if (isMoved && !route) {
			const { fields } = await readBlueprint(root, collection);
			const editor = fields.find(({ type }) => type === 'visual_editor');
			const message = `The blueprint has the field ${editor?.label}, which needs a page. Remove it first`;
			if (editor) throw invalid('route', message);
		}
		if (isMoved) {
			await requireFreeRoute(project, handle, route);
			const moved = await findMoved(project, collection, route);
			const token = hashOf(JSON.stringify([route, moved.map(({ from, to }) => [from, to])]));
			if (moved.length > 0 && reviewed !== token) throw new RouteReviewError(moved, token);
		}
		const isRestyled =
			template !== undefined &&
			collection.route !== undefined &&
			(template || undefined) !== collection.template;
		if (isRestyled) {
			await requireTemplate(project, collection, template || undefined, reviewedLook);
		}
		if (title === collection.title && !isMoved && !isRestyled) return;
		const document = parseDocument(await readFile(path, 'utf8'));
		if (title !== collection.title) document.set('title', title);
		if (isMoved && route) document.set('route', route);
		else if (isMoved) document.delete('route');
		if (isRestyled && template) document.set('template', template);
		else if (isRestyled) document.delete('template');
		await writeFileAtomic(path, document.toString({ lineWidth: 0 }));
	});
}
