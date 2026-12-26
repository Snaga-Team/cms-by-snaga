import { join } from 'node:path';
import { PAGES } from '../../admin-path.ts';
import {
	allBindings,
	bindingErrors,
	SEARCH_LIST,
	searchFields,
	type ListFields,
	type SourceFields,
} from '../../bindings.ts';
import {
	bodyErrors,
	CHILDREN,
	COLLECTION_LIST,
	compositionProblem,
	isComposition,
	own,
	sectionsIn,
	SHARED,
	elementsIn,
	withBody,
	type Components,
	type CompositionNode,
	withoutPageBody,
} from '../../composition.ts';
import { findAssets } from '../assets/assets.ts';
import { readBlueprint, readGlobalBlueprint } from '../blueprints/blueprint-read.ts';
import { type Blueprint, type Field } from '../blueprints/blueprint-schema.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { listCollections, type Collection } from '../storage/collections.ts';
import { componentsOf } from '../visual/components.ts';
import {
	listEntries,
	loadVersions,
	originOf,
	titleOf,
	type Entry,
	type EntryData,
	type Project,
} from '../content/entry-files.ts';
import type { Versions } from '../content/entry-types.ts';
import { readPublic, readYaml, readYamlCached } from '../storage/files.ts';
import { sharedStyleErrors } from '../styles/shared-styles.ts';
import {
	GLOBAL_SETS,
	listSets,
	listVersions,
	readSet,
	valuesPath,
	type SetKind,
} from '../globals/globals.ts';
import { errorLog } from '../log.ts';
import type { LayoutChoices, SectionChoice } from './templates-types.ts';

const logError = errorLog('Templates');

/**
 * A template says how pages of a collection look: elements around Body, the place where each entry puts
 * its own. It is one folder, `templates/<handle>`: `template.yaml` names it, `<variant>.yaml` is a
 * published variant and `<variant>.draft.yaml` a working one. Where global sets have locales, a
 * template has variants.
 *
 * A shared section is kept the same way, in `sections/<handle>`. Its elements stand wherever a page or
 * a template has the element `SHARED` with its handle.
 */
export const DEFAULT = 'default';
const KEPT = ['template', 'section', 'deleted', 'constructor'];
export const isVariantHandle = (name: string) =>
	/^[a-z][a-z0-9_]*$/.test(name) && !KEPT.includes(name);

export interface LayoutKind extends SetKind {
	area: 'templates' | 'sections';
	/** What the elements can be. */
	components(root: string): Components;
	/** Rules of the whole. Everything else is checked by the blueprint. */
	rules(nodes: readonly CompositionNode[], mode: 'draft' | 'publish'): FieldError[];
}

const variantFields = (components: Components): Field[] => [
	{
		handle: 'title',
		label: 'Title',
		type: 'text',
		required: true,
		localizable: true,
		system: true,
	},
	{
		handle: 'editor',
		label: 'Layout',
		type: 'visual_editor',
		required: false,
		localizable: true,
		components,
	},
];
export const readVariantBlueprint = (root: string, kind: LayoutKind): Blueprint => ({
	title: kind.thing,
	fields: variantFields(kind.components(root)),
});

const layoutKind = (own: Omit<LayoutKind, 'readBlueprint' | 'check' | 'describe'>): LayoutKind => ({
	...own,
	readBlueprint: async (root) => ({
		title: own.thing,
		fields: variantFields(own.components(root)),
	}),
	check: async (_root, _handle, data) => own.rules(nodesOf(data), 'draft').map(onField('editor')),
	describe: async (_project, _access, _locale, _before, _after, changes) => changes,
});
export const TEMPLATES_KIND = layoutKind({
	area: 'templates',
	file: 'template.yaml',
	part: /^(?!template$)[a-z][a-z0-9_]*$/,
	thing: 'template',
	components: (root) => withBody(componentsOf(root)),
	rules: bodyErrors,
});
export const SECTIONS_KIND = layoutKind({
	area: 'sections',
	file: 'section.yaml',
	part: /^(?!section$)[a-z][a-z0-9_]*$/,
	thing: 'shared section',
	components: (root) => withoutPageBody(componentsOf(root)),
	rules: (nodes, mode) => {
		// One could lead back to itself, and a page would never end.
		const inside = elementsIn(nodes).find(({ node }) => node.component === SHARED);
		if (inside) {
			const message = 'A shared section cannot have another one inside';
			return [{ handle: inside.node.id, message }];
		}
		return mode === 'publish' && nodes.length === 0
			? [{ handle: '', message: 'Add an element: the section is empty' }]
			: [];
	},
});

export const nodesOf = ({ editor }: EntryData): CompositionNode[] =>
	isComposition(editor) ? editor : [];
export const layoutErrors = (
	kind: LayoutKind,
	data: EntryData,
	mode: 'draft' | 'publish',
): FieldError[] => kind.rules(nodesOf(data), mode).map(onField('editor'));
const onField =
	(field: string) =>
	({ handle, message }: FieldError): FieldError => ({
		handle: handle ? `${field}.${handle}` : field,
		message,
	});

export const loadVariant = (
	root: string,
	kind: LayoutKind,
	handle: string,
	variant: string,
	read: typeof readYaml = readYaml,
): Promise<Versions | undefined> =>
	loadVersions((version) => valuesPath(root, kind, handle, variant, version), read);

/** By handle, Default first. */
export async function listVariants(
	root: string,
	kind: LayoutKind,
	handle: string,
	read: typeof readYaml = readYamlCached,
): Promise<Map<string, Versions>> {
	const found = [...(await listVersions(root, kind, handle, read))];
	const order = (name: string) => (name === DEFAULT ? '' : name);
	return new Map(found.sort(([a], [b]) => (order(a) < order(b) ? -1 : 1)));
}
export const liveVariants = (variants: ReadonlyMap<string, Versions>): Set<string> =>
	new Set([...variants].flatMap(([handle, { live }]) => (live ? [handle] : [])));
export const titleOfVariant = (handle: string, { draft, live }: Versions): string =>
	String((live ?? draft)?.data.title || handle);

/** Handles of the menus that the elements show. */
const menusIn = (components: Components, nodes: readonly CompositionNode[]): string[] => [
	...new Set(
		elementsIn(nodes).flatMap(({ node }) =>
			(own(components, node.component)?.fields ?? []).flatMap(({ type, handle }) => {
				const value = own(node.props ?? {}, handle);
				return type === 'menu' && typeof value === 'string' ? [value] : [];
			}),
		),
	),
];

const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
/** Handle of the template of an entry. Only a page can choose it. */
export const templateOf = (
	{ handle, template }: Pick<Collection, 'handle' | 'template'>,
	data: EntryData,
): string | undefined => (handle === PAGES && text(data.template)) || template;
/** The variant that an entry asks for. */
export const variantOf = ({ layout }: EntryData): string => text(layout) ?? DEFAULT;
/** Without the wanted one it is Default. */
export const liveVariant = (live: ReadonlySet<string>, wanted: string = DEFAULT) =>
	[wanted, DEFAULT].find((name) => live.has(name));
/** The one it gets. */
export const variantFrom = (live: ReadonlySet<string>, data: EntryData): string | undefined =>
	liveVariant(live, variantOf(data));

/** Elements of a published section. Undefined when the site has nothing to show in this place. */
export async function findSection(
	root: string,
	handle: string,
	wanted: string | undefined,
): Promise<CompositionNode[] | undefined> {
	if (!(await readSet(root, SECTIONS_KIND, handle, readPublic))) return undefined;
	const variants = await listVariants(root, SECTIONS_KIND, handle, readPublic);
	const variant = liveVariant(liveVariants(variants), wanted);
	return variant === undefined ? undefined : nodesOf(variants.get(variant)!.live!.data);
}

/** Shared sections that are not there, so pages with these elements cannot go live. */
export async function sectionErrors(
	root: string,
	field: string,
	nodes: readonly CompositionNode[],
): Promise<FieldError[]> {
	const errors: FieldError[] = [];
	for (const { node, section, variant } of sectionsIn(nodes)) {
		const set = await readSet(root, SECTIONS_KIND, section);
		const live = set && liveVariants(await listVariants(root, SECTIONS_KIND, section, readYaml));
		const name = set?.title ?? section;
		const message = !live
			? `The shared section “${name}” is gone`
			: !live.has(DEFAULT)
				? `The shared section “${name}” is not published yet`
				: variant !== undefined && !live.has(variant)
					? `The shared section “${name}” has no published variant “${variant}”`
					: undefined;
		if (message) errors.push({ handle: `${field}.${node.id}`, message });
	}
	return errors;
}

export async function sectionChoices(root: string): Promise<SectionChoice[]> {
	const components = componentsOf(root);
	const choices: SectionChoice[] = [];
	for (const { handle, title } of await listSets(root, SECTIONS_KIND)) {
		const live = [...(await listVariants(root, SECTIONS_KIND, handle))].filter(
			([, { live }]) => live,
		);
		if (!live.some(([variant]) => variant === DEFAULT)) continue;
		const nodes = live.flatMap(([, versions]) => nodesOf(versions.live!.data));
		choices.push({
			handle,
			title,
			variants: live.map(([name, versions]) => ({
				handle: name,
				title: titleOfVariant(name, versions),
			})),
			menus: menusIn(components, nodes),
		});
	}
	return choices;
}

/** Elements of the published template. Undefined when the site shows the entry by itself. */
export async function layoutOf(
	root: string,
	handle: string,
	data: EntryData,
): Promise<CompositionNode[] | undefined> {
	const collection = (await listCollections(root)).find((one) => one.handle === handle);
	const template = collection && templateOf(collection, data);
	if (!template || !(await readSet(root, TEMPLATES_KIND, template, readPublic))) {
		return undefined;
	}
	const variants = await listVariants(root, TEMPLATES_KIND, template, readPublic);
	const variant = variantFrom(liveVariants(variants), data);
	const editor = variant && variants.get(variant)!.live!.data.editor;
	if (!editor) return undefined;
	const problem = compositionProblem(editor);
	if (!problem) return editor as CompositionNode[];
	// Without its elements the whole page would be empty.
	logError(`${join('templates', template, `${variant}.yaml`)} ${problem}`);
	return undefined;
}

/** Everything that bindings of the elements need to be checked. */
async function readSources(
	{ root }: Project,
	nodes: readonly CompositionNode[],
	entry: SourceFields['entry'],
): Promise<SourceFields> {
	const bindings = allBindings(nodes);
	const sources = bindings.map(({ source }) => source);
	const shown = new Set(bindings.flatMap(({ source, list }) => ('item' in source ? list : [])));
	const collections = (await listCollections(root)).filter(({ handle }) => shown.has(handle));
	const lists: [string, ListFields][] = await Promise.all(
		collections.map(async (one) => {
			const { fields } = await readBlueprint(root, one);
			return [one.handle, { fields, hasPages: one.route !== undefined }] as const;
		}),
	);
	if (shown.has(SEARCH_LIST)) lists.push([SEARCH_LIST, { fields: searchFields, hasPages: true }]);
	const sets = new Set(sources.flatMap((one) => ('global' in one ? [one.global] : [])));
	const ids = new Set(sources.flatMap((one) => ('file' in one ? [one.file[0].asset] : [])));
	const globals = await Promise.all(
		[...sets].map(async (set) => {
			const isThere = await readSet(root, GLOBAL_SETS, set, readYamlCached);
			const fields = isThere ? (await readGlobalBlueprint(root, set))?.fields : undefined;
			return [set, fields ?? []] as const;
		}),
	);
	const files = [...(await findAssets(root, ids))].map(([id, { type }]) => [id, type]);
	return {
		entry,
		lists: Object.fromEntries(lists),
		globals: Object.fromEntries(globals),
		files: Object.fromEntries(files),
	};
}

/** Bindings in the elements of an entry or of a template that have lost their source. */
export async function sourceErrors(
	project: Project,
	field: string,
	components: Components,
	nodes: readonly CompositionNode[],
	entry: SourceFields['entry'],
): Promise<FieldError[]> {
	if (allBindings(nodes).length === 0) return [];
	const sources = await readSources(project, nodes, entry);
	return bindingErrors(components, nodes, sources).map(onField(field));
}

/** Why the published variants of the template do not suit pages with these fields. */
export async function fitErrors(
	project: Project,
	template: string,
	fields: readonly Field[],
	only?: string,
): Promise<string[]> {
	const variants = await listVariants(project.root, TEMPLATES_KIND, template);
	const components = withBody(componentsOf(project.root));
	const messages = new Set<string>();
	for (const [handle, { live }] of variants) {
		if (!live || (only !== undefined && handle !== only)) continue;
		for (const { message } of await sourceErrors(
			project,
			'editor',
			components,
			nodesOf(live.data),
			[fields],
		)) {
			messages.add(message);
		}
	}
	return [...messages];
}

/** What keeps an entry from going live: a layout that is gone, and bindings of its own elements. */
export async function layoutBlockers(
	project: Project,
	collection: Collection,
	{ fields }: Blueprint,
	data: EntryData,
): Promise<FieldError[]> {
	const { root } = project;
	const errors: FieldError[] = [];
	for (const field of fields) {
		const value = data[field.handle];
		if (field.type !== 'visual_editor' || !isComposition(value)) continue;
		const sources = await sourceErrors(project, field.handle, field.components, value, [fields]);
		errors.push(...sources.map((error) => ({ ...error, isBinding: true })));
		errors.push(...(await sectionErrors(root, field.handle, value)));
		errors.push(...(await sharedStyleErrors(root, field.handle, value)));
	}
	const template = templateOf(collection, data);
	const isOwn = template !== undefined && template !== collection.template;
	const isThere = template && (await readSet(root, TEMPLATES_KIND, template));
	if (template && !isThere) {
		// One of the collection is not the business of the entry: the site shows it by itself.
		if (isOwn) errors.push({ handle: 'template', message: `The template “${template}” is gone` });
		return errors;
	}
	if (!template) return errors;
	const live = liveVariants(await listVariants(root, TEMPLATES_KIND, template, readYaml));
	if (isOwn && !live.has(DEFAULT)) {
		errors.push({ handle: 'template', message: `The template “${template}” is not published yet` });
	}
	const layout = variantOf(data);
	if (layout !== DEFAULT && !live.has(layout)) {
		errors.push({
			handle: 'layout',
			message: `The layout “${layout}” is gone. Choose another one`,
		});
	}
	if (isOwn) {
		const messages = await fitErrors(project, template, fields, variantFrom(live, data));
		errors.push(...messages.map((message) => ({ handle: 'template', message })));
	}
	return errors;
}

/** An entry that has the template, in any of its versions. */
export interface LayoutUse {
	collection: string;
	key: string;
	locale: string;
	title: string;
	/** What each version asks for. */
	live: string | undefined;
	draft: string | undefined;
	entry: Entry;
}
/** Entries and collections that use the template. The layout is the same in all locales. */
export async function findUses(
	project: Project,
	template: string,
): Promise<{ collections: Collection[]; entries: LayoutUse[] }> {
	const origin = originOf(project);
	const collections: Collection[] = [];
	const entries: LayoutUse[] = [];
	for (const collection of await listCollections(project.root)) {
		if (!collection.route) continue;
		const isOwn = collection.template === template;
		if (!isOwn && collection.handle !== PAGES) continue;
		const first = new Map<string, Entry>();
		for (const entry of await listEntries(project.root, collection.handle)) {
			if (entry.locale === origin || !first.has(entry.key)) first.set(entry.key, entry);
		}
		const found = [...first.values()].flatMap((entry): LayoutUse[] => {
			const wanted = (data: EntryData | undefined) =>
				data && templateOf(collection, data) === template ? variantOf(data) : undefined;
			const live = wanted(entry.live?.data);
			const draft = wanted(entry.draft?.data);
			if (live === undefined && draft === undefined) return [];
			const { key, locale } = entry;
			return [
				{ collection: collection.handle, key, locale, title: titleOf(entry), live, draft, entry },
			];
		});
		if (isOwn || found.length > 0) collections.push(collection);
		entries.push(...found);
	}
	return { collections, entries };
}

/** Collections whose fields the template can take values from. An unused one has its first one. */
export async function collectionsOf(
	project: Project,
	template: { handle: string; collection?: string | undefined },
): Promise<Collection[]> {
	const { collections } = await findUses(project, template.handle);
	if (collections.length > 0) return collections;
	return (await listCollections(project.root)).filter(({ handle, route }) => {
		return route && handle === template.collection;
	});
}
export const fieldsOfAll = (root: string, collections: readonly Collection[]): Promise<Field[][]> =>
	Promise.all(collections.map(async (one) => (await readBlueprint(root, one)).fields));

export async function layoutChoices(root: string, collection: Collection): Promise<LayoutChoices> {
	const own = collection.template;
	const templates: LayoutChoices['templates'] = [];
	for (const { handle, title } of await listSets(root, TEMPLATES_KIND)) {
		if (collection.handle !== PAGES && handle !== own) continue;
		const variants = [...(await listVariants(root, TEMPLATES_KIND, handle))]
			.filter(([, { live }]) => live)
			.map(([handle, versions]) => ({ handle, title: titleOfVariant(handle, versions) }));
		if (variants.length > 0) templates.push({ handle, title, variants });
	}
	return { own, templates };
}

/** Published templates and shared sections would lose the source that `after` no longer has. */
export async function boundErrors(
	{ root }: Project,
	{ area, handle }: { area: string; handle: string },
	before: readonly Field[],
	after: readonly Field[],
): Promise<FieldError[]> {
	if (area !== 'collections' && area !== 'globals') return [];
	const errors = new Map<string, string>();
	const components = withBody(componentsOf(root));
	const collection = (await listCollections(root)).find((one) => one.handle === handle);
	const layouts = [
		...(await listSets(root, TEMPLATES_KIND)).map((set) => ({ kind: TEMPLATES_KIND, set })),
		...(await listSets(root, SECTIONS_KIND)).map((set) => ({ kind: SECTIONS_KIND, set })),
	];
	for (const { kind, set } of layouts) {
		// Pages choose a template themselves, so any of them can be theirs. A section has no entry.
		const isTheirs =
			kind === TEMPLATES_KIND && (collection?.template === set.handle || handle === PAGES);
		for (const { live } of (await listVariants(root, kind, set.handle)).values()) {
			for (const { node, prop, source, list } of allBindings(live ? nodesOf(live.data) : [])) {
				const isOurs =
					area === 'globals'
						? 'global' in source && source.global === handle
						: 'item' in source
							? list === handle
							: 'entry' in source && isTheirs;
				if (!isOurs) continue;
				const name =
					'entry' in source
						? source.entry
						: 'item' in source
							? source.item
							: 'field' in source
								? source.field
								: '';
				const alone = { ...node, slots: {}, bind: { [prop]: source } };
				const around = {
					id: 'list',
					component: COLLECTION_LIST,
					props: { collection: [{ entries_of: handle }] },
					slots: { [CHILDREN]: [alone] },
				};
				// What did not fit before is not the fault of this change.
				const isBroken = (fields: readonly Field[]) =>
					bindingErrors(components, ['item' in source ? around : alone], {
						entry: [fields],
						// Only fields change here.
						lists: { [handle]: { fields, hasPages: true } },
						globals: { [handle]: fields },
						files: {},
					}).length > 0;
				if (isBroken(before) || !isBroken(after)) continue;
				const label = before.find((one) => one.handle === name)?.label ?? name;
				errors.set(
					`${name}.handle`,
					`The ${kind.thing} “${set.title}” shows “${label}”. Choose another source there first.`,
				);
			}
		}
	}
	return [...errors].map(([handle, message]) => ({ handle, message }));
}
