import { assetUses } from './asset-types.ts';
import { sectionOf, type Tab } from './field-types.ts';
import { entryIds, formIds, userIds } from './relations.ts';
import { isRichText, textOf } from './rich-text.ts';
import { isValues } from './structure.ts';
import { termIds } from './taxonomy.ts';

export const conditionActions = ['show', 'hide', 'require', 'lock'] as const;
export type ConditionAction = (typeof conditionActions)[number];

export const operators = [
	'equals',
	'differs',
	'contains',
	'not_contains',
	'empty',
	'not_empty',
	'greater',
	'less',
	'one_of',
	'none_of',
] as const;
export type Operator = (typeof operators)[number];

type Scalar = string | number | boolean;
export interface Rule {
	field: string;
	operator: Operator;
	/** A list for `one_of` and `none_of`, nothing for `empty` and `not_empty`. */
	value?: Scalar | Scalar[] | undefined;
}
export interface RuleGroup {
	match: 'all' | 'any';
	rules: (Rule | RuleGroup)[];
}
export interface Condition extends RuleGroup {
	action: ConditionAction;
}

export const isGroup = (rule: Rule | RuleGroup): rule is RuleGroup => 'rules' in rule;

/** What a rule compares: the texts and the ids in the value. */
function partsOf(value: unknown): Scalar[] {
	if (typeof value === 'string') return value.trim() === '' ? [] : [value];
	if (typeof value === 'number' || typeof value === 'boolean') return [value];
	if (isRichText(value)) return partsOf(textOf(value));
	if (isValues(value)) return Object.values(value).flatMap(partsOf);
	if (!Array.isArray(value)) return [];
	const ids = [
		...assetUses(value).map(({ asset }) => asset),
		...termIds(value),
		...entryIds(value),
		...userIds(value),
		...formIds(value),
	];
	if (ids.length > 0) return ids;
	return value.flatMap((item) =>
		typeof item === 'object' && item !== null
			? Object.values(item).filter((part) => typeof part === 'string')
			: partsOf(item),
	);
}

const same = (a: Scalar, b: Scalar) => String(a) === String(b);

function matchesRule({ field, operator, value }: Rule, values: Record<string, unknown>): boolean {
	const parts = partsOf(Object.hasOwn(values, field) ? values[field] : undefined);
	const wanted = (Array.isArray(value) ? value : [value]).filter((item) => item !== undefined);
	// A toggle that nobody touched is off.
	const has = (item: Scalar) =>
		parts.length === 0 ? item === false : parts.some((part) => same(part, item));
	switch (operator) {
		case 'empty':
		case 'not_empty': {
			// A row counts even when nothing is written in it.
			const own = Object.hasOwn(values, field) ? values[field] : undefined;
			const isNothing = Array.isArray(own) ? own.length === 0 : parts.length === 0;
			return isNothing === (operator === 'empty');
		}
		case 'equals':
			return wanted.length === 1 && parts.length <= 1 && has(wanted[0]!);
		case 'differs':
			return !(wanted.length === 1 && parts.length <= 1 && has(wanted[0]!));
		case 'one_of':
			return wanted.some(has);
		case 'none_of':
			return !wanted.some(has);
		case 'contains':
		case 'not_contains': {
			const text = String(wanted[0] ?? '').toLowerCase();
			const isIn = Array.isArray(values[field])
				? wanted.some(has)
				: parts.some((part) => String(part).toLowerCase().includes(text));
			return isIn === (operator === 'contains');
		}
		case 'greater':
		case 'less': {
			const [part] = parts;
			const [limit] = wanted;
			if (part === undefined || limit === undefined) return false;
			// Dates and times are texts that sort by themselves.
			const difference =
				typeof part === 'number'
					? part - Number(limit)
					: part > String(limit)
						? 1
						: part < String(limit)
							? -1
							: 0;
			return operator === 'greater' ? difference > 0 : difference < 0;
		}
	}
}

export function matches({ match, rules }: RuleGroup, values: Record<string, unknown>): boolean {
	const test = (rule: Rule | RuleGroup) =>
		isGroup(rule) ? matches(rule, values) : matchesRule(rule, values);
	return match === 'any' ? rules.some(test) : rules.every(test);
}

interface Conditional {
	conditions?: readonly Condition[] | undefined;
}
export interface ConditionalField extends Conditional {
	handle: string;
	required: boolean;
	system?: boolean | undefined;
	section?: string | undefined;
	visibility?: 'editable' | 'readonly' | 'hidden' | undefined;
}
interface ConditionalSection extends Conditional {
	handle: string;
}

export interface FieldState {
	/** Not in the form. The value stays, and nobody has to fill it in. */
	hidden: boolean;
	required: boolean;
	readonly: boolean;
}

/** Conditions of a field and of the section it stands in. */
const conditionsOf = (field: ConditionalField, sections: readonly ConditionalSection[]) => [
	...(field.conditions ?? []),
	...(sections.find(({ handle }) => handle === field.section)?.conditions ?? []),
];

/**
 * How a field looks for these values. The form and the server both ask here, so they never disagree.
 * For a translation `values` have to include what it takes from the origin. The title and the slug
 * are always there: nothing works without them.
 */
export function stateOf(
	field: ConditionalField,
	sections: readonly ConditionalSection[],
	values: Record<string, unknown>,
): FieldState {
	if (field.system) return { hidden: false, required: field.required, readonly: false };
	const state: FieldState = {
		hidden: field.visibility === 'hidden',
		required: field.required,
		readonly: field.visibility === 'readonly' || field.visibility === 'hidden',
	};
	for (const condition of conditionsOf(field, sections)) {
		const isMet = matches(condition, values);
		if (condition.action === 'show') state.hidden ||= !isMet;
		else if (condition.action === 'hide') state.hidden ||= isMet;
		else if (condition.action === 'require') state.required ||= isMet;
		else state.readonly ||= isMet;
	}
	if (state.hidden) state.required = false;
	return state;
}

/** What the form shows of each field for these values. */
export function statesOf(
	{ fields, tabs = [] }: { fields: readonly ConditionalField[]; tabs?: readonly Tab[] | undefined },
	values: Record<string, unknown>,
): Map<string, FieldState> {
	const sections = tabs.flatMap((tab) => tab.sections);
	return new Map(
		fields.map((field) => [
			field.handle,
			stateOf(
				tabs.length > 0 ? { ...field, section: sectionOf(tabs, field) } : field,
				sections,
				values,
			),
		]),
	);
}

export const sourcesOf = ({ rules }: RuleGroup): string[] =>
	rules.flatMap((rule) => (isGroup(rule) ? sourcesOf(rule) : [rule.field]));

/** Handles from a field back to itself, such as `[a, b, a]`. */
export function findLoop(
	fields: readonly ConditionalField[],
	sections: readonly ConditionalSection[],
): string[] | undefined {
	const sources = new Map(
		fields.map((field) => [field.handle, conditionsOf(field, sections).flatMap(sourcesOf)]),
	);
	const done = new Set<string>();
	const visit = (handle: string, path: string[]): string[] | undefined => {
		const start = path.indexOf(handle);
		if (start >= 0) return [...path.slice(start), handle];
		if (done.has(handle)) return undefined;
		for (const source of sources.get(handle) ?? []) {
			const loop = visit(source, [...path, handle]);
			if (loop) return loop;
		}
		done.add(handle);
		return undefined;
	};
	for (const { handle } of fields) {
		const loop = visit(handle, []);
		if (loop) return loop;
	}
	return undefined;
}
