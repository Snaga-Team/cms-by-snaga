/** Values that a component is tried with in the section Components. They are never saved. */
import { copyNode, newNode } from './arrangement.ts';
import {
	CHILDREN,
	compositionErrors,
	fits,
	isComposition,
	own,
	type ComponentInfo,
	type Components,
	type CompositionNode,
	type Example,
	type NewElement,
} from './composition.ts';
import { isEmpty } from './is-empty.ts';
import type { Field } from './server/blueprints/blueprint-schema.ts';
import { isValues, valuesInside } from './structure.ts';

type Values = Record<string, unknown>;

export interface Demo {
	props: Values;
	/** Slots without elements are not here. */
	slots: Record<string, CompositionNode[]>;
}
/** The element that is tried. The same all the time, so what it has opened stays open. */
export const DEMO_ROOT = 'demo';

const SENTENCE = 'A short text shows how this part looks with ordinary content.';
const LONG =
	'An unusually long text that nobody has planned for shows whether the lines break well, whether anything is cut off and whether the parts around it keep their places';
/** One that cannot be broken between words. */
const LONG_WORD = 'Donaudampfschifffahrtsgesellschaftskapitän';

const richText = (...paragraphs: string[]) => ({
	type: 'doc',
	content: paragraphs.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }] })),
});
const cut = (text: string, { max_length = Infinity }: { max_length?: number | undefined }) =>
	text.slice(0, max_length).trimEnd();

/** Something that fits the field. Undefined for what only the site has, such as a picture. */
function sampleOf(field: Field): unknown {
	const { label } = field;
	if (!isEmpty(field.default)) return structuredClone(field.default);
	switch (field.type) {
		case 'text':
			// The rules of such a text are not known here.
			return field.format || field.pattern ? undefined : cut(label, field);
		case 'textarea':
			return cut(SENTENCE, field);
		case 'rich_text':
			return richText(cut(SENTENCE, field));
		case 'number':
			return field.min ?? Math.min(1, field.max ?? 1);
		case 'select':
			return field.multiple ? [field.options[0]!.value] : field.options[0]!.value;
		case 'radio':
			return field.options[0]!.value;
		case 'checkboxes':
			return [field.options[0]!.value];
		case 'group':
			return samplesIn(field.fields, () => true);
		case 'repeater': {
			const amount = Math.min(Math.max(field.min ?? 0, 2), field.max ?? Infinity);
			return Array.from({ length: amount }, () => samplesIn(field.fields, () => true));
		}
		default:
			return undefined;
	}
}
const samplesIn = (fields: readonly Field[], isWanted: (field: Field) => boolean): Values =>
	Object.fromEntries(
		fields.flatMap((field) => {
			const value = isWanted(field) ? sampleOf(field) : undefined;
			return value === undefined ? [] : [[field.handle, value]];
		}),
	);

function longIn(fields: readonly Field[], values: Values): Values {
	const read = (field: Field): unknown => {
		const value = own(values, field.handle);
		switch (field.type) {
			case 'text':
				if (field.format || field.pattern) return value;
				return cut(`${LONG_WORD}. ${LONG}`, field);
			case 'textarea':
				return cut(Array(3).fill(`${LONG}. ${LONG_WORD}.`).join('\n'), field);
			case 'rich_text':
				return field.max_length === undefined
					? richText(...Array<string>(3).fill(`${LONG}. ${LONG_WORD}.`))
					: richText(cut(`${LONG_WORD}. ${LONG}`, field));
			case 'group':
				return longIn(field.fields, isValues(value) ? value : {});
			case 'repeater': {
				const rows = valuesInside('repeater', value);
				const amount = Math.min(Math.max(rows.length, 6), field.max ?? Infinity);
				return Array.from({ length: amount }, (_, index) =>
					longIn(field.fields, rows[index] ?? samplesIn(field.fields, () => true)),
				);
			}
			default:
				return value;
		}
	};
	const found = fields.map((field) => [field.handle, read(field)] as const);
	return { ...values, ...Object.fromEntries(found.filter(([, value]) => value !== undefined)) };
}

const infoOf = (components: Components, component: string): ComponentInfo =>
	own(components, component)!;
const withoutEmpty = (slots: Record<string, CompositionNode[]>) =>
	Object.fromEntries(Object.entries(slots).filter(([, inside]) => inside.length > 0));

/** An element with content: with nothing in it there would be nothing to look at. */
function filledNode(components: Components, component: string): CompositionNode {
	const node = newNode(components, component);
	const { fields } = infoOf(components, component);
	const samples = samplesIn(fields, ({ required }) => required);
	return { ...node, props: { ...samples, ...node.props } };
}

/** Elements for a slot: those of the developer, or the first ones that fit. */
export function fillSlot(
	components: Components,
	component: string,
	slot: string,
): CompositionNode[] {
	const info = infoOf(components, component);
	const { defaults, accepts, min = 1 } = info.slots[slot]!;
	if (defaults.length > 0) return newNode(components, component).slots![slot]!;
	const usual = ['paragraph', 'text', 'heading', 'image'];
	const known = accepts ?? Object.keys(components);
	const candidates = [
		...usual.filter((one) => known.includes(one)),
		...known.filter((one) => !usual.includes(one)),
	];
	for (const one of candidates) {
		if (!own(components, one) || !fits(components, one, component, slot)) continue;
		const nodes = Array.from({ length: min }, () => filledNode(components, one));
		const root = { id: DEMO_ROOT, component, slots: { [slot]: nodes } };
		const alone = { ...components, [component]: { ...info, parents: undefined } };
		if (compositionErrors(alone, [root], 'draft', () => []).length === 0) return nodes;
	}
	return [];
}

/** A new component, with something in the fields that it cannot do without. */
export function startDemo(components: Components, component: string): Demo {
	const { props = {}, slots = {} } = filledNode(components, component);
	const hasPlace = own(infoOf(components, component).slots, CHILDREN) !== undefined;
	const children = slots[CHILDREN] ?? (hasPlace ? fillSlot(components, component, CHILDREN) : []);
	return { props, slots: withoutEmpty({ ...slots, [CHILDREN]: children }) };
}
/** The rest stays as it is now. */
export const emptyDemo = (now: Demo): Demo => ({ ...now, props: {} });
/** The same. */
export const longDemo = ({ fields }: Pick<ComponentInfo, 'fields'>, now: Demo): Demo => ({
	...now,
	props: longIn(fields, now.props),
});
export function exampleDemo(
	components: Components,
	component: string,
	{ props, slots }: Pick<Example, 'props' | 'slots'>,
): Demo {
	const start = startDemo(components, component);
	const given = Object.entries(slots).map(([slot, nodes]) => [slot, nodes.map(copyNode)]);
	return {
		props: { ...start.props, ...structuredClone(props) },
		slots: withoutEmpty({ ...start.slots, ...Object.fromEntries(given) }),
	};
}

/** The element with its values, inside those that it cannot be without. */
export function placeDemo(
	components: Components,
	component: string,
	{ props, slots }: Demo,
): CompositionNode {
	let node: CompositionNode = { id: DEMO_ROOT, component, props, slots };
	const seen = new Set([component]);
	for (let level = 1; ; level++) {
		const { component: inside } = node;
		const around = own(components, inside)?.parents?.find((one) => !seen.has(one));
		if (around === undefined) return node;
		seen.add(around);
		const places = Object.keys(own(components, around)?.slots ?? {});
		const slot = places.find((one) => fits(components, inside, around, one));
		if (slot === undefined) return node;
		node = {
			...filledNode(components, around),
			id: `${DEMO_ROOT}-${level}`,
			slots: { [slot]: [node] },
		};
	}
}

/** Without ids: they are given again where the link is opened. */
const plain = ({ id: _, slots, ...node }: CompositionNode): NewElement => ({
	...node,
	...(slots && {
		slots: Object.fromEntries(
			Object.entries(slots).map(([slot, inside]) => [slot, inside.map(plain)]),
		),
	}),
});
/** Values for an address. Letters that need no escaping there: a sign-in on the way adds more. */
export function packDemo({ props, slots }: Demo): string {
	const text = JSON.stringify([
		props,
		Object.fromEntries(Object.entries(slots).map(([slot, inside]) => [slot, inside.map(plain)])),
	]);
	const bytes = Array.from(new TextEncoder().encode(text), (byte) => String.fromCharCode(byte));
	return btoa(bytes.join('')).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}
/** Undefined for an address that someone has changed or cut. The server checks what is inside. */
export function unpackDemo(text: string): Demo | undefined {
	try {
		const bytes = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
		const packed: unknown = JSON.parse(
			new TextDecoder().decode(Uint8Array.from(bytes, (byte) => byte.charCodeAt(0))),
		);
		if (!Array.isArray(packed) || !isValues(packed[0]) || !isValues(packed[1])) return undefined;
		const slots = Object.fromEntries(
			Object.entries(packed[1]).map(([slot, inside]) => [
				slot,
				(inside as NewElement[]).map(copyNode),
			]),
		);
		if (!Object.values(slots).every((inside) => inside.length === 0 || isComposition(inside))) {
			return undefined;
		}
		return { props: packed[0], slots };
	} catch {
		return undefined;
	}
}
