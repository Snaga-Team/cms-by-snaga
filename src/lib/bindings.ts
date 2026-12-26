import { infoOf } from './field-types.ts';
import {
	COLLECTION_LIST,
	EMPTY_SLOT,
	elementsIn,
	isSearchList,
	labelOfNode,
	own,
	SEARCH,
	type CompositionNode,
	type Components,
} from './composition.ts';
import { listTexts } from './list-pages.ts';
import { ANY_CONTAINER, assetIdPattern, assetTypes, type AssetType } from './asset-types.ts';
import type { Field } from './server/blueprints/blueprint-schema.ts';
import { collectionHandles } from './relations.ts';
import { isValues } from './structure.ts';

/** Texts of a file in the library. */
const fileTexts = ['title', 'alt', 'description'] as const;
export type FileText = (typeof fileTexts)[number];

/**
 * Where a property of an element takes its value from instead of having one of its own: a field of
 * the entry whose page it is, a field of the entry that a card of a Collection List shows, a field of
 * a global set, or a file of the library. The file is a list, as in every field, so whoever looks for
 * uses of a file finds it here too.
 */
export type Source =
	| { entry: string }
	/** The list around the element says which collection it is. */
	| { item: string }
	| { global: string; field: string }
	| { file: [{ asset: string }]; text?: FileText };

/** Instead of a field in `item`: the page of the entry. No field can be called so. */
export const ITEM_ADDRESS = '@address';
/** Instead of a collection: a list of search results, whose entries are of several. */
export const SEARCH_LIST = '@search';
/** Instead of a field in `item`: the text around the words that were found. */
export const ITEM_EXCERPT = '@excerpt';
/** What entries of any collection have. */
export const searchFields: readonly Field[] = [
	{ handle: 'title', label: 'Title', type: 'text', required: false, localizable: true },
	{ handle: ITEM_EXCERPT, label: 'Excerpt', type: 'text', required: false, localizable: true },
];

const isHandle = (value: unknown): value is string =>
	typeof value === 'string' && /^[a-z][a-z0-9_]*$/.test(value);
const hasOnly = (value: object, names: string[]) =>
	Object.keys(value).every((name) => names.includes(name));

/** The value can come from a file edited by hand. */
export function isSource(value: unknown): value is Source {
	if (!isValues(value)) return false;
	if ('entry' in value) return isHandle(value.entry) && hasOnly(value, ['entry']);
	if ('item' in value) {
		const isOther = value.item === ITEM_ADDRESS || value.item === ITEM_EXCERPT;
		return (isHandle(value.item) || isOther) && hasOnly(value, ['item']);
	}
	if ('global' in value) {
		return isHandle(value.global) && isHandle(value.field) && hasOnly(value, ['global', 'field']);
	}
	const { file, text } = value;
	return (
		Array.isArray(file) &&
		file.length === 1 &&
		isValues(file[0]) &&
		typeof file[0].asset === 'string' &&
		assetIdPattern.test(file[0].asset) &&
		hasOnly(file[0], ['asset']) &&
		(text === undefined || fileTexts.includes(text as FileText)) &&
		hasOnly(value, ['file', 'text'])
	);
}

/** Sources by the handle of the property. What is not a source is left out. */
export const bindingsOf = ({ bind }: Pick<CompositionNode, 'bind'>): Record<string, Source> =>
	isValues(bind)
		? Object.fromEntries(
				Object.entries(bind).filter((one): one is [string, Source] => isSource(one[1])),
			)
		: {};

/** The collection whose entries a Collection List shows, or `SEARCH_LIST`. */
const collectionOf = ({ component, props }: Pick<CompositionNode, 'component' | 'props'>) =>
	isSearchList({ component, props })
		? SEARCH_LIST
		: component === COLLECTION_LIST
			? collectionHandles(props?.collection)[0]
			: undefined;
/** The Collection List whose Empty slot has the element. `parents`: the outermost first. */
export function emptyAround(node: CompositionNode, parents: readonly CompositionNode[]) {
	const index = parents.findLastIndex(({ component }) => component === COLLECTION_LIST);
	const list = parents[index];
	const inside = parents[index + 1] ?? node;
	return list?.slots?.[EMPTY_SLOT]?.some(({ id }) => id === inside.id) ? list : undefined;
}
/**
 * The Collection List with a card around the element. `list` is undefined while it has no
 * collection. An element of the Empty slot is in no card.
 */
export function cardAround(node: CompositionNode, parents: readonly CompositionNode[]) {
	const list = parents.findLast(({ component }) => component === COLLECTION_LIST);
	return list && !emptyAround(node, parents) ? { list: collectionOf(list) } : undefined;
}

/** Every binding of the page. `list`: the collection of the Collection List around the element. */
export const allBindings = (nodes: readonly CompositionNode[]) =>
	elementsIn(nodes).flatMap(({ node, parents }) =>
		Object.entries(bindingsOf(node)).map(([prop, source]) => ({
			node,
			prop,
			source,
			list: cardAround(node, parents)?.list,
		})),
	);

/** `<collection>/<field>` of the entries in lists that elements show, at any depth of the data. */
export function itemSourcesIn(data: unknown, list?: string, found = new Set<string>()) {
	if (typeof data !== 'object' || data === null) return found;
	const { component, props, bind } = data as Partial<CompositionNode>;
	const inside =
		component === COLLECTION_LIST && isValues(props) ? collectionOf({ component, props }) : list;
	if (list !== undefined && isValues(bind)) {
		for (const source of Object.values(bindingsOf({ bind }))) {
			if ('item' in source) found.add(`${list}/${source.item}`);
		}
	}
	for (const value of Object.values(data)) itemSourcesIn(value, inside, found);
	return found;
}

const texts = ['text', 'textarea'];
/** Their values mean the same in every field of the type. */
const plain = [
	'rich_text',
	'toggle',
	'number',
	'date',
	'time',
	'datetime',
	'color',
	'link',
	'users',
	'forms',
];

/** Whether anything can supply the property. A choice from a list of the component cannot be bound. */
export const mayBind = ({ type }: Field) =>
	[...texts, ...plain, 'assets', 'entries', 'taxonomy'].includes(type);

/** The rule of a list is its own, as is the page that Search leads to. Only texts can come from elsewhere. */
export const isOwnRule = (component: string, prop: string) =>
	(component === COLLECTION_LIST && !Object.hasOwn(listTexts, prop)) ||
	(component === SEARCH && prop === 'page');

const nameOf = (type: string) => (infoOf(type)?.label ?? type).toLowerCase();

/** Why a field cannot supply the property. Undefined when it can. */
export function misfit(prop: Field, source: Field): string | undefined {
	const no = `${source.label} (${nameOf(source.type)}) cannot supply ${prop.label} (${nameOf(prop.type)})`;
	if (texts.includes(prop.type)) return [...texts, 'number'].includes(source.type) ? undefined : no;
	if (prop.type !== source.type || !mayBind(prop)) return no;
	if (prop.type === 'assets' && source.type === 'assets') {
		return [ANY_CONTAINER, source.container].includes(prop.container)
			? undefined
			: `${source.label} has files of another container`;
	}
	if (prop.type === 'taxonomy' && source.type === 'taxonomy') {
		return prop.taxonomy === source.taxonomy ? undefined : `${source.label} has another taxonomy`;
	}
	if (prop.type === 'entries' && source.type === 'entries') {
		return source.collections.every((one) => prop.collections.includes(one))
			? undefined
			: `${source.label} has entries of other collections`;
	}
	return undefined;
}

/** The same for a file: `text` of it, or the file itself. */
export function fileMisfit(prop: Field, text: FileText | undefined, type: AssetType | undefined) {
	const no = `A file cannot supply ${prop.label} (${nameOf(prop.type)})`;
	if (text !== undefined) return texts.includes(prop.type) ? undefined : no;
	if (prop.type === 'link') return undefined;
	if (prop.type !== 'assets') return no;
	const isKnown = type === undefined || !prop.types || prop.types.includes(type);
	return isKnown ? undefined : `${prop.label} does not take ${assetTypes[type!].label}`;
}

/** The same for the page of an entry. */
export const addressMisfit = (prop: Field): string | undefined =>
	prop.type === 'link' && (prop.targets?.includes('entry') ?? true)
		? undefined
		: `The page of an entry cannot supply ${prop.label} (${nameOf(prop.type)})`;

/** The value of the source as the property takes it. */
export function suppliedTo(prop: Field, value: unknown): unknown {
	if (texts.includes(prop.type)) return typeof value === 'number' ? String(value) : value;
	const max = 'max' in prop && typeof prop.max === 'number' ? prop.max : undefined;
	// A page with one picture shows the first of a gallery.
	return ['assets', 'entries', 'taxonomy', 'users', 'forms'].includes(prop.type) &&
		Array.isArray(value) &&
		max !== undefined
		? value.slice(0, max)
		: value;
}

export interface ListFields {
	fields: readonly Field[];
	/** Its entries have an address. */
	hasPages: boolean;
}
/** Fields that the elements of a page can take values from. */
export interface SourceFields {
	/** Each set is a blueprint of a collection that shows the elements. */
	entry: readonly (readonly Field[])[];
	/** By the handle of the collection in a Collection List, or `SEARCH_LIST`. One that is gone is not here. */
	lists: Readonly<Record<string, ListFields>>;
	/** By the handle of the global set. */
	globals: Readonly<Record<string, readonly Field[]>>;
	/** Files that exist, by id. */
	files: Readonly<Record<string, AssetType>>;
}

/** Names nothing of the collection: it can be closed to the person who reads this. */
function itemProblem(prop: Field, item: string, { fields, hasPages }: ListFields) {
	const again = 'Choose another source';
	if (item === ITEM_ADDRESS) {
		return hasPages ? addressMisfit(prop) : `entries of the list have no pages. ${again}`;
	}
	const field = fields.find(({ handle }) => handle === item);
	if (!field) return `entries of the list have no field “${item}”. ${again}`;
	return misfit(prop, field) && `the field “${item}” of the entry does not suit it. ${again}`;
}

/** What is wrong with the bindings. `handle` is the id of the element. */
export function bindingErrors(
	components: Components,
	nodes: readonly CompositionNode[],
	sources: SourceFields,
): { handle: string; prop: string; message: string }[] {
	return allBindings(nodes).flatMap(({ node, prop: handle, source, list }) => {
		const prop = own(components, node.component)?.fields.find((one) => one.handle === handle);
		// A property that the component no longer has is not shown.
		if (!prop) return [];
		const at = `${labelOfNode(components, node)} · ${prop.label}`;
		const add = (message: string) => [
			{ handle: node.id, prop: handle, message: `${at}: ${message}` },
		];
		if (isOwnRule(node.component, handle)) {
			return add('this setting is not taken from data. Unbind it');
		}
		if ('file' in source) {
			const type = own(sources.files, source.file[0].asset);
			const problem = type ? fileMisfit(prop, source.text, type) : 'the file no longer exists';
			return problem ? add(problem) : [];
		}
		if ('item' in source) {
			// Without a list around, or with a collection that is gone, this is said about the list.
			const found = list === undefined ? undefined : own(sources.lists, list);
			const problem = found && itemProblem(prop, source.item, found);
			return problem ? add(problem) : [];
		}
		const name = 'entry' in source ? source.entry : source.field;
		const forms = 'entry' in source ? sources.entry : [own(sources.globals, source.global) ?? []];
		for (const fields of forms) {
			const field = fields.find((one) => one.handle === name);
			if (!field) return add(`the field “${name}” no longer exists. Choose another source`);
			const problem = misfit(prop, field);
			if (problem) return add(problem);
		}
		return [];
	});
}
