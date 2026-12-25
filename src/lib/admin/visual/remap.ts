import type { Operation } from '../../arrangement.ts';
import { mayBind } from '../../bindings.ts';
import {
	elementsIn,
	labelOfComponent,
	leftoversOf,
	own,
	type CompositionNode,
	type Components,
} from '../../composition.ts';
import { isRichText } from '../../rich-text.ts';
import { isValues } from '../../structure.ts';
import type { Field } from '../../server/blueprints/blueprint-schema.ts';

const holds = (value: unknown, key: string) =>
	Array.isArray(value) && value.length > 0 && value.every((one) => isValues(one) && key in one);
const matches = (value: unknown, pattern: RegExp) =>
	typeof value === 'string' && pattern.test(value);

/** The type of a property that is gone is not known, so its value says where it can go. */
function takes(field: Field, value: unknown): boolean {
	switch (field.type) {
		case 'text':
		case 'textarea':
			return typeof value === 'string';
		case 'select':
		case 'radio':
			return field.options.some((option) => option.value === value);
		case 'number':
			return typeof value === 'number';
		case 'toggle':
			return typeof value === 'boolean';
		case 'color':
			return matches(value, /^#[0-9a-f]{6}$/i);
		case 'date':
			return matches(value, /^\d{4}-\d\d-\d\d$/);
		case 'rich_text':
			return isRichText(value);
		case 'assets':
			return holds(value, 'asset');
		case 'entries':
			return holds(value, 'entry');
		case 'taxonomy':
			return holds(value, 'term');
		case 'users':
			return holds(value, 'user');
		case 'forms':
			return holds(value, 'form');
		case 'link':
			return ['url', 'entry', 'term', 'asset'].some((key) => holds(value, key));
		default:
			return false;
	}
}

interface LostProp {
	prop: string;
	/** Of the first element that has it. */
	value: unknown;
	isBound: boolean;
	/** Properties of the component that can take it. */
	targets: Field[];
}

/** Elements of the page that have something the component does not show, or are of a gone one. */
export function affectedBy(
	components: Components,
	nodes: readonly CompositionNode[],
	component: string,
): CompositionNode[] {
	const info = own(components, component);
	return elementsIn(nodes)
		.map(({ node }) => node)
		.filter(
			(node) =>
				node.component === component &&
				(!info || Object.keys(leftoversOf(info, node).props).length > 0),
		);
}

/** What `target` has no property for, in all of the elements. */
export function lostIn(
	components: Components,
	affected: readonly CompositionNode[],
	target: string,
): LostProp[] {
	const info = own(components, target);
	if (!info) return [];
	const lost = new Map<string, LostProp>();
	for (const node of affected) {
		for (const [prop, value] of Object.entries(leftoversOf(info, node).props)) {
			if (lost.has(prop)) continue;
			const isBound = own(node.bind ?? {}, prop) !== undefined;
			const targets = info.fields.filter((field) =>
				isBound ? mayBind(field) : takes(field, value),
			);
			lost.set(prop, { prop, value, isBound, targets });
		}
	}
	return [...lost.values()];
}

/** The only place that a value can go to is proposed. The person decides. */
export function proposed(lost: readonly LostProp[]): Record<string, string> {
	const taken = lost.flatMap(({ targets }) => (targets.length === 1 ? [targets[0]!.handle] : []));
	return Object.fromEntries(
		lost.flatMap(({ prop, targets }) => {
			const [only] = targets;
			const isClear =
				targets.length === 1 && taken.filter((handle) => handle === only!.handle).length === 1;
			return isClear ? [[prop, only!.handle]] : [];
		}),
	);
}

export const remapAll = (
	affected: readonly CompositionNode[],
	component: string,
	props: Readonly<Record<string, string>>,
): Operation[] =>
	affected.map(({ id }) => ({
		do: 'remap',
		id,
		component,
		props: Object.fromEntries(Object.entries(props).filter(([, to]) => to !== '')),
	}));

/** What a gone component can become. Body and shared sections are not a replacement for it. */
export const replacements = (components: Components, besides: readonly string[]) =>
	Object.keys(components)
		.filter((handle) => !besides.includes(handle))
		.map((value) => ({ value, label: labelOfComponent(components, value) }));
