import type { StyleProperty } from './style-properties.ts';

/** Kinds of variables. A policy is for a whole group. The editor lists them in this order. */
export const variableGroups = [
	{ handle: 'colors', label: 'Colors', noun: 'color' },
	{ handle: 'typography', label: 'Typography', noun: 'typography' },
	{ handle: 'spacing', label: 'Spacing', noun: 'spacing' },
	{ handle: 'radius', label: 'Radius', noun: 'radius' },
	{ handle: 'shadows', label: 'Shadows', noun: 'shadow' },
] as const;
export type VariableGroup = (typeof variableGroups)[number]['handle'];

/** What people may write in a property of the group. */
export const policies = [
	{ handle: 'strict', label: 'Strict', hint: 'Tokens only' },
	{ handle: 'preferred', label: 'Preferred', hint: 'Tokens first' },
	{ handle: 'free', label: 'Free', hint: 'Custom values' },
] as const;
type Policy = (typeof policies)[number]['handle'];
export type Policies = Record<VariableGroup, Policy>;

/** Names of variables, classes and the like. They become names of files and parts of CSS. */
export const isStyleHandle = (name: string) => /^[a-z][a-z0-9_]{0,59}$/.test(name);
export interface Variable {
	title: string;
	group: VariableGroup;
	value: string;
	dark?: string | undefined;
}

const groupPatterns: [RegExp, VariableGroup][] = [
	[/^(color|.+-color)$/, 'colors'],
	[/^(font-(family|weight|size)|line-height|letter-spacing)$/, 'typography'],
	[/^(padding-.+|margin-.+|(row|column)-gap)$/, 'spacing'],
	[/^border-.+-radius$/, 'radius'],
	[/^(box|text)-shadow$/, 'shadows'],
];
/** Undefined: no variables are for this property, so nothing limits it. */
export const groupOf = (property: StyleProperty): VariableGroup | undefined =>
	groupPatterns.find(([pattern]) => pattern.test(property))?.[1];

/** What a value of the group is tried on. One that fits is enough. */
export const samplesOf: Record<VariableGroup, readonly StyleProperty[]> = {
	colors: ['color'],
	typography: ['font-size', 'font-family', 'font-weight', 'line-height', 'letter-spacing'],
	spacing: ['padding-top', 'margin-top'],
	radius: ['border-top-left-radius'],
	shadows: ['box-shadow', 'text-shadow'],
};

/** In the CSS of the site too: the developer can write `var(--snaga-ink)`. */
export const nameOfVariable = (handle: string) => `--snaga-${handle}`;
export const useOfVariable = (handle: string) => `var(${nameOfVariable(handle)})`;
/** Handle of the variable that is the whole value. A variable cannot be a part of a value. */
export const variableIn = (value: unknown): string | undefined =>
	typeof value === 'string'
		? /^var\(--snaga-([a-z][a-z0-9_]{0,59})\)$/.exec(value)?.[1]
		: undefined;
