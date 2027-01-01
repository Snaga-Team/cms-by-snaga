import type { Field } from './server/blueprints/blueprint-schema.ts';
import type { FieldError } from './field-types.ts';
import type { Source } from './bindings.ts';
import { labelFrom } from './blueprint-draft.ts';
import { isEmpty } from './is-empty.ts';
import { labelOfProperty } from './style-properties.ts';
import { classesOf, entriesOf, ROOT, showPlace } from './styles.ts';
import { isValues } from './structure.ts';
import { isRichText, type RichText } from './rich-text.ts';

type Values = Record<string, unknown>;

/** One element of a composition, as the file has it. What the CMS does not know stays in it. */
export interface CompositionNode {
	/** The same for as long as the element lives, wherever it moves. */
	id: string;
	/** Handle of a component. */
	component: string;
	props?: Values;
	/** Elements inside, by the handle of the slot. */
	slots?: Record<string, CompositionNode[]>;
	/** Given by people instead of the name of the component. */
	name?: string;
	/** Its place and the elements inside stay as they are. What they say can be edited. */
	locked?: boolean;
	/**
	 * Properties that take their value from elsewhere, see `bindings.ts`. The one in `props` is shown
	 * while the source has nothing.
	 */
	bind?: Record<string, Source>;
	/** Values of CSS, see `styles.ts`. A file edited by hand can have anything here. */
	styles?: Record<string, unknown>;
	/** Handles of shared classes for each part. A later one is stronger, and `styles` are above all. */
	classes?: Record<string, unknown>;
}

/** An element that a new component starts with. It gets its id on the page. */
export interface NewElement extends Omit<CompositionNode, 'id' | 'slots'> {
	slots?: Record<string, NewElement[]>;
}

export interface Slot {
	label: string;
	/** Handles of the components that fit. Undefined: all of them. */
	accepts?: string[] | undefined;
	min?: number | undefined;
	max?: number | undefined;
	/** The order of the elements can be changed. */
	reorder: boolean;
	/** The elements can be removed. */
	remove: boolean;
	/** What a new component has here. */
	defaults: NewElement[];
}

/** Values that a developer has prepared. */
export interface Example {
	label: string;
	props: Values;
	slots: Record<string, NewElement[]>;
}

/** What the editor and the server know about a component. How it looks is up to the site. */
export interface ComponentInfo {
	label: string;
	/** Of the component library. */
	group: string;
	/** Code of SVG. Undefined: the icon of the CMS. */
	icon?: string | undefined;
	/** For the section Components, as `examples`. */
	description?: string | undefined;
	examples?: Example[] | undefined;
	/** The only components it can be directly inside of. Undefined: it stands anywhere. */
	parents?: string[] | undefined;
	fields: Field[];
	slots: Record<string, Slot>;
	/** Parts that can have a style of their own. They take no elements. */
	styles: Record<string, string>;
}
export type Components = Readonly<Record<string, ComponentInfo>>;

/** The slot for ordinary content. In Svelte it is the snippet `children`. */
export const CHILDREN = 'children';
/** The place in a template where an entry puts its own elements. */
export const BODY = 'body';
/**
 * A section that many pages share. `props.section` is its handle and `props.variant` the look that this
 * place has chosen; the elements themselves stay in the definition.
 */
export const SHARED = 'shared_section';
/**
 * The page around all elements, `<body>` of the site. It is kept in the list like an element, first
 * and with this id, only while it has styles, and no element is inside it.
 */
export const PAGE_BODY = 'page_body';
export const PAGE_BODY_ID = 'page-body';
/** Kept here, and not in `components.ts`, which takes its names from this file. */
export const COLLECTION_LIST = 'collection_list';
/** A place on the page for links with `#`. */
export const ANCHOR = 'anchor';
/** Its slot that is shown in the place of the cards when there are no entries. */
export const EMPTY_SLOT = 'empty';
/** Shows what the visitor has searched for, not a collection. */
export const isSearchList = ({ component, props }: Pick<CompositionNode, 'component' | 'props'>) =>
	component === COLLECTION_LIST && isValues(props) && props.source === 'search';
/** The field that leads to such a list. */
export const SEARCH = 'search';
/** The list has links to the entries that it does not show. */
export const hasPages = ({ component, props }: Pick<CompositionNode, 'component' | 'props'>) =>
	component === COLLECTION_LIST && props?.pages === true;
/**
 * What its card cannot have, at any depth. A list in a list would multiply the page. A shared section
 * and Body bring elements that are not known here, and a list can be among them.
 */
const NOT_IN_CARD = [COLLECTION_LIST, SHARED, BODY];
export const fitsInCard = (component: string) => !NOT_IN_CARD.includes(component);
/** Links in a link are not HTML: a browser would tear them apart. */
const LINKS = ['button', 'link', 'link_block'];
/** Far more than a page needs. It keeps the server safe from an endless request. */
const MOST_LEVELS = 100;

/** `hasOwn`, because a name such as `constructor` exists on every object. */
export const own = <T>(record: Readonly<Record<string, T>>, name: string): T | undefined =>
	Object.hasOwn(record, name) ? record[name] : undefined;

const isId = (id: string) => /^[\w-]{1,64}$/.test(id);
const isNode = (value: unknown): value is CompositionNode =>
	isValues(value) &&
	typeof value.id === 'string' &&
	isId(value.id) &&
	typeof value.component === 'string' &&
	/^[a-z][a-z0-9_]*$/.test(value.component) &&
	(value.props === undefined || isValues(value.props)) &&
	(value.slots === undefined ||
		(isValues(value.slots) && Object.values(value.slots).every(Array.isArray)));

export const isComposition = (value: unknown): value is CompositionNode[] =>
	Array.isArray(value) && value.length > 0 && value.every(isNode);

/** Why the value is not a composition at all. Undefined when it is one. */
export function compositionProblem(value: unknown): string | undefined {
	const ids = new Set<string>();
	const visit = (list: unknown, level: number): string | undefined => {
		if (!Array.isArray(list)) return 'must be a list of elements';
		if (level > MOST_LEVELS) return `goes at most ${MOST_LEVELS} levels deep`;
		for (const node of list) {
			if (!isNode(node)) return 'has something that is not an element';
			if (ids.has(node.id)) return `has two elements with the id “${node.id}”`;
			ids.add(node.id);
			for (const inside of Object.values(node.slots ?? {})) {
				const problem = visit(inside, level + 1);
				if (problem) return problem;
			}
		}
		return undefined;
	};
	return visit(value, 1);
}

interface FoundElement {
	node: CompositionNode;
	/** Those around it, the outermost first. */
	parents: CompositionNode[];
}
/** Every element of the page, in its order. */
export function elementsIn(
	nodes: readonly CompositionNode[],
	parents: CompositionNode[] = [],
): FoundElement[] {
	return nodes.flatMap((node) => [
		{ node, parents },
		...Object.values(node.slots ?? {}).flatMap((inside) => elementsIn(inside, [...parents, node])),
	]);
}
/** Every formatted text of a value: the value itself, or the texts in the props of its elements. */
export function textsIn(value: unknown): RichText[] {
	if (isRichText(value)) return [value];
	if (!isComposition(value)) return [];
	return elementsIn(value).flatMap(({ node }) =>
		Object.values(node.props ?? {}).filter(isRichText),
	);
}
/** The same value with each formatted text changed by `change`. Everything else stays. */
export function mapTexts(value: unknown, change: (text: RichText) => RichText): unknown {
	if (isRichText(value)) return change(value);
	if (!isComposition(value)) return value;
	const visit = (nodes: readonly CompositionNode[]): CompositionNode[] =>
		nodes.map((node) => ({
			...node,
			...(node.props && {
				props: Object.fromEntries(
					Object.entries(node.props).map(([name, inside]) => [
						name,
						isRichText(inside) ? change(inside) : inside,
					]),
				),
			}),
			...(node.slots && {
				slots: Object.fromEntries(
					Object.entries(node.slots).map(([name, inside]) => [name, visit(inside)]),
				),
			}),
		}));
	return visit(value);
}
export const elementAt = (value: unknown, id: string | undefined): FoundElement | undefined =>
	isComposition(value) ? elementsIn(value).find(({ node }) => node.id === id) : undefined;
export const pageBodyIn = (nodes: readonly CompositionNode[]): CompositionNode | undefined =>
	nodes.find(({ component, id }) => component === PAGE_BODY && id === PAGE_BODY_ID);
/** So that there is something to give a style to. */
export const withPageBody = (nodes: readonly CompositionNode[]): readonly CompositionNode[] =>
	nodeAt(nodes, PAGE_BODY_ID) ? nodes : [{ id: PAGE_BODY_ID, component: PAGE_BODY }, ...nodes];
export const nodeAt = (value: unknown, id: string) => elementAt(value, id)?.node;

/**
 * A translation of a page that keeps the layout of the origin: only what is its own, by the id of the
 * element. The hyphen keeps the name apart from handles of fields.
 */
export const LOCAL = 'by-element';
export interface LocalElement {
	props?: Values;
	styles?: Record<string, unknown>;
}
interface LocalPage {
	[LOCAL]: Record<string, LocalElement>;
}
const isOptional = (value: unknown) => value === undefined || isValues(value);
export const isLocalPage = (value: unknown): value is LocalPage =>
	isValues(value) &&
	Object.keys(value).length === 1 &&
	isValues(value[LOCAL]) &&
	Object.entries(value[LOCAL]).every(
		([id, one]) =>
			isId(id) &&
			isValues(one) &&
			Object.keys(one).every((name) => name === 'props' || name === 'styles') &&
			isOptional(one.props) &&
			isOptional(one.styles),
	);
/** The page without elements that say nothing of their own. Undefined when none is left. */
export function localPage(elements: Record<string, LocalElement>): LocalPage | undefined {
	const filled = Object.entries(elements).flatMap(([id, { props, styles }]) => {
		const own = Object.entries(props ?? {}).filter(([, value]) => !isEmpty(value));
		const one: LocalElement = {
			...(own.length > 0 && { props: Object.fromEntries(own) }),
			...(!isEmpty(styles) && { styles: styles! }),
		};
		return Object.keys(one).length > 0 ? [[id, one] as const] : [];
	});
	return filled.length > 0 ? { [LOCAL]: Object.fromEntries(filled) } : undefined;
}

/**
 * Edits name what they change by a path: `title` is a field, and `editor.offer-title.text` is a
 * value of one element. So people who edit different elements do not get in the way of each other.
 */
export function partsOf(path: string): { field: string; id?: string; prop?: string } {
	const [field, id, prop] = path.split('.') as [string, string?, string?];
	return { field, ...(id !== undefined && { id }), ...(prop !== undefined && { prop }) };
}
/** Undefined also when the element is gone. */
export function readPath(values: Values, path: string): unknown {
	const { field, id, prop } = partsOf(path);
	if (id === undefined) return values[field];
	const page = values[field];
	const props = isLocalPage(page) ? own(page[LOCAL], id)?.props : nodeAt(page, id)?.props;
	return prop === undefined || !props ? undefined : own(props, prop);
}
/**
 * The value of the whole field after the edit. Without the element nothing changes. A page with no
 * elements of its own is a translation: the caller knows that the origin has the element.
 */
export function writePath(values: Values, path: string, value: unknown): unknown {
	const { field, id, prop } = partsOf(path);
	if (id === undefined) return value;
	const visit = (nodes: CompositionNode[]): CompositionNode[] =>
		nodes.map((node) => {
			if (node.id === id && prop !== undefined) {
				const { [prop]: _, ...others } = node.props ?? {};
				if (!isEmpty(value)) return { ...node, props: { ...node.props, [prop]: value } };
				const { props: _props, ...bare } = node;
				return node.props ? { ...node, props: others } : bare;
			}
			if (!node.slots) return node;
			const slots = Object.entries(node.slots).map(([name, inside]) => [name, visit(inside)]);
			return { ...node, slots: Object.fromEntries(slots) };
		});
	const now = values[field];
	if (isComposition(now)) return visit(now);
	if (prop === undefined || !(isEmpty(now) || isLocalPage(now))) return now;
	const elements = isLocalPage(now) ? now[LOCAL] : {};
	const element = own(elements, id);
	return localPage({
		...elements,
		[id]: { ...element, props: { ...element?.props, [prop]: value } },
	});
}
export const hasElement = (values: Values, path: string): boolean => {
	const { field, id } = partsOf(path);
	return id === undefined || nodeAt(values[field], id) !== undefined;
};

/** The composition without what its elements say: this part needs the right `design`. */
function structureOf(value: unknown): unknown {
	if (isEmpty(value)) return undefined;
	if (!isComposition(value)) return value;
	return value.map(({ props, slots = {}, ...rest }) => ({
		...rest,
		// Which section stands here is a part of the layout, not a text.
		...(rest.component === SHARED && { props }),
		slots: Object.entries(slots)
			.filter(([, inside]) => inside.length > 0)
			.map(([name, inside]) => [name, structureOf(inside)]),
	}));
}

/** `before` and `after`: values of the form as the page shows them. */
export const changesStructure = (
	fields: readonly Field[],
	before: Values,
	after: Values,
): boolean =>
	fields.some(
		({ type, handle }) =>
			type === 'visual_editor' &&
			JSON.stringify(sorted(structureOf(before[handle]))) !==
				JSON.stringify(sorted(structureOf(after[handle]))),
	);
/** The order of keys means nothing. */
export const sorted = (value: unknown): unknown =>
	Array.isArray(value)
		? value.map(sorted)
		: isValues(value)
			? Object.fromEntries(
					Object.keys(value)
						.sort()
						.map((key) => [key, sorted(value[key])]),
				)
			: value;

/** A component that is gone still has a name to show. */
export const labelOfComponent = (components: Components, handle: string): string =>
	own(components, handle)?.label ?? labelFrom(handle);
/** The one that people see. A file edited by hand can have anything for a name. */
export const labelOfNode = (components: Components, { name, component }: CompositionNode): string =>
	(typeof name === 'string' && name.trim()) || labelOfComponent(components, component);

/** `Heading · Text`: a field, an element of a page or one of its values. */
export function labelOfPath(
	field: { label: string; components?: Components },
	page: unknown,
	path: string,
): string {
	const { id, prop } = partsOf(path);
	const node = id === undefined ? undefined : nodeAt(page, id);
	if (!node || !field.components) return field.label;
	const value = own(field.components, node.component)?.fields.find((f) => f.handle === prop);
	const label = labelOfNode(field.components, node);
	return value ? `${label} · ${value.label}` : label;
}

export const missingText = (label: string) =>
	`${label} is no longer registered. Its data is retained.`;

/** Values, bindings and slots that the component does not have. The site does not show them. */
export function leftoversOf(
	{ fields, slots }: ComponentInfo,
	node: CompositionNode,
): { props: Values; slots: [string, CompositionNode[]][] } {
	const known = new Set(fields.map(({ handle }) => handle));
	return {
		props: Object.fromEntries(
			Object.entries({ ...(isValues(node.bind) && node.bind), ...node.props }).filter(
				([handle]) => !known.has(handle),
			),
		),
		slots: Object.entries(node.slots ?? {}).filter(
			([handle, inside]) => inside.length > 0 && !Object.hasOwn(slots, handle),
		),
	};
}

/** `Icon or SVG`. */
function listComponents(components: Components, handles: readonly string[]): string {
	const labels = handles.map((handle) => labelOfComponent(components, handle));
	const last = labels.pop()!;
	return labels.length > 0 ? `${labels.join(', ')} or ${last}` : last;
}
const elements = (amount: number) => `${amount} element${amount === 1 ? '' : 's'}`;

/** `handle` is the id of the element. */
interface CompositionError extends FieldError {
	/** How many elements a slot has above its limit. */
	extra?: number;
	/** The property of the element with the mistake. */
	prop?: string;
}

/** Whether one component can be directly inside another. */
export function fits(components: Components, component: string, around: string, slot: string) {
	const { accepts } = own(own(components, around)?.slots ?? {}, slot) ?? {};
	const { parents } = own(components, component) ?? {};
	return (accepts?.includes(component) ?? true) && (parents?.includes(around) ?? true);
}

/**
 * Whether every element is in its place. A draft may be incomplete, so slots that wait for elements
 * matter only for publishing. The value already has the right form.
 */
export function compositionErrors(
	components: Components,
	nodes: readonly CompositionNode[],
	mode: 'draft' | 'publish',
	checkProps: (fields: Field[], props: Values) => FieldError[],
	/** Only the server knows the grammar of CSS. */
	checkStyles: (styles: unknown) => string[] = () => [],
): CompositionError[] {
	const errors: CompositionError[] = [];
	const visit = (
		node: CompositionNode,
		inLink: boolean,
		inList: boolean,
		/** In the Empty slot of a list there is no entry. */
		hasEntry: boolean,
		around?: string,
	) => {
		const { id, component, props = {}, slots = {}, bind = {} } = node;
		const label = labelOfComponent(components, component);
		const add = (message: string, extra?: number) =>
			errors.push({ handle: id, message, ...(extra !== undefined && { extra }) });
		const info = own(components, component);
		if (!info) {
			add(missingText(label));
			// Nobody knows what may be inside, and none of it is shown.
			return;
		}
		if (component === PAGE_BODY && (around !== undefined || id !== PAGE_BODY_ID)) {
			add(`${label} cannot be among the elements`);
		}
		if (inLink && LINKS.includes(component)) add(`${label} cannot be inside a Link Block`);
		if (inList && !fitsInCard(component)) add(`${label} cannot be inside a Collection List`);
		if (info.parents && !(around !== undefined && info.parents.includes(around))) {
			add(`${label} can only be inside ${listComponents(components, info.parents)}`);
		}
		for (const [prop, source] of Object.entries(isValues(bind) ? bind : {})) {
			if (hasEntry || !isValues(source) || !('item' in source)) continue;
			const name = info.fields.find(({ handle }) => handle === prop)?.label ?? labelFrom(prop);
			add(
				`${label}: ${name} shows an entry of a list, so it can only be in a Collection List, in its Item`,
			);
		}
		// What the source gives is known only on the page, so here nothing is missing.
		const fields = info.fields.map((field) =>
			isValues(bind) && Object.hasOwn(bind, field.handle) ? { ...field, required: false } : field,
		);
		for (const { handle: prop, message } of checkProps(fields, props)) {
			errors.push({ handle: id, message: `${label}: ${message}`, prop });
		}
		for (const message of checkStyles(node.styles)) add(`${label}: ${message}`);
		for (const [handle, inside] of leftoversOf(info, { id, component, slots }).slots) {
			add(`${label} has no slot “${handle}”. ${elements(inside.length)} in it would not be shown`);
		}
		for (const [handle, slot] of Object.entries(info.slots)) {
			const inside = own(slots, handle) ?? [];
			const { accepts, min = 0, max = Infinity } = slot;
			const extra = inside.length - max;
			if (extra > 0) add(`${label}: ${slot.label} takes at most ${elements(max)}`, extra);
			if (mode === 'publish' && inside.length < min) {
				add(`${label}: ${slot.label} needs at least ${elements(min)}`);
			}
			for (const child of inside) {
				if (accepts && !accepts.includes(child.component)) {
					errors.push({
						handle: child.id,
						message: `${labelOfComponent(components, child.component)} does not fit in ${slot.label} of ${label}. It takes ${listComponents(components, accepts)}`,
					});
				}
				visit(
					child,
					inLink || component === 'link_block',
					inList || component === COLLECTION_LIST,
					component === COLLECTION_LIST ? handle === CHILDREN : hasEntry,
					component,
				);
			}
		}
	};
	for (const node of nodes) visit(node, false, false, false);
	// The address of the page has one number.
	const paged = elementsIn(nodes).filter(({ node }) => hasPages(node));
	for (const { node } of paged.length > 1 ? paged : []) {
		const message = `${labelOfComponent(components, node.component)}: only one list on a page can have pages`;
		errors.push({ handle: node.id, message, prop: 'pages' });
	}
	return errors;
}

/**
 * Mistakes that `after` has and `before` did not. A component can change under a saved page, and
 * that must not stop people from saving the rest of it.
 */
export function newErrors(
	before: readonly CompositionError[],
	after: readonly CompositionError[],
): CompositionError[] {
	const known = new Map(before.map((error) => [`${error.handle} ${error.message}`, error]));
	return after.filter((error) => {
		const old = known.get(`${error.handle} ${error.message}`);
		return !old || (error.extra ?? 0) > (old.extra ?? 0);
	});
}

/** What a template can have: all components of the site and the place for the entry. */
export const withBody = (components: Components): Components => ({
	...components,
	[BODY]: { label: 'Body', group: 'Template', fields: [], slots: {}, styles: {} },
});
/** A shared section stands on many pages and has none of its own. */
export function withoutPageBody(components: Components): Components {
	const { [PAGE_BODY]: _, ...others } = components;
	return others;
}
/** Without the place the elements of an entry would leave the site, with two they would repeat. */
export function bodyErrors(
	nodes: readonly CompositionNode[],
	mode: 'draft' | 'publish',
): FieldError[] {
	const bodies = elementsIn(nodes).filter(({ node }) => node.component === BODY);
	if (bodies.length > 1) {
		return [{ handle: bodies[1]!.node.id, message: 'A template has one Body' }];
	}
	return mode === 'publish' && bodies.length === 0
		? [{ handle: '', message: 'Add Body: this is where entries put their own content' }]
		: [];
}

/** Shared sections among the elements, with the variant that each place asks for. */
export const sectionsIn = (nodes: readonly CompositionNode[]) =>
	elementsIn(nodes).flatMap(({ node }) => {
		if (node.component !== SHARED) return [];
		const { section, variant } = node.props ?? {};
		return typeof section === 'string'
			? [{ node, section, variant: typeof variant === 'string' && variant ? variant : undefined }]
			: [];
	});

/** A field of an entry in a list, or its address, which starts with `@`. */
export const itemName = (item: string) => `${labelFrom(item.replace('@', ''))} of the entry`;
const showBindings = (bind: Record<string, Source>): string[] =>
	Object.entries(isValues(bind) ? bind : {}).map(([prop, source]) => {
		const from =
			'entry' in source
				? labelFrom(source.entry)
				: 'item' in source
					? itemName(source.item)
					: 'global' in source
						? `${labelFrom(source.global)} / ${labelFrom(source.field)}`
						: 'a file';
		return `${labelFrom(prop)} uses ${from}`;
	});
/** `Padding top 40px (Label, Tablet, Hover)`: only what is not usual has a place in brackets. */
export const showStyles = (styles: unknown): string[] =>
	entriesOf(styles).map(({ part, breakpoint, state, property, value }) => {
		const place = [
			...(part === ROOT ? [] : [labelFrom(part)]),
			...showPlace({ breakpoint, state }),
		];
		const text = typeof value === 'string' ? value : 'a file';
		return `${labelOfProperty(property)} ${text}${place.length > 0 ? ` (${place.join(', ')})` : ''}`;
	});
const showClasses = (classes: unknown): string[] =>
	Object.entries(classesOf(classes)).map(
		([part, names]) =>
			`Classes ${names.map(labelFrom).join(', ')}${part === ROOT ? '' : ` (${labelFrom(part)})`}`,
	);
/** For comparing versions: one line for an element, with those inside under it. */
export function showComposition(
	nodes: readonly CompositionNode[],
	showProps: (props: Values) => string[],
	level = 0,
): string {
	return nodes
		.flatMap(({ component, props = {}, slots = {}, bind = {}, styles, classes }) => [
			'  '.repeat(level) +
				[
					labelFrom(component),
					...showProps(props),
					...showBindings(bind),
					...showClasses(classes),
					...showStyles(styles),
				].join(' · '),
			...Object.values(slots).flatMap((inside) =>
				inside.length > 0 ? [showComposition(inside, showProps, level + 1)] : [],
			),
		])
		.join('\n');
}
