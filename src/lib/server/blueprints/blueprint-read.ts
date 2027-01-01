import { join } from 'node:path';
import { ADVANCED, indexHandles } from '../../indexing.ts';
import { ANY_CONTAINER, assetTypeNames, isImage } from '../../asset-types.ts';
import { PAGES } from '../../admin-path.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import {
	CONTENT,
	layoutHandles,
	SEARCH,
	seoHandles,
	SOCIAL,
	socialHandles,
	withSeoTab,
	plainTabs,
	SIDEBAR,
	type Tab,
} from '../../field-types.ts';
import { isStructure, MAX_DEPTH } from '../../structure.ts';
import type { Collection } from '../storage/collections.ts';
import { componentsOf } from '../visual/components.ts';
import { readYamlCached } from '../storage/files.ts';
import {
	type Blueprint,
	type Field,
	type Fieldset,
	blueprintSchema,
	fieldsetSchema,
	menuSchema,
} from './blueprint-schema.ts';

export const fieldsetPath = (root: string, handle: string) =>
	join(root, 'fieldsets', `${handle}.yaml`);

/** Why the nested fields cannot be read. */
export class NestingError extends Error {
	override name = 'NestingError';
	/** Handles from the blueprint to the field. */
	readonly place: string[];
	constructor(place: string[], message: string) {
		super(message);
		this.place = place;
	}
}

type FindFieldset = (handle: string) => Promise<Fieldset | undefined>;

/** `changed` are definitions that are not saved yet. */
export function fieldsetsIn(
	root: string,
	changed: ReadonlyMap<string, Fieldset> = new Map(),
): FindFieldset {
	const known = new Map<string, Promise<Fieldset | undefined>>();
	return (handle) => {
		const own = changed.get(handle);
		if (own) return Promise.resolve(own);
		const found =
			known.get(handle) ??
			readYamlCached(fieldsetPath(root, handle), fieldsetSchema).then((file) => file?.data);
		known.set(handle, found);
		return found;
	};
}

/** Puts the fields of fieldsets where groups and repeaters refer to them. */
export async function expand(
	fields: Field[],
	find: FindFieldset,
	/** Fieldsets that the fields are already in. */
	trail: string[] = [],
	place: string[] = [],
	depth = trail.length,
): Promise<Field[]> {
	const expanded: Field[] = [];
	for (const field of fields) {
		if (!isStructure(field)) {
			expanded.push(field);
			continue;
		}
		const here = [...place, field.handle];
		if (depth >= MAX_DEPTH) {
			throw new NestingError(here, `Nested fields go at most ${MAX_DEPTH} levels deep`);
		}
		const { fieldset } = field;
		if (fieldset === undefined) {
			const inside = await expand(field.fields, find, trail, here, depth + 1);
			expanded.push({ ...field, fields: inside });
			continue;
		}
		if (trail.includes(fieldset)) {
			const names = [...trail.slice(trail.indexOf(fieldset)), fieldset].join(' → ');
			throw new NestingError(here, `The fieldset contains itself: ${names}`);
		}
		const source = await find(fieldset);
		if (!source) throw new NestingError(here, `There is no fieldset “${fieldset}”`);
		const inside = await expand(source.fields, find, [...trail, fieldset], here, depth + 1);
		expanded.push({ ...field, fields: inside, sections: source.sections });
	}
	return expanded;
}

/** For a file that is already saved: a mistake in it names the file. */
async function expandIn(root: string, path: string, fields: Field[]): Promise<Field[]> {
	try {
		return await expand(fields, fieldsetsIn(root));
	} catch (error) {
		if (!(error instanceof NestingError)) throw error;
		throw new Error(`Invalid file ${path}\n${error.place.join('.')}: ${error.message}`, {
			cause: error,
		});
	}
}

/** Tells the Visual Editor what the site can put in it. */
export const withComponents = (root: string, fields: Field[]): Field[] =>
	fields.map((field) =>
		field.type === 'visual_editor' ? { ...field, components: componentsOf(root) } : field,
	);

/** All fields of any depth. */
export const allFields = (fields: readonly Field[]): Field[] =>
	fields.flatMap((field) => (isStructure(field) ? [field, ...allFields(field.fields)] : [field]));

/** With what the elements of a page ask for. */
export const andComponents = (fields: readonly Field[]): Field[] =>
	fields.flatMap((field) =>
		field.type === 'visual_editor'
			? [field, ...Object.values(field.components).flatMap((one) => one.fields)]
			: [field],
	);

/** The first tab is Content with a section in it, and Sidebar is there when the form has one. */
function completeTabs(tabs: Tab[] | undefined, hasSidebar: boolean): Tab[] {
	if (!tabs) return plainTabs(hasSidebar);
	const sections = tabs.flatMap((tab) => tab.sections);
	const missing = (plain: Tab): Tab => ({
		...plain,
		sections: plain.sections.filter(
			({ handle }) => !sections.some((section) => section.handle === handle),
		),
	});
	const [plainContent, plainSidebar] = plainTabs(hasSidebar);
	const content = tabs.find(({ handle }) => handle === CONTENT) ?? missing(plainContent!);
	const sidebar = tabs.find(({ handle }) => handle === SIDEBAR);
	const others = tabs.filter(({ handle }) => handle !== CONTENT && handle !== SIDEBAR);
	return [
		content.sections.length > 0
			? content
			: { ...content, sections: missing(plainContent!).sections },
		...others,
		// Without a place beside the form it is a tab like any other.
		...(sidebar ? [sidebar] : plainSidebar ? [missing(plainSidebar)] : []),
	];
}

/** Title is always required, Slug when entries have a public page, whatever the file says. */
function withSystemFields(fields: Field[], routed: boolean): Field[] {
	const system = routed ? ['title', 'slug'] : ['title'];
	const missing = system
		.filter((handle) => !fields.some((field) => field.handle === handle))
		.map((handle): Field => ({
			handle,
			label: labelFrom(handle),
			type: 'text',
			required: true,
			localizable: true,
			system: true,
		}));
	const declared = fields.map((field) =>
		system.includes(field.handle) ? { ...field, required: true, system: true } : field,
	);
	// A missing slug goes after a declared title, everything else missing goes first.
	const start = declared[0]?.handle === 'title' ? 1 : 0;
	return declared.toSpliced(start, 0, ...missing);
}

export const entryBlueprintPath = (root: string, { handle, blueprint }: Collection) =>
	join(root, 'blueprints/collections', handle, `${blueprint}.yaml`);

export async function readBlueprint(root: string, collection: Collection): Promise<Blueprint> {
	const path = entryBlueprintPath(root, collection);
	const file = await readYamlCached(path, blueprintSchema);
	if (!file) throw new Error(`Blueprint not found: ${path}`);
	return completeBlueprint(root, collection, file.data);
}

/** What `readBlueprint` gives for the text of a file, which can be not written yet. */
export async function completeBlueprint(
	root: string,
	collection: Collection,
	data: Blueprint,
): Promise<Blueprint> {
	const path = entryBlueprintPath(root, collection);
	const fields = await expandIn(root, path, data.fields);
	const { fields: complete, ...rest } = completeEntry(
		{ ...data, fields: withComponents(root, fields) },
		collection.route !== undefined,
	);
	if (collection.route === undefined) return { ...rest, fields: complete };
	const hasSeo = collection.seo?.fields !== false;
	return {
		...rest,
		tabs: hasSeo ? withSeoTab(rest.tabs ?? [], true) : rest.tabs,
		fields: [...complete, ...layoutFields(collection), ...(hasSeo ? seoTabFields() : [])],
	};
}

/** What the SEO tab of an entry has. */
export const seoTabFields = (): Field[] => [...seoFields(), ...socialFields(), ...indexFields()];

/** Of everything that has a page of its own. */
export const seoFields = (): Field[] =>
	seoHandles.map((handle) => ({
		handle,
		label: labelFrom(handle),
		type: handle === 'meta_title' ? 'text' : 'textarea',
		required: false,
		localizable: true,
		system: true,
		section: SEARCH,
	}));

/** What an entry says in social networks. */
const socialFields = (): Field[] =>
	socialHandles.map((handle): Field => {
		const common = {
			handle,
			label: labelFrom(handle),
			required: false,
			localizable: true,
			system: true,
			section: SOCIAL,
		};
		if (!handle.endsWith('_image')) {
			return { ...common, type: handle.endsWith('_title') ? 'text' : 'textarea' };
		}
		return {
			...common,
			type: 'assets',
			container: ANY_CONTAINER,
			folder: '',
			max: 1,
			types: images,
		};
	});

/** Where search engines find an entry, and whether they may show it. */
const indexFields = (): Field[] =>
	indexHandles.map((handle): Field => {
		const common = {
			handle,
			required: false,
			localizable: true,
			system: true,
			section: ADVANCED,
		};
		return handle === 'canonical'
			? { ...common, label: 'Canonical URL', type: 'link', targets: ['page', 'entry', 'url'] }
			: {
					...common,
					label: handle === 'seo_index' ? 'Index this page' : 'Follow links',
					type: 'toggle',
				};
	});

const images = assetTypeNames.filter(isImage);

/** What says how the page of an entry is laid out. It is the same in all locales. */
const layoutFields = ({ handle, template }: Collection): Field[] =>
	layoutHandles
		.filter((name) => (name === 'template' ? handle === PAGES : handle === PAGES || template))
		.map((name) => ({
			handle: name,
			label: labelFrom(name),
			type: 'text',
			required: false,
			localizable: false,
			system: true,
		}));

/** The same for a blueprint that is not saved yet. */
export const completeEntry = ({ title, fields, tabs }: Blueprint, routed: boolean): Blueprint => ({
	title,
	fields: withSystemFields(fields, routed),
	tabs: completeTabs(tabs, true),
});

export const completeSet = ({ title, fields, tabs }: Blueprint): Blueprint => ({
	title,
	fields,
	tabs: completeTabs(tabs, false),
});

/** The form of a term and of a menu item is a plain list, so nothing in it can be hidden. */
const withoutConditions = ({ conditions: _, ...field }: Field) => field as Field;

export const completeTerm = ({ title, fields }: Blueprint): Blueprint => ({
	title,
	fields: withSystemFields(fields.map(withoutConditions), true),
});

/** Created together with the taxonomy. Without the file terms have only the system fields. */
export const taxonomyBlueprintPath = (root: string, taxonomy: string) =>
	join(root, 'blueprints/taxonomies', `${taxonomy}.yaml`);

export async function readTaxonomyFields(root: string, taxonomy: string): Promise<Field[]> {
	const file = await readYamlCached(taxonomyBlueprintPath(root, taxonomy), blueprintSchema);
	return completeTerm(file?.data ?? { title: taxonomy, fields: [] }).fields;
}

/** Created together with the set. It has no system fields. */
export const globalBlueprintPath = (root: string, set: string) =>
	join(root, 'blueprints/globals', `${set}.yaml`);

/** Undefined without the file. */
export async function readGlobalBlueprint(
	root: string,
	set: string,
): Promise<Blueprint | undefined> {
	const path = globalBlueprintPath(root, set);
	const file = await readYamlCached(path, blueprintSchema);
	return (
		file && completeSet({ ...file.data, fields: await expandIn(root, path, file.data.fields) })
	);
}

export const menuBlueprintPath = (root: string, menu: string) =>
	join(root, 'blueprints/navigation', `${menu}.yaml`);

interface MenuBlueprint {
	title: string;
	maxDepth: number;
	itemFields: Field[];
}

/** Without the file items have only the label. */
export async function readMenuBlueprint(root: string, menu: string): Promise<MenuBlueprint> {
	const path = menuBlueprintPath(root, menu);
	const file = await readYamlCached(path, menuSchema);
	const data = file?.data ?? menuSchema.parse({ title: menu });
	return {
		title: data.title,
		maxDepth: data.max_depth,
		itemFields: completeItem(await expandIn(root, path, data.item_fields)),
	};
}

export function completeItem(fields: Field[]): Field[] {
	const label = fields.find(({ handle }) => handle === 'label');
	return [
		{
			label: 'Label',
			localizable: true,
			...label,
			handle: 'label',
			type: 'text',
			required: true,
			system: true,
		},
		...fields.filter((field) => field !== label).map(withoutConditions),
	];
}

/** The taxonomy that lists show and filter by. */
export function categoriesOf({ fields }: Blueprint): string | undefined {
	const category = fields.find(({ handle }) => handle === 'category');
	return category?.type === 'taxonomy' ? category.taxonomy : undefined;
}
