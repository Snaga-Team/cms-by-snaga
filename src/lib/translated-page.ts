import { isIndexField } from './indexing.ts';
import { arrange, spotOf, type Change, type Operation } from './arrangement.ts';
import {
	elementsIn,
	isComposition,
	isLocalPage,
	LOCAL,
	localPage,
	nodeAt,
	own,
	SHARED,
	sorted,
	type Components,
	type CompositionNode,
	type LocalElement,
	PAGE_BODY_ID,
	withPageBody,
} from './composition.ts';
import { statesOf } from './conditions.ts';
import { same } from './merge.ts';
import { isEmpty } from './is-empty.ts';
import type { Field } from './server/blueprints/blueprint-schema.ts';
import { isValues } from './structure.ts';
import { entriesOf, withValues, type StyleEntry } from './styles.ts';

/**
 * A page of elements in another language. It is empty, a `LocalPage` over the layout of the origin,
 * or a list of elements: a layout of its own. In all three an element is the same one by its id.
 */

type Values = Record<string, unknown>;
type Nodes = readonly CompositionNode[];

const nodesIn = (value: unknown): CompositionNode[] => (isComposition(value) ? value : []);

/** The layout is not the one of the origin any more. Without elements it is again. */
export const hasOwnLayout = (value: unknown): value is CompositionNode[] =>
	isComposition(value) && value.length > 0;

/** What the page says itself, by the id of the element. */
export function ownElements(value: unknown): Record<string, LocalElement> {
	if (isLocalPage(value)) return value[LOCAL];
	return Object.fromEntries(elementsIn(nodesIn(value)).map(({ node }) => [node.id, node]));
}

/** The name of a property in the set of `originOnly`. */
export const originOnlyName = (field: string, component: string, prop: string) =>
	`${field}/${component}.${prop}`;

/** For a page in the browser, where the blueprint is at hand. */
export const originOnlyIn =
	(components: Components) =>
	(component: string, prop: string): boolean =>
		own(components, component)?.fields.some(
			({ handle, localizable }) => handle === prop && !localizable,
		) === true;

/** Styles of the element with those of the language over them. */
function withStyles(styles: CompositionNode['styles'], local: unknown): CompositionNode['styles'] {
	return entriesOf(local).reduce<CompositionNode['styles']>(
		(all, { part, breakpoint, state, property, value }) =>
			withValues(all, [part, breakpoint, state], { [property]: value }),
		styles,
	);
}
const mapNodes = (
	nodes: Nodes,
	change: (node: CompositionNode) => CompositionNode,
): CompositionNode[] =>
	nodes.map((node) => {
		const next = change(node);
		if (!node.slots) return next;
		const slots = Object.entries(node.slots).map(([name, inside]) => [
			name,
			mapNodes(inside, change),
		]);
		return { ...next, slots: Object.fromEntries(slots) };
	});

/**
 * The page as the site shows it in this language. An element that the origin no longer has is not
 * there, and its texts wait in the file.
 */
export function showPage(
	value: unknown,
	origin: unknown,
	isOriginOnly: (component: string, prop: string) => boolean = () => false,
): unknown {
	if (isEmpty(value)) return origin;
	const isShared = isLocalPage(value);
	// Anything else is a mistake in the file, and others tell about it.
	if (!isShared && !isComposition(value)) return value;
	const elements = ownElements(value);
	const isStyled = isShared && !isEmpty(own(elements, PAGE_BODY_ID)?.styles);
	const source = isStyled ? withPageBody(nodesIn(origin)) : nodesIn(origin);
	const originals = new Map(elementsIn(source).map(({ node }) => [node.id, node]));
	if (isShared && originals.size === 0) return undefined;
	return mapNodes(isShared ? source : value, (node) => {
		const original = originals.get(node.id);
		if (original?.component !== node.component) return node;
		const local = own(elements, node.id);
		const props = { ...node.props };
		// Which section stands here is a part of the layout.
		if (isShared && node.component !== SHARED) {
			for (const [name, text] of Object.entries(local?.props ?? {})) {
				if (!isEmpty(text)) props[name] = text;
			}
		}
		for (const name of new Set([...Object.keys(props), ...Object.keys(original.props ?? {})])) {
			if (!isOriginOnly(node.component, name)) continue;
			const text = own(original.props ?? {}, name);
			if (isEmpty(text)) delete props[name];
			else props[name] = text;
		}
		const { props: _, styles: _styles, ...rest } = node;
		const styles = isShared ? withStyles(node.styles, local?.styles) : node.styles;
		return { ...rest, ...(Object.keys(props).length > 0 && { props }), ...(styles && { styles }) };
	});
}

// ——— What each text was translated from ———

const isNoted = (notes: unknown) => isLocalPage(notes) || isComposition(notes);
/** A value of the origin that a translation was made from. Undefined: nobody knows. */
export function noteOf(notes: unknown, id: string, prop: string): { value: unknown } | undefined {
	const element = own(ownElements(notes), id);
	if (!element) return undefined;
	// Files of older versions have the whole page here.
	if (isComposition(notes)) return { value: own(element.props ?? {}, prop) ?? null };
	const props = element.props ?? {};
	return Object.hasOwn(props, prop) ? { value: props[prop] } : undefined;
}

interface TranslatedProp {
	id: string;
	prop: string;
	value: unknown;
	/** Of the origin. */
	source: unknown;
}
/** Filled properties of elements that the origin has too. */
export function translatedProps(value: unknown, origin: unknown): TranslatedProp[] {
	const originals = new Map(elementsIn(nodesIn(origin)).map(({ node }) => [node.id, node]));
	return Object.entries(ownElements(value)).flatMap(([id, { props = {} }]) => {
		const original = originals.get(id);
		if (!original || original.component === SHARED) return [];
		return Object.entries(props).flatMap(([prop, one]) =>
			isEmpty(one)
				? []
				: [{ id, prop, value: one, source: own(original.props ?? {}, prop) ?? null }],
		);
	});
}
/**
 * Values that came into a separate layout together with it: nobody has translated them. A page
 * without any notes was made by hand, so nothing is known about it.
 */
export const copiedProps = (value: unknown, origin: unknown, notes: unknown): TranslatedProp[] =>
	isComposition(value) && isNoted(notes)
		? translatedProps(value, origin).filter(({ id, prop }) => !noteOf(notes, id, prop))
		: [];

/** Notes for the texts that the page has now. `seen` has the originals that a person looked at. */
export function notesFor(
	value: unknown,
	origin: unknown,
	/** The page before the edit, as the site shows it. */
	before: unknown,
	notes: unknown,
	seen: (id: string, prop: string) => { value: unknown } | undefined,
): { [LOCAL]: Record<string, LocalElement> } | undefined {
	const isSeparate = isComposition(value);
	const was = ownElements(before);
	const next: Record<string, { props: Values }> = {};
	const add = (id: string, prop: string, note: unknown) => {
		next[id] = { props: { ...next[id]?.props, [prop]: note ?? null } };
	};
	const originals = new Set(elementsIn(nodesIn(origin)).map(({ node }) => node.id));
	for (const { id, prop, value: text, source } of translatedProps(value, origin)) {
		const known = noteOf(notes, id, prop);
		const isSame = same(own(was, id)?.props?.[prop], text);
		const looked = seen(id, prop);
		if (looked) add(id, prop, looked.value);
		else if (known && isSame) add(id, prop, known.value);
		else if (isSeparate && !known && (same(text, source) || (isSame && isNoted(notes)))) continue;
		else add(id, prop, source);
	}
	// The element can come back to the origin, and then its translation still knows its age.
	for (const [id, { props = {} }] of Object.entries(ownElements(value))) {
		if (originals.has(id)) continue;
		for (const prop of Object.keys(props)) {
			const known = noteOf(notes, id, prop);
			if (known) add(id, prop, known.value);
		}
	}
	// Even an empty list tells that the texts of a separate layout are copies.
	return isSeparate || Object.keys(next).length > 0 ? { [LOCAL]: next } : undefined;
}

// ——— Styles of a language ———

/** The elements to arrange. With a shared layout each has only what this language says itself. */
export function nodesToArrange(value: unknown, origin: unknown): CompositionNode[] {
	if (hasOwnLayout(value)) return value;
	const elements = ownElements(value);
	return elementsIn(withPageBody(nodesIn(origin))).map(({ node: { id, component } }) => {
		const { props, styles } = own(elements, id) ?? {};
		return { id, component, ...(props && { props }), ...(styles && { styles }) };
	});
}
const SHARED_LAYOUT = 'The layout is the one of the main language. Customize it first';

export type PageOutcome =
	{ value: unknown; changes: Change[]; refused?: undefined } | { refused: string };
/** `arrange` for a page. `origin`: for a translation, the page that it is made from. */
export function arrangePage(
	components: Components,
	value: unknown,
	origin: { page: unknown } | undefined,
	operations: readonly Operation[],
	isLocked?: (node: CompositionNode) => boolean,
): PageOutcome {
	if (!origin || hasOwnLayout(value)) {
		const outcome = arrange(components, nodesIn(value), operations, isLocked);
		return outcome.refused === undefined
			? { value: outcome.nodes, changes: outcome.changes }
			: outcome;
	}
	const nodes = nodesToArrange(value, origin.page);
	/** Its own texts can move to other properties, but the elements are those of the origin. */
	const isLocal = (one: Operation) =>
		one.do === 'style' ||
		(one.do === 'remap' && nodeAt(nodes, one.id)?.component === one.component);
	if (!operations.every(isLocal)) return { refused: SHARED_LAYOUT };
	const outcome = arrange(components, nodes, operations, isLocked);
	if (outcome.refused !== undefined) return outcome;
	const { [PAGE_BODY_ID]: _page, ...others } = ownElements(value);
	const elements: Record<string, LocalElement> = others;
	for (const { id, props, styles } of outcome.nodes) {
		const { props: _, styles: _styles, ...rest } = own(elements, id) ?? {};
		elements[id] = { ...rest, ...(props && { props }), ...(styles && { styles }) };
	}
	return { value: localPage(elements), changes: outcome.changes };
}

/** True when the edit is about the layout or the look, even if the site shows the same page. */
export function changesLocalLayout(before: unknown, after: unknown): boolean {
	if (hasOwnLayout(before) !== hasOwnLayout(after)) return true;
	const looks = (value: unknown) =>
		isLocalPage(value)
			? JSON.stringify(
					sorted(
						Object.fromEntries(
							Object.entries(value[LOCAL])
								.filter(([, { styles }]) => !isEmpty(styles))
								.map(([id, { styles }]) => [id, styles]),
						),
					),
				)
			: '{}';
	return looks(before) !== looks(after);
}

// ——— Back to the layout of the origin ———

export interface Restoring {
	/** Only the translations. */
	value: unknown;
	/** Elements that the origin does not have. */
	local: CompositionNode[];
	/** Elements of the origin that the page does not have. */
	missing: CompositionNode[];
	/** Elements that stand somewhere else there. */
	moved: CompositionNode[];
	/** The same with other classes, bindings or another name. */
	changed: CompositionNode[];
	/** Values of CSS that differ from the origin, with the element that has them. */
	styles: { node: CompositionNode; entry: StyleEntry }[];
	/** Texts that no element of the origin takes. They stay in the file. */
	unmatched: { id: string; prop: string; value: unknown }[];
}
/** What the way back changes. Nothing that people have translated is lost. */
export function restoreLayout(
	components: Components,
	value: unknown,
	origin: unknown,
	/** Names of values that nobody has translated, as `<id>.<prop>`. */
	copied: ReadonlySet<string>,
): Restoring {
	const mine = elementsIn(nodesIn(value)).map(({ node }) => node);
	const originals = new Map(elementsIn(nodesIn(origin)).map(({ node }) => [node.id, node]));
	const ids = new Set(mine.map(({ id }) => id));
	const elements: Record<string, LocalElement> = {};
	const unmatched: Restoring['unmatched'] = [];
	for (const { id, component, props = {} } of mine) {
		if (component === SHARED) continue;
		const original = originals.get(id);
		const isMatched = original?.component === component;
		const kept = Object.entries(props).filter(([prop, text]) => {
			if (isEmpty(text)) return false;
			if (isMatched) {
				return !copied.has(`${id}.${prop}`) && !same(text, own(original.props ?? {}, prop));
			}
			const field = own(components, component)?.fields.find(({ handle }) => handle === prop);
			return field !== undefined && hasWords(field);
		});
		if (kept.length === 0) continue;
		elements[id] = { props: Object.fromEntries(kept) };
		if (!isMatched) unmatched.push(...kept.map(([prop, text]) => ({ id, prop, value: text })));
	}
	const nameOf = ({ part, breakpoint, state, property, value: text }: StyleEntry) =>
		JSON.stringify([part, breakpoint, state, property, text]);
	const matched = mine.flatMap((node) => {
		const original = originals.get(node.id);
		return original ? [{ node, original }] : [];
	});
	const placeIn = (nodes: Nodes, id: string) => {
		const { parent, slot, above } = spotOf(nodes, id)!;
		// Neighbours that only one of the pages has move nobody.
		return JSON.stringify([
			parent,
			slot,
			above.filter((one) => ids.has(one) && originals.has(one)).sort(),
		]);
	};
	const restOf = ({ name, classes, bind }: CompositionNode) =>
		JSON.stringify(sorted({ name, classes, bind }));
	return {
		value: localPage(elements),
		moved: matched.flatMap(({ node }) =>
			placeIn(nodesIn(value), node.id) === placeIn(nodesIn(origin), node.id) ? [] : [node],
		),
		changed: matched.flatMap(({ node, original }) =>
			restOf(node) === restOf(original) ? [] : [node],
		),
		local: mine.filter(({ id }) => !originals.has(id)),
		missing: [...originals.values()].filter(({ id }) => !ids.has(id)),
		styles: mine.flatMap((node) => {
			const original = originals.get(node.id);
			if (!original) return [];
			const known = new Set(entriesOf(original.styles).map(nameOf));
			return entriesOf(node.styles)
				.filter((entry) => !known.has(nameOf(entry)))
				.map((entry) => ({ node, entry }));
		}),
		unmatched,
	};
}
/** Texts of a shared layout whose elements the origin no longer has. */
export function waitingTexts(value: unknown, origin: unknown): Restoring['unmatched'] {
	if (!isLocalPage(value)) return [];
	return Object.entries(value[LOCAL]).flatMap(([id, { props = {} }]) =>
		nodeAt(origin, id)
			? []
			: Object.entries(props).map(([prop, text]) => ({ id, prop, value: text })),
	);
}

// ——— What is left to translate ———

/** The value is something to read, so another language needs its own. */
export function hasWords(field: Field): boolean {
	if (field.type === 'group' || field.type === 'repeater') return field.fields.some(hasWords);
	if (field.type === 'text') return field.format === undefined;
	return field.type === 'textarea' || field.type === 'rich_text';
}

export type PropState = 'translated' | 'outdated' | 'missing' | 'inherited' | 'origin';
export interface PropStatus {
	/** `<id>.<prop>`. */
	name: string;
	id: string;
	field: Field;
	state: PropState;
}
/** Every property of the page that the origin has too, in the order of the page. */
export function propStatuses(
	field: { handle: string; components: Components },
	page: {
		/** The translation itself. */
		value: unknown;
		origin: unknown;
		/** `<id>.<prop>` of values that the origin has changed since. */
		outdated: (name: string) => boolean;
		/** The same of values that came with a separate layout. */
		copied: (name: string) => boolean;
	},
): PropStatus[] {
	const isOriginOnly = originOnlyIn(field.components);
	const elements = ownElements(page.value);
	const isSeparate = isComposition(page.value);
	return elementsIn(nodesIn(page.origin)).flatMap(({ node }) => {
		const { id, component, props = {}, bind } = node;
		const local = own(elements, id);
		if (component === SHARED || (isSeparate && !local)) return [];
		const fields = own(field.components, component)?.fields ?? [];
		const filled = Object.entries(local?.props ?? {}).filter(([, text]) => !isEmpty(text));
		const states = statesOf({ fields }, { ...props, ...Object.fromEntries(filled) });
		return fields.flatMap((one): PropStatus[] => {
			if (states.get(one.handle)?.hidden) return [];
			const name = `${id}.${one.handle}`;
			const text = own(local?.props ?? {}, one.handle);
			const source = own(props, one.handle);
			if (isEmpty(text) && isEmpty(source)) return [];
			const status = (state: PropState) => [{ name, id, field: one, state }];
			if (isOriginOnly(component, one.handle)) return status('origin');
			// The value comes from its source, in the language of the page.
			if (isValues(bind) && Object.hasOwn(bind, one.handle)) return status('inherited');
			if (!isEmpty(text) && !page.copied(name)) {
				return status(page.outdated(name) ? 'outdated' : 'translated');
			}
			return status(hasWords(one) ? 'missing' : 'inherited');
		});
	});
}

/** What is left to do in a translation, in the order of the form. */
export function workLeft(
	fields: readonly Field[],
	data: {
		values: Values;
		origin: Values | undefined;
		/** Both take the name of a field, or the path of a text on a page. */
		outdated: (path: string) => boolean;
		copied: (path: string) => boolean;
		hidden: (handle: string) => boolean;
	},
): { path: string; state: 'outdated' | 'missing' }[] {
	const { values, origin = {}, outdated, copied, hidden } = data;
	return fields.flatMap((field): ReturnType<typeof workLeft> => {
		const { handle } = field;
		if (!field.localizable || hidden(handle) || isIndexField(handle)) return [];
		const value = values[handle];
		if (field.type === 'visual_editor') {
			return propStatuses(field, {
				value,
				origin: origin[handle],
				outdated: (name) => outdated(`${handle}.${name}`),
				copied: (name) => copied(`${handle}.${name}`),
			}).flatMap(({ name, state }) =>
				state === 'outdated' || state === 'missing' ? [{ path: `${handle}.${name}`, state }] : [],
			);
		}
		if (isEmpty(value)) return isEmpty(origin[handle]) ? [] : [{ path: handle, state: 'missing' }];
		return outdated(handle) ? [{ path: handle, state: 'outdated' }] : [];
	});
}
