import { CONTENT, type Section, type Tab } from './field-types.ts';

/** Every Group, Repeater and linked fieldset is a level. */
export const MAX_DEPTH = 3;

type Values = Record<string, unknown>;

/**
 * Of objects and arrays inside one another. A block inside a block takes three, so pages are far
 * from it, and the reader of YAML overflows only at several times more.
 */
export const MAX_NESTING = 200;
export const NESTED_TOO_DEEPLY = `The values are nested more than ${MAX_NESTING} levels deep`;

/** Without recursion: the value can be deeper than the stack. */
export function isTooDeep(value: unknown): boolean {
	const waiting: [unknown, number][] = [[value, 1]];
	while (waiting.length > 0) {
		const [one, depth] = waiting.pop()!;
		if (typeof one !== 'object' || one === null) continue;
		if (depth > MAX_NESTING) return true;
		for (const inside of Object.values(one)) waiting.push([inside, depth + 1]);
	}
	return false;
}
export const isStructure = <T extends { type: string }>(
	field: T,
): field is Extract<T, { type: 'group' | 'repeater' }> =>
	field.type === 'group' || field.type === 'repeater';

export const isValues = (value: unknown): value is Values =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

/** The object of a group, or the rows of a repeater. */
export const valuesInside = (type: 'group' | 'repeater', value: unknown): Values[] =>
	type === 'group'
		? [isValues(value) ? value : {}]
		: Array.isArray(value)
			? value.filter(isValues)
			: [];

/** Follows `billing.city` and `rows.0.image`. A plain handle is the shortest path. */
export function valueAt(data: unknown, path: string): unknown {
	let value = data;
	for (const part of path.split('.')) {
		if (typeof value !== 'object' || value === null || !Object.hasOwn(value, part))
			return undefined;
		value = (value as Values)[part];
	}
	return value;
}

/** The form of nested fields: sections as in a blueprint with one tab. */
export const formInside = <T>({
	fields,
	sections,
}: {
	fields: T[];
	sections: Section[];
}): { fields: T[]; tabs: Tab[] } => ({
	fields,
	tabs: [{ handle: CONTENT, label: 'Content', sections }],
});

interface Starting {
	handle: string;
	type: string;
	default?: unknown;
	default_from?: 'current_date' | 'current_user' | 'current_locale' | undefined;
}
interface Context {
	user: string | undefined;
	locale: string;
	now?: Date;
}
/** What the blueprint gives the field in a new entry or a new row. */
export function startValue(
	{ type, default: own, default_from: from }: Starting,
	{ user, locale, now = new Date() }: Context,
): unknown {
	const iso = now.toISOString();
	switch (from) {
		case 'current_date':
			return type === 'date'
				? iso.slice(0, 10)
				: type === 'time'
					? iso.slice(11, 16)
					: iso.slice(0, 16);
		case 'current_user':
			return user && [{ user }];
		case 'current_locale':
			return locale;
		default:
			return own;
	}
}
