import { isDeepStrictEqual } from 'node:util';
import {
	CHILDREN,
	elementsIn,
	own,
	type Components,
	type CompositionNode,
} from '../../composition.ts';
import { isValues } from '../../structure.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import { CliError } from './cli-types.ts';
import { readCss, writeCss } from './short-css.ts';

/**
 * Elements of a page as a coding agent reads and writes them. The first key is the component, its
 * value the main text or the elements inside. The documentation is in `docs/compositions.md`.
 */
type Values = Record<string, unknown>;

const KNOWN = ['id', 'component', 'name', 'props', 'classes', 'styles', 'slots'];
/** Properties of a component with these names stand in `props`, as does data without a field. */
const TAKEN = new Set([
	...['id', 'component', 'name', 'class', 'css', 'to', 'in'],
	...['slots', 'props', 'styles', 'node'],
]);
const PLAIN = ['text', 'textarea', 'code'];

/** The property that needs no name: the first one that is required and holds a text or a picture. */
export const mainField = (components: Components, component: string): Field | undefined =>
	own(components, component)?.fields.find(
		(field) => 'required' in field && field.required && [...PLAIN, 'assets'].includes(field.type),
	);
const linkField = (components: Components, component: string) =>
	own(components, component)?.fields.find(({ type }) => type === 'link')?.handle ?? 'link';
const hasField = (components: Components, component: string, handle: string) =>
	own(components, component)?.fields.some((field) => field.handle === handle) ?? false;

const linkFrom = (to: string) => [
	/^[a-z0-9_-]+\/[a-z0-9-]+$/.test(to) ? { entry: to } : { url: to },
];
const mapValues = <T, U>(all: Record<string, T>, change: (value: T, name: string) => U) =>
	Object.fromEntries(Object.entries(all).map(([name, value]) => [name, change(value, name)]));

// ——— Reading what an agent has written ———

const slug = (text: string) =>
	text
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.slice(0, 24)
		.replace(/^-|-$/g, '');

function newId(parent: string | undefined, name: string, taken: ReadonlySet<string>): string {
	const base = [parent, slug(name) || 'element'].filter(Boolean).join('-').slice(-58);
	const start = base.replace(/^-+/, '');
	let id = start;
	for (let n = 2; taken.has(id); n++) id = `${start}-${n}`;
	return id;
}

const quoted = (value: unknown) => JSON.stringify(value).slice(0, 80);

/** `taken`: ids that the page has already. Those of the new elements are added to it. */
export function fromShort(
	components: Components,
	short: unknown,
	taken: Set<string>,
	parent?: string,
): CompositionNode {
	if (!isValues(short)) throw new CliError(`This is not an element: ${quoted(short)}`);
	const isWhole = typeof short.component === 'string';
	const component = isWhole ? (short.component as string) : (Object.keys(short)[0] ?? '');
	// A whole element can be one that the page has already. The CMS decides about it before it saves.
	if (!isWhole && !own(components, component)) {
		throw new CliError(
			`There is no component “${component}”. The first key of an element is its component: ${quoted(short)}`,
		);
	}
	const { id, name } = short;
	if (id !== undefined && (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id))) {
		throw new CliError(`An id has 1–64 letters, digits, - and _: ${quoted(id)}`);
	}
	if (id !== undefined && taken.has(id)) {
		throw new CliError(`The page has an element with the id “${id}” already`);
	}
	const ownId = id ?? newId(parent, typeof name === 'string' ? name : component, taken);
	taken.add(ownId);
	const inside = (list: unknown, slot: string) => {
		if (!Array.isArray(list)) throw new CliError(`“${ownId}”: ${slot} must be a list of elements`);
		return list.map((one) => fromShort(components, one, taken, ownId));
	};
	if (isWhole) {
		const { slots } = short;
		const mixed = ['class', 'css', 'to', 'in'].find((key) => Object.hasOwn(short, key));
		if (mixed) throw new CliError(`“${ownId}”: with “component” there is no “${mixed}”`);
		const node = { ...short, id: ownId } as CompositionNode;
		if (slots === undefined) return node;
		if (!isValues(slots)) throw new CliError(`“${ownId}”: slots must be lists by name`);
		return { ...node, slots: mapValues(slots, inside) };
	}
	try {
		return readElement(components, component, short, ownId, inside);
	} catch (error) {
		if (!(error instanceof CliError) || error.message.startsWith('“')) throw error;
		throw new CliError(`“${ownId}”: ${error.message}`);
	}
}

function readElement(
	components: Components,
	component: string,
	{ [component]: value, ...others }: Values,
	id: string,
	inside: (list: unknown, slot: string) => CompositionNode[],
): CompositionNode {
	const { id: _, name, class: classes, css, to, in: more, ...rest } = others;
	const { slots = {}, props = {}, styles = {}, node = {}, ...named } = rest;
	for (const [key, one] of Object.entries({ slots, props, styles, node })) {
		if (!isValues(one)) throw new CliError(`${key} must have names and values`);
	}
	const fields: Values = { ...named, ...(props as Values) };
	const main = mainField(components, component);
	if (value !== null && value !== undefined && !Array.isArray(value)) {
		if (!main) {
			throw new CliError(`${component} has no main text. Name each property: ${quoted(value)}`);
		}
		if (main.type === 'assets' && typeof value === 'string') {
			const takesAlt = !hasField(components, component, 'alt') && fields.alt !== undefined;
			fields[main.handle] = [{ asset: value, ...(takesAlt && { alt: fields.alt }) }];
			if (takesAlt) delete fields.alt;
		} else fields[main.handle] = value;
	}
	// YAML reads `level: 2` as a number, and the CMS keeps a text.
	for (const { handle, type } of own(components, component)!.fields) {
		const isText = [...PLAIN, 'select'].includes(type);
		if (isText && typeof fields[handle] === 'number') fields[handle] = String(fields[handle]);
	}
	// The CMS keeps what it does not know, so a mistake in a name would go live without a word.
	const unknown = Object.keys(fields).find(
		(key) => !Object.hasOwn(props as Values, key) && !hasField(components, component, key),
	);
	if (unknown !== undefined) {
		const names = own(components, component)!.fields.map(({ handle }) => handle);
		throw new CliError(`${component} has no “${unknown}”. It has: ${names.join(', ')}`);
	}
	if (to !== undefined) {
		if (typeof to !== 'string') throw new CliError(`to must be an address or an entry`);
		fields[linkField(components, component)] = linkFrom(to);
	}
	const byPart = (all: unknown, key: string): [string, string][] =>
		(isValues(all) ? Object.entries(all) : [['root', all] as const]).map(([part, text]) => {
			if (typeof text !== 'string') throw new CliError(`${key} must be a text, or a text by part`);
			return [part, text];
		});
	const list = Array.isArray(value) ? value : more;
	if (Array.isArray(value) && more !== undefined) {
		throw new CliError('The elements inside stand after the component or in “in”, not in both');
	}
	const filled = { ...(list !== undefined && { [CHILDREN]: list }), ...(slots as Values) };
	const allStyles = {
		...(styles as Values),
		...(css !== undefined &&
			Object.fromEntries(byPart(css, 'css').map(([part, text]) => [part, readCss(text)]))),
	};
	return {
		id,
		component,
		...(name !== undefined && { name: String(name) }),
		...(node as Values),
		...(Object.keys(fields).length > 0 && { props: fields }),
		...(classes !== undefined && {
			classes: Object.fromEntries(
				byPart(classes, 'class').map(([part, text]) => [part, text.split(/\s+/).filter(Boolean)]),
			),
		}),
		...(Object.keys(allStyles).length > 0 && { styles: allStyles }),
		...(Object.keys(filled).length > 0 && { slots: mapValues(filled, inside) }),
	};
}

// ——— Showing what a page has ———

const onlyRoot = (all: Record<string, string>) =>
	Object.keys(all).join() === 'root' ? all.root! : all;

/** What cannot be said in the short form stays as the file has it. Nothing is lost. */
export function toShort(components: Components, node: CompositionNode): Values {
	const ids = new Set<string>();
	const { slots, ...self } = node;
	const inside = slots && mapValues(slots, (list) => list.map((one) => toShort(components, one)));
	const whole = { ...self, ...(inside && { slots: inside }) };
	if (!own(components, node.component)) return whole;
	const short = shorten(components, node, inside);
	// Without the elements inside, which have been compared by themselves.
	const bare = { ...self, ...(slots && { slots: mapValues(slots, () => []) }) };
	const shell = shorten(components, bare, slots && mapValues(slots, () => []));
	try {
		return isDeepStrictEqual(fromShort(components, shell, ids), bare) ? short : whole;
	} catch {
		return whole;
	}
}

function shorten(
	components: Components,
	node: CompositionNode,
	inside: Record<string, Values[]> | undefined,
): Values {
	const { id, component, name, props = {}, classes, styles } = node;
	const fields: Values = { ...props };
	const { [CHILDREN]: children, ...slots } = inside ?? {};
	const main = mainField(components, component);
	const picture = main?.type === 'assets' ? fields[main.handle] : undefined;
	let value: unknown = null;
	let alt: unknown;
	if (main && typeof fields[main.handle] === 'string' && main.type !== 'assets') {
		value = fields[main.handle];
		delete fields[main.handle];
	} else if (Array.isArray(picture) && picture.length === 1 && isValues(picture[0])) {
		const { asset, alt: words, ...rest } = picture[0];
		const isPlain = typeof asset === 'string' && Object.keys(rest).length === 0;
		if (isPlain && !(words !== undefined && hasField(components, component, 'alt'))) {
			[value, alt] = [asset, words];
			delete fields[main!.handle];
		}
	} else if (children) value = children;
	const short: Values = { [component]: value, id };
	if (name !== undefined) short.name = name;
	if (alt !== undefined) short.alt = alt;
	const linkName = linkField(components, component);
	const link = fields[linkName];
	if (Array.isArray(link) && link.length === 1 && isValues(link[0])) {
		const to = link[0].entry ?? link[0].url;
		if (typeof to === 'string' && isDeepStrictEqual(linkFrom(to), link)) {
			short.to = to;
			delete fields[linkName];
		}
	}
	const hidden: Values = {};
	for (const [key, field] of Object.entries(fields)) {
		const isFree =
			!TAKEN.has(key) &&
			key !== component &&
			!Object.hasOwn(short, key) &&
			hasField(components, component, key);
		// A number as the first key would change places with the component.
		(isFree && !/^\d+$/.test(key) ? short : hidden)[key] = field;
	}
	if (Object.keys(hidden).length > 0) short.props = hidden;
	if (classes) {
		short.class = onlyRoot(
			mapValues(classes, (list) => (Array.isArray(list) ? list.join(' ') : String(list))),
		);
	}
	const lines: Record<string, string> = {};
	const long: Values = {};
	for (const [part, one] of Object.entries(styles ?? {})) {
		const css = writeCss(one);
		if (css === undefined) long[part] = one;
		else lines[part] = css;
	}
	if (Object.keys(lines).length > 0) short.css = onlyRoot(lines);
	if (Object.keys(long).length > 0) short.styles = long;
	const rest = Object.entries(node).filter(([key]) => !KNOWN.includes(key));
	if (rest.length > 0) short.node = Object.fromEntries(rest);
	if (children && value !== children) short.in = children;
	if (Object.keys(slots).length > 0) short.slots = slots;
	return short;
}

/** One line for each element: its id, component, classes, name and the start of its text. */
export function outlineOf(
	components: Components,
	nodes: readonly CompositionNode[],
	depth: number,
	indent = '',
): string[] {
	return nodes.flatMap((node) => {
		const { id, component, name, classes, props, slots = {} } = node;
		const main = mainField(components, component);
		const text = main && main.type !== 'code' ? props?.[main.handle] : undefined;
		const shown = typeof text === 'string' ? text.replace(/\s+/g, ' ') : '';
		const root = Array.isArray(classes?.root) ? classes.root.map((one) => `.${one}`).join('') : '';
		const inside = Object.values(slots).flat();
		const hidden = depth <= 1 ? elementsIn(inside).length : 0;
		const line = [
			`${indent}${id}: ${component}${root}`,
			name && `(${name})`,
			shown && `“${shown.length > 50 ? `${shown.slice(0, 50)}…` : shown}”`,
			hidden > 0 && `+${hidden} inside`,
		];
		const lines = [line.filter(Boolean).join(' ')];
		if (depth <= 1) return lines;
		return [...lines, ...outlineOf(components, inside, depth - 1, `${indent}  `)];
	});
}
