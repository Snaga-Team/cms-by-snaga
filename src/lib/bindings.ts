import { infoOf } from './field-types.ts';
import {
	elementsIn,
	labelOfNode,
	own,
	type CompositionNode,
	type Components,
} from './composition.ts';
import { ANY_CONTAINER, assetIdPattern, assetTypes, type AssetType } from './asset-types.ts';
import type { Field } from './server/blueprints/blueprint-schema.ts';
import { isValues } from './structure.ts';

/** Texts of a file in the library. */
const fileTexts = ['title', 'alt', 'description'] as const;
export type FileText = (typeof fileTexts)[number];

/**
 * Where a property of an element takes its value from instead of having one of its own: a field of
 * the entry that is shown, a field of a global set, or a file of the library. The file is a list, as
 * in every field, so whoever looks for uses of a file finds it here too.
 */
export type Source =
	| { entry: string }
	| { global: string; field: string }
	| { file: [{ asset: string }]; text?: FileText };

const isHandle = (value: unknown): value is string =>
	typeof value === 'string' && /^[a-z][a-z0-9_]*$/.test(value);
const hasOnly = (value: object, names: string[]) =>
	Object.keys(value).every((name) => names.includes(name));

/** The value can come from a file edited by hand. */
export function isSource(value: unknown): value is Source {
	if (!isValues(value)) return false;
	if ('entry' in value) return isHandle(value.entry) && hasOnly(value, ['entry']);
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

/** Every binding of the page. */
export const allBindings = (nodes: readonly CompositionNode[]) =>
	elementsIn(nodes).flatMap(({ node }) =>
		Object.entries(bindingsOf(node)).map(([prop, source]) => ({ node, prop, source })),
	);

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

/** Fields that the elements of a page can take values from. */
export interface SourceFields {
	/** Each set is a blueprint of a collection that shows the elements. */
	entry: readonly (readonly Field[])[];
	/** By the handle of the global set. */
	globals: Readonly<Record<string, readonly Field[]>>;
	/** Files that exist, by id. */
	files: Readonly<Record<string, AssetType>>;
}

/** What is wrong with the bindings. `handle` is the id of the element. */
export function bindingErrors(
	components: Components,
	nodes: readonly CompositionNode[],
	sources: SourceFields,
): { handle: string; prop: string; message: string }[] {
	return allBindings(nodes).flatMap(({ node, prop: handle, source }) => {
		const prop = own(components, node.component)?.fields.find((one) => one.handle === handle);
		// A property that the component no longer has is not shown.
		if (!prop) return [];
		const at = `${labelOfNode(components, node)} · ${prop.label}`;
		const add = (message: string) => [
			{ handle: node.id, prop: handle, message: `${at}: ${message}` },
		];
		if ('file' in source) {
			const type = own(sources.files, source.file[0].asset);
			const problem = type ? fileMisfit(prop, source.text, type) : 'the file no longer exists';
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
