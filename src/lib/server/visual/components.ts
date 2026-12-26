import { z } from 'zod';
import { labelFrom } from '../../blueprint-draft.ts';
import { coreComponents, type ComponentConfig } from '../../components.ts';
import {
	BODY,
	PAGE_BODY,
	SHARED,
	compositionErrors,
	compositionProblem,
	own,
	type ComponentInfo,
	type Components,
	type CompositionNode,
	type NewElement,
	type Slot,
} from '../../composition.ts';
import type { SnagaConfig } from '../../index.ts';
import { isStructure, isValues } from '../../structure.ts';
import { ROOT } from '../../styles.ts';
import { checkFields } from '../blueprints/field-checks.ts';
import { fieldSchema, reservedInside, type Field } from '../blueprints/blueprint-schema.ts';
import { styleErrors } from '../styles/styles.ts';

/** Names that the Svelte component gets besides its fields, see `Element.svelte`. */
const TAKEN = ['children', 'slot', 'slots', 'styles', 'editing'];

const handle = z.string().regex(/^[a-z][a-z0-9_]*$/, 'Use lowercase letters, digits and _');
const count = z.number().int().min(1).optional();
const slotSchema = z
	.strictObject({
		label: z.string().min(1).optional(),
		accepts: z.array(handle).min(1).optional(),
		min: count,
		max: count,
		required: z.boolean().default(false),
		reorder: z.boolean().default(true),
		remove: z.boolean().default(true),
		defaults: z.array(z.custom<NewElement>(isValues, 'Use an element')).default([]),
	})
	.transform(({ required, min, ...slot }) => ({
		...slot,
		min: min ?? (required ? 1 : undefined),
	}))
	.refine(({ min = 1, max = Infinity }) => min <= max, 'min is larger than max');
const exampleSchema = z.strictObject({
	label: z.string().min(1),
	props: z.record(z.string(), z.unknown()).default({}),
	slots: z.record(handle, z.array(z.custom<NewElement>(isValues, 'Use an element'))).default({}),
});
const componentSchema = z.strictObject({
	label: z.string().min(1).optional(),
	description: z.string().min(1).optional(),
	examples: z.array(exampleSchema).optional(),
	icon: z
		.string()
		.regex(/<svg[\s>]/, 'Use code of SVG')
		.optional(),
	parents: z.array(handle).min(1).optional(),
	fields: z.array(fieldSchema).default([]),
	slots: z.record(handle, slotSchema).default({}),
	styles: z.record(handle, z.string().min(1)).default({}),
});

function read(name: string, group: string, config: ComponentConfig): ComponentInfo {
	const fail = (message: string): never => {
		throw new Error(`Component “${name}”: ${message}`);
	};
	const result = componentSchema.safeParse(config);
	if (!result.success) return fail(z.prettifyError(result.error));
	const { label, description, examples, icon, parents, fields, slots, styles } = result.data;
	const check = (fields: Field[], at = '') => {
		const names = new Set<string>();
		for (const field of fields) {
			const path = at + field.handle;
			if (names.has(field.handle)) fail(`two fields have the handle “${path}”`);
			names.add(field.handle);
			if ((at ? reservedInside : TAKEN).includes(field.handle)) {
				fail(`the handle “${path}” is kept by the CMS`);
			}
			if (field.type === 'unsupported') {
				fail(`the field “${path}” has the unknown type “${field.originalType}”`);
			}
			if (field.type === 'visual_editor') {
				fail(`the field “${path}” cannot be a Visual Editor. Use a slot instead`);
			}
			if (field.type === 'text' && field.unique) {
				fail(`only a field of an entry can be “unique”, not “${path}”`);
			}
			if (at && !field.localizable) {
				fail(`only a whole property can be “localizable: false”, not “${path}”`);
			}
			if (!isStructure(field)) continue;
			if (field.fieldset !== undefined) {
				fail(`the field “${path}” cannot take a fieldset. Write its fields here`);
			}
			check(field.fields, `${path}.`);
		}
	};
	check(fields);
	return {
		label: label ?? labelFrom(name),
		group,
		...(icon !== undefined && { icon }),
		...(description !== undefined && { description }),
		...(examples && { examples }),
		...(parents && { parents }),
		fields,
		slots: Object.fromEntries(
			Object.entries(slots).map(([handle, slot]) => [
				handle,
				{ ...slot, label: slot.label ?? labelFrom(handle) } as Slot,
			]),
		),
		styles,
	};
}

/** Gives each default element an id, only to check it. */
function planted(list: readonly NewElement[], at: string): CompositionNode[] {
	return list.map((node, index) => ({
		...node,
		id: `${at}_${index}`,
		slots: Object.fromEntries(
			Object.entries(node.slots ?? {}).map(([name, inside]) => [
				name,
				Array.isArray(inside) ? planted(inside, `${at}_${index}`) : inside,
			]),
		),
	}));
}
const namesIn = (nodes: readonly CompositionNode[]): string[] =>
	nodes.flatMap(({ component, slots = {} }) => [
		component,
		...namesIn(Object.values(slots).flat()),
	]);

/** What only all descriptions together can tell. */
function checkTogether(components: Components): void {
	const startsWith = new Map<string, Set<string>>();
	for (const [name, info] of Object.entries(components)) {
		const { slots, fields, parents = [] } = info;
		for (const parent of parents) {
			const takes = Object.values(own(components, parent)?.slots ?? {});
			if (!takes.some(({ accepts }) => accepts?.includes(name) ?? true)) {
				throw new Error(`Component “${name}”: “${parent}” in its parents has no slot for it`);
			}
		}
		const inside = new Set<string>();
		startsWith.set(name, inside);
		for (const [handle, { accepts = [], defaults }] of Object.entries(slots)) {
			const fail = (message: string): never => {
				throw new Error(`Component “${name}”, slot “${handle}”: ${message}`);
			};
			const unknown = accepts.find((one) => !own(components, one));
			if (unknown) fail(`there is no component “${unknown}”`);
			const nodes = planted(defaults, 'd');
			const problem = compositionProblem(nodes);
			if (problem) fail(`defaults ${problem}`);
			// The slot is checked as a whole, with the component around it, which stands alone here.
			const root = { id: 'root', component: name, slots: { [handle]: nodes } };
			const [error] = compositionErrors(
				{ ...components, [name]: { ...info, parents: undefined } },
				[root],
				'draft',
				(own, props) => (own === fields ? [] : checkFields({ fields: own }, props, 'draft')),
				styleErrors,
			);
			if (error) fail(error.message);
			for (const one of namesIn(nodes)) inside.add(one);
		}
	}
	for (const [name, info] of Object.entries(components)) {
		const labels = new Set<string>();
		for (const { label, props, slots } of info.examples ?? []) {
			const fail = (message: string): never => {
				throw new Error(`Component “${name}”, example “${label}”: ${message}`);
			};
			if (labels.has(label)) fail('there is another one with this label');
			labels.add(label);
			const unknown = Object.keys(props).find(
				(prop) => !info.fields.some(({ handle }) => handle === prop),
			);
			if (unknown) fail(`there is no field “${unknown}”`);
			const inside = Object.fromEntries(
				Object.entries(slots).map(([handle, nodes]) => [handle, planted(nodes, handle)]),
			);
			const problem = compositionProblem(Object.values(inside).flat());
			if (problem) fail(problem);
			const [error] = compositionErrors(
				{ ...components, [name]: { ...info, parents: undefined } },
				[{ id: 'root', component: name, props, slots: inside }],
				'draft',
				(fields, props) => checkFields({ fields }, props, 'draft'),
				styleErrors,
			);
			if (error) fail(error.message);
		}
	}
	/** A component whose defaults lead back to it would never end. */
	const visit = (name: string, trail: string[]) => {
		if (trail.includes(name)) {
			const names = [...trail.slice(trail.indexOf(name)), name].join(' → ');
			throw new Error(`The component contains itself: ${names}`);
		}
		for (const inside of startsWith.get(name) ?? []) visit(inside, [...trail, name]);
	};
	for (const name of startsWith.keys()) visit(name, []);
}

export function readComponents(configs: Record<string, ComponentConfig> = {}): Components {
	const components: Record<string, ComponentInfo> = {};
	for (const [group, elements] of Object.entries(coreComponents)) {
		for (const [name, config] of Object.entries(elements)) {
			// All of them have an outer part, and only some have others.
			components[name] = read(name, group, { styles: { [ROOT]: 'Root' }, ...config });
		}
	}
	for (const [name, config] of Object.entries(configs)) {
		if (!handle.safeParse(name).success) {
			throw new Error(`Component “${name}”: use lowercase letters, digits and _ in its handle`);
		}
		if (name === BODY || name === SHARED || name === PAGE_BODY) {
			throw new Error(`Component “${name}” is kept by the CMS`);
		}
		if (own(components, name)) {
			throw new Error(
				`Component “${name}” is built in. To change how it looks, give your own to <Composition>`,
			);
		}
		components[name] = read(name, 'Code components', config);
	}
	components[PAGE_BODY] = read(PAGE_BODY, 'Template', { styles: { [ROOT]: 'Root' } });
	components[SHARED] = read(SHARED, 'Shared sections', {
		label: 'Shared section',
		fields: [
			{ handle: 'section', type: 'text', required: true },
			{ handle: 'variant', type: 'text' },
		],
	});
	checkTogether(components);
	return components;
}

const registry = new Map<string, Components>();
let core: Components | undefined;

/** Stops a server whose components are described wrong. */
export function openComponents(root: string, { components }: Pick<SnagaConfig, 'components'>) {
	registry.set(root, readComponents(components));
}
/** All components of a site. Without `openComponents` only the built-in ones. */
export const componentsOf = (root: string): Components =>
	registry.get(root) ?? (core ??= readComponents());
