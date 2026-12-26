import {
	bodyErrors,
	CHILDREN,
	compositionErrors,
	fits,
	compositionProblem,
	elementsIn,
	labelOfNode,
	newErrors,
	nodeAt,
	own,
	sorted,
	type Components,
	type CompositionNode,
	type NewElement,
	type Slot,
	PAGE_BODY,
	PAGE_BODY_ID,
	pageBodyIn,
	withPageBody,
} from './composition.ts';
import type { Source } from './bindings.ts';
import { samplesOf } from './components.ts';
import { isEmpty } from './is-empty.ts';
import type { Field } from './server/blueprints/blueprint-schema.ts';
import { propertyNames, type StyleProperty } from './style-properties.ts';
import {
	classesOf,
	entriesOf,
	withValues,
	type Breakpoint,
	type State,
	type StyleEntry,
	type StyleValue,
} from './styles.ts';

/** Where an element goes. */
export interface Place {
	/** Id of the element around it. Undefined: the page itself. */
	parent?: string | undefined;
	slot: string;
	/** Id of the next element. Undefined: the last one. */
	before?: string | undefined;
}
export type Operation =
	| { do: 'insert'; node: CompositionNode; to: Place }
	| { do: 'move'; id: string; to: Place }
	| { do: 'remove'; id: string }
	/** An empty name gives the one of the component back. */
	| { do: 'name'; id: string; name: string }
	| { do: 'lock'; id: string; locked: boolean }
	/**
	 * Gives a property a source, or takes it away. With `value` the own value changes in the same step:
	 * without a source the property keeps what the page has shown.
	 */
	| { do: 'bind'; id: string; prop: string; source?: Source | undefined; value?: unknown }
	/** Values of one part of the element, for a width and a state. `null` takes a value away. */
	| ({ do: 'style'; id: string; values: Record<StyleProperty, StyleValue | null> } & StylePlace)
	/** Shared classes of one part, all of them in their order. */
	| { do: 'classes'; id: string; part: string; classes: string[] }
	/**
	 * For a component that has changed or is gone: the element becomes `component`, and values and
	 * bindings move to other properties, by the old name. What is not named stays as it is.
	 */
	| { do: 'remap'; id: string; component: string; props: Record<string, string> };
interface StylePlace {
	part: string;
	breakpoint: Breakpoint;
	state: State;
}

/** What one person does at once. All of it happens or nothing. */
export interface Arrangement {
	/** A request can come twice, and this tells it. */
	id: string;
	/** Handle of the field. */
	field: string;
	operations: Operation[];
}

/** Where an element is, told so that it is found again after others have worked around it. */
interface Spot extends Pick<Place, 'parent' | 'slot'> {
	above: string[];
	below: string[];
}
interface Stand {
	node: CompositionNode;
	spot: Spot;
}
/** What an operation has done. Read backwards it is the way back. */
export type Change =
	/** Without `before` the element is new, without `after` it is gone. */
	| { id: string; before?: Stand | undefined; after?: Stand | undefined }
	| { id: string; trait: 'name' | 'locked'; before: unknown; after: unknown }
	| { id: string; prop: string; before: Supply; after: Supply }
	| {
			id: string;
			style: StylePlace;
			before: Record<StyleProperty, StyleValue | null>;
			after: Record<StyleProperty, StyleValue | null>;
	  }
	| { id: string; part: string; before: string[]; after: string[] }
	| { id: string; props: Record<string, string>; from: string; component: string };
/** Where a property takes its value. */
interface Supply {
	source?: Source | undefined;
	/** Its own value. `null`: none. Undefined: this change is not about it. */
	value?: unknown;
}

type Nodes = readonly CompositionNode[];

/** Undefined: there is no such element. */
export function listAt(nodes: Nodes, { parent, slot }: Pick<Place, 'parent' | 'slot'>) {
	if (parent === undefined) return nodes;
	const node = nodeAt(nodes, parent);
	return node && (own(node.slots ?? {}, slot) ?? []);
}
/** Slots with nothing in them are not kept: a file does not have them either. */
function withList(
	nodes: Nodes,
	{ parent, slot }: Pick<Place, 'parent' | 'slot'>,
	list: Nodes,
): CompositionNode[] {
	if (parent === undefined) return [...list];
	return nodes.map((node) => {
		if (node.id !== parent && !node.slots) return node;
		const { slots = {}, ...bare } = node;
		const next =
			node.id === parent
				? { ...slots, [slot]: [...list] }
				: Object.fromEntries(
						Object.entries(slots).map(([name, inside]) => [
							name,
							withList(inside, { parent, slot }, list),
						]),
					);
		const filled = Object.entries(next).filter(([, inside]) => inside.length > 0);
		return filled.length > 0 ? { ...bare, slots: Object.fromEntries(filled) } : bare;
	});
}

export function spotOf(nodes: Nodes, id: string): Spot | undefined {
	const parent = elementsIn(nodes)
		.find(({ node }) => node.id === id)
		?.parents.at(-1);
	const lists: [string, Nodes][] = parent
		? Object.entries(parent.slots ?? {})
		: [[CHILDREN, nodes]];
	for (const [slot, list] of lists) {
		const ids = list.map((node) => node.id);
		const at = ids.indexOf(id);
		if (at < 0) continue;
		return { parent: parent?.id, slot, above: ids.slice(0, at), below: ids.slice(at + 1) };
	}
	return undefined;
}
/** The same place among those who are there now. Undefined: the element around it is gone. */
function placeOf(nodes: Nodes, { parent, slot, above, below }: Spot): Place | undefined {
	const ids = listAt(nodes, { parent, slot })?.map(({ id }) => id);
	if (!ids) return undefined;
	const last = above.findLast((id) => ids.includes(id));
	const before = below.find((id) => ids.includes(id)) ?? (last && ids[ids.indexOf(last) + 1]);
	return { parent, slot, before };
}
/** Nobody has moved the element from there. */
const isStill = (now: Spot | undefined, then: Spot) =>
	now !== undefined &&
	now.parent === then.parent &&
	now.slot === then.slot &&
	!now.above.some((id) => then.below.includes(id)) &&
	!now.below.some((id) => then.above.includes(id));

/** The order of keys and empty parts mean nothing. */
const essence = ({ props = {}, slots = {}, ...rest }: CompositionNode): object => ({
	...rest,
	props,
	slots: Object.entries(slots)
		.filter(([, inside]) => inside.length > 0)
		.map(([slot, inside]) => [slot, inside.map(essence)])
		.sort(([a], [b]) => String(a).localeCompare(String(b))),
});
const sameJson = (a: unknown, b: unknown) =>
	(isEmpty(a) && isEmpty(b)) || JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
const sameNode = (a: CompositionNode, b: CompositionNode) =>
	JSON.stringify(sorted(essence(a))) === JSON.stringify(sorted(essence(b)));

const idsIn = (node: CompositionNode) => elementsIn([node]).map((one) => one.node.id);

/** Why the elements stay as they are, in words for people. */
class Refusal extends Error {}
const GONE = 'That place is no longer on the page';

type Outcome =
	{ nodes: CompositionNode[]; changes: Change[]; refused?: undefined } | { refused: string };

/**
 * The one check of a place for everything that adds, moves or takes away elements: in the browser
 * while a person looks for the place, and on the server when they have chosen it.
 *
 * `isLocked` adds locks that only this person has.
 */
export function arrange(
	components: Components,
	nodes: Nodes,
	operations: readonly Operation[],
	isLocked: (node: CompositionNode) => boolean = () => false,
): Outcome {
	const locked = (node: CompositionNode) => node.locked === true || isLocked(node);
	const label = (node: CompositionNode) => labelOfNode(components, node);
	const changes: Change[] = [];
	const hasPage = own(components, PAGE_BODY) !== undefined;
	let now: Nodes = hasPage ? withPageBody(nodes) : nodes;
	/** Elements that Undo gives a component back that the site no longer has. */
	const unregistered = new Set<string>();

	const find = (id: string) => {
		const found = elementsIn(now).find(({ node }) => node.id === id);
		if (!found) throw new Refusal('This element is no longer on the page');
		return found;
	};
	const requireOpen = (around: CompositionNode[]) => {
		const closed = around.find(locked);
		if (closed) throw new Refusal(`${label(closed)} is locked`);
	};
	const slotOf = ({ parent, slot }: Pick<Place, 'parent' | 'slot'>): Slot | undefined => {
		if (parent === undefined) return undefined;
		const { node } = find(parent);
		const info = own(components, node.component);
		if (!info) throw new Refusal(`${label(node)} is no longer registered`);
		const found = own(info.slots, slot);
		if (!found) throw new Refusal(`${label(node)} has no place for other elements`);
		return found;
	};
	const put = (node: CompositionNode, { before, ...where }: Place): Stand => {
		const { parent } = where;
		if (parent !== undefined) {
			if (!nodeAt(now, parent)) throw new Refusal(GONE);
			const { node: around, parents } = find(parent);
			requireOpen([...parents, around]);
			slotOf(where);
		}
		const list = listAt(now, where)!;
		const at = before === undefined ? list.length : list.findIndex(({ id }) => id === before);
		if (at < 0) throw new Refusal(GONE);
		now = withList(now, where, [...list.slice(0, at), node, ...list.slice(at)]);
		return { node, spot: spotOf(now, node.id)! };
	};
	/** `to`: undefined when the element leaves the page. */
	const take = (id: string, to: Place | undefined): Stand => {
		const { node, parents } = find(id);
		requireOpen([...parents, node]);
		const spot = spotOf(now, id)!;
		const parent = parents.at(-1);
		// What nobody describes any more has no rules, and it has to be possible to clean it up.
		const info = parent && own(components, parent.component);
		const slot = info && own(info.slots, spot.slot);
		const stays = to?.parent === spot.parent && to?.slot === spot.slot;
		if (slot && !stays && !slot.remove) {
			throw new Refusal(`${label(node)} has to stay in ${slot.label} of ${label(parent)}`);
		}
		if (slot && stays && !slot.reorder) {
			throw new Refusal(`The order in ${slot.label} of ${label(parent)} is fixed`);
		}
		const list = listAt(now, spot)!;
		now = withList(
			now,
			spot,
			list.filter((one) => one.id !== id),
		);
		return { node, spot };
	};
	const run = (operation: Operation) => {
		if (operation.do === 'insert') {
			const { node, to } = operation;
			if (node.component === PAGE_BODY) throw new Refusal(`${label(node)} is on the page already`);
			if (idsIn(node).some((id) => nodeAt(now, id))) {
				throw new Refusal(`${label(node)} is on the page already`);
			}
			changes.push({ id: node.id, after: put(node, to) });
			return;
		}
		const { id } = operation;
		const { node } = find(id);
		if (node.component === PAGE_BODY && operation.do !== 'style' && operation.do !== 'classes') {
			throw new Refusal(`${label(node)} stays as it is. Only its look can change`);
		}
		switch (operation.do) {
			case 'move': {
				const { to } = operation;
				const here = spotOf(now, id)!;
				const isHere = to.parent === here.parent && to.slot === here.slot;
				if (to.before === id || (isHere && to.before === here.below[0])) return;
				if (to.parent !== undefined && idsIn(node).includes(to.parent)) {
					throw new Refusal(`${label(node)} cannot be inside itself`);
				}
				const before = take(id, to);
				changes.push({ id, before, after: put(node, to) });
				return;
			}
			case 'remove': {
				const closed = elementsIn([node]).find((one) => locked(one.node));
				if (closed) throw new Refusal(`${label(closed.node)} is locked`);
				changes.push({ id, before: take(id, undefined) });
				return;
			}
			case 'name':
			case 'lock': {
				const trait = operation.do === 'name' ? 'name' : 'locked';
				const value = operation.do === 'name' ? operation.name.trim() : operation.locked;
				changes.push({ id, trait, before: node[trait], after: value || undefined });
				now = withTrait(now, id, trait, value || undefined);
				return;
			}
			case 'bind': {
				const { prop, source, value } = operation;
				const { props = {}, bind = {} } = node;
				if (!own(components, node.component)?.fields.some(({ handle }) => handle === prop)) {
					throw new Refusal(`${label(node)} no longer has this property`);
				}
				const isValue = value !== undefined;
				changes.push({
					id,
					prop,
					before: {
						source: own(bind, prop),
						...(isValue && { value: own(props, prop) ?? null }),
					},
					after: { source, ...(isValue && { value }) },
				});
				now = withSupply(now, id, prop, { source, value });
				return;
			}
			case 'style': {
				const { part, breakpoint, state, values } = operation;
				if (!own(own(components, node.component)?.styles ?? {}, part)) {
					throw new Refusal(`${label(node)} no longer has this part`);
				}
				const names = Object.keys(values);
				if (names.some((name) => !propertyNames.has(name))) {
					throw new Refusal('This property cannot be styled here');
				}
				const style = { part, breakpoint, state };
				const before = valuesAt(node, style, names);
				if (names.every((name) => sameJson(before[name], values[name]))) return;
				changes.push({ id, style, before, after: { ...values } });
				now = withStyle(now, id, style, values);
				return;
			}
			case 'classes': {
				const { part, classes } = operation;
				if (!own(own(components, node.component)?.styles ?? {}, part)) {
					throw new Refusal(`${label(node)} no longer has this part`);
				}
				const before = own(classesOf(node.classes), part) ?? [];
				if (sameJson(before, classes)) return;
				changes.push({ id, part, before, after: classes });
				now = withClasses(now, id, part, classes);
				return;
			}
			case 'remap': {
				const { component, props } = operation;
				const { parents } = find(id);
				if (component !== node.component) {
					requireOpen([...parents, node]);
					if (!own(components, component)) unregistered.add(id);
				}
				const isFilled = (prop: string) =>
					!isEmpty(own(node.props ?? {}, prop)) || own(node.bind ?? {}, prop) !== undefined;
				const moved = Object.entries(props).filter(([from]) => isFilled(from));
				const targets = moved.map(([, to]) => to);
				if (new Set(targets).size < targets.length) {
					throw new Refusal('Two properties cannot go to the same one');
				}
				if (targets.some(isFilled)) throw new Refusal(`${label(node)} has a value there already`);
				if (moved.length === 0 && component === node.component) return;
				const change = { id, props: Object.fromEntries(moved), from: node.component, component };
				changes.push(change);
				now = remapped(now, change);
			}
		}
	};

	try {
		for (const operation of operations) run(operation);
	} catch (error) {
		if (error instanceof Refusal) return { refused: error.message };
		throw error;
	}
	const page = pageBodyIn(now);
	if (page && !page.styles && !page.classes) now = now.filter((node) => node !== page);
	const problem = compositionProblem(now);
	if (problem) return { refused: `The page ${problem}` };
	// Values are checked when the draft is saved. Here it is about places.
	const errorsOf = (list: Nodes) => compositionErrors(components, list, 'draft', () => []);
	const [error] = newErrors(errorsOf(nodes), errorsOf(now)).filter(
		({ handle }) => !unregistered.has(handle),
	);
	if (error) return { refused: error.message };
	const [twice] = newErrors(bodyErrors(nodes, 'draft'), bodyErrors(now, 'draft'));
	if (twice) return { refused: twice.message };
	return { nodes: [...now], changes };
}

/** The record without the empty value, and nothing instead of an empty record. */
function put(record: Record<string, unknown> | undefined, name: string, value: unknown) {
	const { [name]: _, ...others } = record ?? {};
	const next = isEmpty(value) ? others : { ...others, [name]: value };
	return Object.keys(next).length > 0 ? next : undefined;
}
const mapNode = (
	nodes: Nodes,
	id: string,
	change: (node: CompositionNode) => CompositionNode,
): CompositionNode[] =>
	nodes.map((node) => {
		if (node.id === id) return change(node);
		if (!node.slots) return node;
		const slots = Object.entries(node.slots).map(([slot, inside]) => [
			slot,
			mapNode(inside, id, change),
		]);
		return { ...node, slots: Object.fromEntries(slots) };
	});
const withSupply = (nodes: Nodes, id: string, prop: string, { source, value }: Supply) =>
	mapNode(nodes, id, (node) => {
		const { bind, props, ...rest } = node;
		const nextBind = put(bind, prop, source) as CompositionNode['bind'];
		const nextProps = value === undefined ? props : put(props, prop, value);
		return {
			...rest,
			...(nextProps && { props: nextProps }),
			...(nextBind && { bind: nextBind }),
		};
	});

const isAt = (entry: StyleEntry, { part, breakpoint, state }: StylePlace) =>
	entry.part === part && entry.breakpoint === breakpoint && entry.state === state;
/** What the element has in one place, with `null` for nothing. */
const valuesAt = (node: CompositionNode, place: StylePlace, names: readonly string[]) => {
	const found = new Map(
		entriesOf(node.styles)
			.filter((entry) => isAt(entry, place))
			.map(({ property, value }) => [property, value]),
	);
	return Object.fromEntries(names.map((name) => [name, found.get(name) ?? null]));
};
const withStyle = (
	nodes: Nodes,
	id: string,
	{ part, breakpoint, state }: StylePlace,
	values: Record<StyleProperty, StyleValue | null>,
) =>
	mapNode(nodes, id, (node) => {
		const { styles: now, ...rest } = node;
		const styles = withValues(now, [part, breakpoint, state], values);
		return { ...rest, ...(styles && { styles }) };
	});
const withClasses = (nodes: Nodes, id: string, part: string, classes: string[]) =>
	mapNode(nodes, id, ({ classes: now, ...rest }) => {
		const next = put(now, part, classes);
		return { ...rest, ...(next && { classes: next }) };
	});

/** The names of the record as `props` gives them. */
const renamed = <T>(record: Record<string, T> | undefined, props: Record<string, string>) =>
	record &&
	Object.fromEntries(
		Object.entries(record).map(([name, value]) => [own(props, name) ?? name, value]),
	);
const remapped = (
	nodes: Nodes,
	{ id, component, props }: { id: string; component: string; props: Record<string, string> },
) =>
	mapNode(nodes, id, (node) => {
		const next = { ...node, component };
		// An empty value in the way is nothing to keep.
		const targets = new Set(Object.values(props));
		const rest = Object.entries(node.props ?? {}).filter(([name]) => !targets.has(name));
		if (node.props) next.props = renamed(Object.fromEntries(rest), props)!;
		if (node.bind) next.bind = renamed(node.bind, props)!;
		return next;
	});

function withTrait(
	nodes: Nodes,
	id: string,
	trait: 'name' | 'locked',
	value: unknown,
): CompositionNode[] {
	return mapNode(nodes, id, (node) => {
		const { [trait]: _, ...others } = node;
		return value === undefined ? others : { ...others, [trait]: value };
	});
}

/** One value that cannot go back, because someone has changed it since. */
interface Clash {
	id: string;
	/** A property of the element, or of its style. */
	name: string;
	isStyle: boolean;
	before: unknown;
	mine: unknown;
	current: unknown;
	/** What would put it back all the same. */
	restore: Operation;
}
/** Undefined: the change is not about values, or they are still as this person has left them. */
export function clashIn(nodes: Nodes, change: Change): Clash | undefined {
	const { id } = change;
	const node = nodeAt(id === PAGE_BODY_ID ? withPageBody(nodes) : nodes, id);
	if (!node) return undefined;
	if ('style' in change) {
		const { style, before, after } = change;
		const now = valuesAt(node, style, Object.keys(after));
		const others = Object.keys(after).filter((one) => !sameJson(now[one], after[one]));
		const [name] = others;
		if (name === undefined) return undefined;
		// The other values of the same change go back with it, unless someone has changed them too.
		const mine = Object.entries(before).filter(([one]) => one === name || !others.includes(one));
		return {
			id,
			name,
			isStyle: true,
			before: before[name],
			mine: after[name],
			current: now[name],
			restore: { do: 'style', id, ...style, values: Object.fromEntries(mine) },
		};
	}
	if (!('prop' in change)) return undefined;
	const { prop, before, after } = change;
	// With a source on one of the sides there are no three values to compare.
	if (after.source || before.source || own(node.bind ?? {}, prop)) return undefined;
	const current = own(node.props ?? {}, prop) ?? null;
	if (after.value === undefined || sameJson(current, after.value)) return undefined;
	return {
		id,
		name: prop,
		isStyle: false,
		before: before.value,
		mine: after.value,
		current,
		restore: { do: 'bind', id, prop, ...before },
	};
}

/**
 * The operations that take the changes back. Undefined when someone has changed the same since: their
 * work is not for this person to undo.
 */
export function wayBack(
	components: Components,
	nodes: Nodes,
	changes: readonly Change[],
): Operation[] | undefined {
	const operations: Operation[] = [];
	let now: Nodes = nodes;
	const hasPage = own(components, PAGE_BODY) !== undefined;
	for (const change of changes.toReversed()) {
		const { id } = change;
		// Without styles it is not in the list.
		const node = nodeAt(hasPage ? withPageBody(now) : now, id);
		let operation: Operation;
		if ('trait' in change) {
			const { trait, before, after } = change;
			if (!node || node[trait] !== after) return undefined;
			operation =
				trait === 'name'
					? { do: 'name', id, name: String(before ?? '') }
					: { do: 'lock', id, locked: before === true };
		} else if ('style' in change) {
			const { style, before, after } = change;
			if (!node || !sameJson(valuesAt(node, style, Object.keys(after)), after)) return undefined;
			operation = { do: 'style', id, ...style, values: before };
		} else if ('props' in change) {
			const { props, from, component } = change;
			const has = (prop: string) =>
				own(node?.props ?? {}, prop) !== undefined || own(node?.bind ?? {}, prop) !== undefined;
			if (node?.component !== component || !Object.values(props).every(has)) return undefined;
			const back = Object.entries(props).map(([before, after]) => [after, before]);
			operation = { do: 'remap', id, component: from, props: Object.fromEntries(back) };
		} else if ('part' in change) {
			const { part, before, after } = change;
			if (!node || !sameJson(own(classesOf(node.classes), part) ?? [], after)) return undefined;
			operation = { do: 'classes', id, part, classes: before };
		} else if ('prop' in change) {
			const { prop, before, after } = change;
			if (!node || !sameJson(own(node.bind ?? {}, prop), after.source)) return undefined;
			if (after.value !== undefined) {
				const value = own(node.props ?? {}, prop) ?? null;
				if (!sameJson(value, after.value)) return undefined;
			}
			operation = { do: 'bind', id, prop, ...before };
		} else {
			const { before, after } = change;
			if (after ? !node || !isStill(spotOf(now, id), after.spot) : node) return undefined;
			const to = before && placeOf(now, before.spot);
			if (before && !to) return undefined;
			if (!before) {
				if (!sameNode(node!, after!.node)) return undefined;
				operation = { do: 'remove', id };
			} else if (after) operation = { do: 'move', id, to: to! };
			else operation = { do: 'insert', node: before.node, to: to! };
		}
		operations.push(operation);
		const next = arrange(components, now, [operation]);
		// The whole can be right where a part of it is not.
		if (next.refused === undefined) now = next.nodes;
	}
	return operations;
}

const newId = () => Math.random().toString(36).slice(2, 12).padEnd(10, '0');

/** Independent of the original, with everything inside it. */
export function copyNode(node: NewElement): CompositionNode {
	const { slots, ...rest } = node;
	return {
		...structuredClone(rest),
		id: newId(),
		...(slots && {
			slots: Object.fromEntries(
				Object.entries(slots).map(([slot, inside]) => [slot, inside.map(copyNode)]),
			),
		}),
	};
}
const startOf = (fields: readonly Field[]): Record<string, unknown> =>
	Object.fromEntries(
		fields.flatMap((field) => {
			const value = field.type === 'group' ? startOf(field.fields) : structuredClone(field.default);
			const isNothing =
				value === undefined ||
				(field.type === 'group' && Object.keys(value as object).length === 0);
			return isNothing ? [] : [[field.handle, value]];
		}),
	);
/** A new element, with what the developer has put in it. */
export function newNode(components: Components, component: string): CompositionNode {
	const { fields = [], slots = {} } = own(components, component) ?? {};
	const inside = Object.entries(slots)
		.filter(([, { defaults }]) => defaults.length > 0)
		.map(([slot, { defaults }]) => [
			slot,
			defaults.map((node) => {
				const { props, slots } = newNode(components, node.component);
				return copyNode({
					...node,
					props: { ...props, ...node.props },
					...((slots ?? node.slots) && { slots: { ...slots, ...node.slots } }),
				});
			}),
		]);
	return {
		id: newId(),
		component,
		props: { ...startOf(fields), ...samplesOf(component) },
		...(inside.length > 0 && { slots: Object.fromEntries(inside) }),
	};
}

/** Components that can stand around an element, where it is now. */
export function wrappers(components: Components, nodes: Nodes, id: string): string[] {
	const [node, spot] = [nodeAt(nodes, id), spotOf(nodes, id)];
	if (!node || !spot) return [];
	const around = spot.parent === undefined ? undefined : nodeAt(nodes, spot.parent)?.component;
	return Object.keys(components).filter(
		(name) =>
			own(components[name]!.slots, CHILDREN) &&
			fits(components, node.component, name, CHILDREN) &&
			(around === undefined
				? !components[name]!.parents
				: fits(components, name, around, spot.slot)),
	);
}

/** Puts a new element around another one. */
export function wrapping(nodes: Nodes, id: string, wrapper: CompositionNode): Operation[] {
	const { parent, slot } = spotOf(nodes, id)!;
	return [
		{ do: 'insert', node: wrapper, to: { parent, slot, before: id } },
		{ do: 'move', id, to: { parent: wrapper.id, slot: CHILDREN } },
	];
}
/** Takes an element away and leaves what it has inside in its place. */
export function unwrapping(nodes: Nodes, id: string): Operation[] {
	const { parent, slot } = spotOf(nodes, id)!;
	const inside = Object.values(nodeAt(nodes, id)!.slots ?? {}).flat();
	return [
		...inside.map((node): Operation => ({
			do: 'move',
			id: node.id,
			to: { parent, slot, before: id },
		})),
		{ do: 'remove', id },
	];
}

export type Side = 'before' | 'after' | 'inside';
/** Where something dropped on an element goes. `part`: from 0 at its start to 1 at its end. */
export function placeOn(
	components: Components,
	nodes: Nodes,
	id: string,
	part: number,
): { place: Place; side: Side } | undefined {
	const spot = spotOf(nodes, id);
	if (!spot) return undefined;
	const info = own(components, nodeAt(nodes, id)!.component);
	const edge = info && own(info.slots, CHILDREN) ? 0.25 : 0.5;
	const { parent, slot, below } = spot;
	if (part < edge) return { place: { parent, slot, before: id }, side: 'before' };
	if (part >= 1 - edge) return { place: { parent, slot, before: below[0] }, side: 'after' };
	return { place: { parent: id, slot: CHILDREN }, side: 'inside' };
}
/** For a thing without a place of its own: in the chosen element, after it, or further out. */
export function placesNear(nodes: Nodes, id: string | undefined): Place[] {
	// What is added to the page itself goes to its end.
	const found =
		id === PAGE_BODY_ID ? undefined : elementsIn(nodes).find(({ node }) => node.id === id);
	const last = { slot: CHILDREN };
	if (!found) return [last];
	const around = [...found.parents, found.node].reverse().map(({ id }) => {
		const { parent, slot, below } = spotOf(nodes, id)!;
		return { parent, slot, before: below[0] };
	});
	return [{ parent: id, slot: CHILDREN }, ...around];
}
