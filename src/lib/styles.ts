import { propertyNames, type StyleProperty } from './style-properties.ts';
import { assetUses } from './asset-types.ts';
import { isEmpty } from './is-empty.ts';
import { isValues } from './structure.ts';
import { isStyleHandle } from './theme.ts';

/** Until a site can set its own, with its theme. The narrowest first. */
export const breakpoints = [
	{ handle: 'mobile', label: 'Mobile', from: 0, width: 390 },
	{ handle: 'tablet', label: 'Tablet', from: 768, width: 768 },
	{ handle: 'desktop', label: 'Desktop', from: 1024, width: 1440 },
] as const;
export type Breakpoint = (typeof breakpoints)[number]['handle'];
/** Its values are for every width, and a narrower one changes only what it names. */
export const BASE: Breakpoint = 'desktop';

/** Where two of them are true at once, the later one is stronger. */
export const states = [
	{ handle: 'default', label: 'Default', selector: '' },
	{
		handle: 'current',
		label: 'Current',
		selector: '[aria-current]:not(:where([aria-current=false]))',
	},
	{ handle: 'checked', label: 'Checked', selector: ':is(:checked,[aria-checked=true])' },
	{ handle: 'open', label: 'Open', selector: ':is([open],[aria-expanded=true])' },
	{ handle: 'hover', label: 'Hover', selector: ':hover' },
	{ handle: 'focus', label: 'Focus', selector: ':focus' },
	{ handle: 'focus_visible', label: 'Focus visible', selector: ':focus-visible' },
	{ handle: 'pressed', label: 'Pressed', selector: ':active' },
	{ handle: 'disabled', label: 'Disabled', selector: ':is(:disabled,[aria-disabled=true])' },
] as const;
export type State = (typeof states)[number]['handle'];

/** The part that every component with styles usually has: the outer element. */
export const ROOT = 'root';

/** CSS as people write it, or a picture of the library: `[{ asset: id }]`. */
export type StyleValue = string | { asset: string }[];
type Declarations = Partial<Record<StyleProperty, StyleValue>>;
/** Of one part of an element. */
export type PartStyles = Partial<Record<Breakpoint, Partial<Record<State, Declarations>>>>;
/** In a file: part → width → state → property. */
export type ElementStyles = Record<string, PartStyles>;

const isProperty = (name: string): name is StyleProperty => propertyNames.has(name);
export const isBreakpoint = (name: string): name is Breakpoint =>
	breakpoints.some(({ handle }) => handle === name);
export const isState = (name: string): name is State =>
	states.some(({ handle }) => handle === name);

/** `Tablet`, `Hover`: only what is not usual. */
export const showPlace = ({ breakpoint, state }: Pick<StyleEntry, 'breakpoint' | 'state'>) =>
	[
		breakpoint !== BASE && breakpoints.find(({ handle }) => handle === breakpoint)!.label,
		state !== 'default' && states.find(({ handle }) => handle === state)!.label,
	].filter((one) => one !== false);

/** One value in a file, with its place. */
export interface StyleEntry {
	part: string;
	breakpoint: Breakpoint;
	state: State;
	property: StyleProperty;
	value: StyleValue;
}
/** `raw`: anything a file edited by hand can have. What is no style at all is left out. */
export function entriesOf(raw: unknown): StyleEntry[] {
	const inside = (value: unknown) => (isValues(value) ? Object.entries(value) : []);
	return inside(raw).flatMap(([part, widths]) =>
		inside(widths).flatMap(([breakpoint, all]) =>
			!isBreakpoint(breakpoint)
				? []
				: inside(all).flatMap(([state, values]) =>
						!isState(state)
							? []
							: inside(values).flatMap(([property, value]): StyleEntry[] => {
									if (!isProperty(property)) return [];
									const place = { part, breakpoint, state, property };
									// YAML makes a number of `0.5`.
									if (typeof value === 'string' || typeof value === 'number') {
										return String(value).trim() === ''
											? []
											: [{ ...place, value: String(value).trim() }];
									}
									const [use] = assetUses(value);
									return use ? [{ ...place, value: [{ asset: use.asset }] }] : [];
								}),
					),
		),
	);
}
export function stylesOf(raw: unknown): ElementStyles {
	const styles: ElementStyles = {};
	for (const { part, breakpoint, state, property, value } of entriesOf(raw)) {
		(((styles[part] ??= {})[breakpoint] ??= {})[state] ??= {})[property] = value;
	}
	return styles;
}

/** The same styles with other values in one place. `null` takes a value away. */
export function withValues(
	raw: unknown,
	path: readonly string[],
	values: Readonly<Record<string, StyleValue | null>>,
): Record<string, unknown> | undefined {
	const now = isValues(raw) ? raw : {};
	const [step, ...rest] = path;
	const next =
		step === undefined
			? Object.fromEntries(
					Object.entries({ ...now, ...values }).filter(([, value]) => !isEmpty(value)),
				)
			: Object.fromEntries(
					Object.entries({ ...now, [step]: withValues(now[step], rest, values) }).filter(
						([, inside]) => inside !== undefined,
					),
				);
	return Object.keys(next).length > 0 ? next : undefined;
}

/** Handles of the classes of each part, in their order. `raw`: as in `entriesOf`. */
export function classesOf(raw: unknown): Record<string, string[]> {
	if (!isValues(raw)) return {};
	const parts = Object.entries(raw).map(([part, list]) => [
		part,
		Array.isArray(list)
			? [...new Set(list.filter((one) => typeof one === 'string' && isStyleHandle(one)))]
			: [],
	]);
	return Object.fromEntries(parts.filter(([, list]) => list!.length > 0));
}

// ——— Where a value comes from ———

/** One place that gives values: the code of the site, its theme, a class, the element itself. */
export interface Layer {
	label: string;
	/** Nobody can change it here. */
	isCode?: boolean;
	styles: PartStyles;
}
export interface Found {
	layer: Layer;
	breakpoint: Breakpoint;
	state: State;
	value: StyleValue;
}
/** This width and those that it takes its values from, the nearest first. */
const widthsFrom = (breakpoint: Breakpoint): Breakpoint[] =>
	breakpoints
		.slice(breakpoints.findIndex(({ handle }) => handle === breakpoint))
		.map(({ handle }) => handle);

/**
 * All values of a property, the one that is seen first and each next one under it. `layers`: the
 * weakest first, as in the rules: code → theme → component → classes in their order → element. In one
 * layer a state is stronger than a width, because the CSS below is written so.
 */
export const sourcesOf = (
	layers: readonly Layer[],
	property: StyleProperty,
	breakpoint: Breakpoint,
	state: State,
): Found[] =>
	layers.toReversed().flatMap((layer) =>
		[...new Set<State>([state, 'default'])].flatMap((one) =>
			widthsFrom(breakpoint).flatMap((width): Found[] => {
				const value = layer.styles[width]?.[one]?.[property];
				return value === undefined ? [] : [{ layer, breakpoint: width, state: one, value }];
			}),
		),
	);

// ——— CSS ———

/**
 * A value that stays in its place: nothing in it ends the rule, leads to another address or takes the
 * rest of the CSS with it. Whether it is right for the property is another question.
 */
export function isContained(text: string): boolean {
	// eslint-disable-next-line no-control-regex
	if (/[<>{};@!\\\u0000-\u001f]|\/\*/.test(text)) return false;
	// Pictures come from the library, and a variable is always the whole value: see `theme.ts`.
	if (/(url|src|image|image-set|var|env|attr)\s*\(/i.test(text)) return false;
	const open: string[] = [];
	let quote: string | undefined;
	for (const letter of text) {
		if (quote) {
			if (letter === quote) quote = undefined;
		} else if (letter === '"' || letter === "'") quote = letter;
		else if (letter === '(') open.push(')');
		else if (letter === '[') open.push(']');
		else if ((letter === ')' || letter === ']') && open.pop() !== letter) return false;
	}
	return quote === undefined && open.length === 0;
}

/** Set on an element in the editor, so that a state can be seen without causing it. */
export const STATE_MARK = 'data-snaga-state';
/** Weighs more than any class of the site and is true for everything. */
const STRONG = ':not(#\\#)';

const widthRule = (breakpoint: Breakpoint) => {
	const next = breakpoints[breakpoints.findIndex(({ handle }) => handle === breakpoint) + 1];
	return next && `@media (max-width: ${next.from - 0.02}px)`;
};

interface CssOptions {
	/** Class of the outer part. The others have `<name>-<part>`. */
	name: string;
	/** What stands in the CSS. Undefined: the value is wrong, so it is left out. */
	write: (property: StyleProperty, value: StyleValue) => string | undefined;
	/** The outer part when it is not found by its class. */
	selector?: string | undefined;
	/** The component has an outer part, and its states are for all parts. */
	hasRoot: boolean;
	/** Only in the editor. */
	canForce?: boolean;
	/** Place of the layer, from 1. A stronger one wins even over a state of a weaker one. */
	weight?: number;
}
/** They stand next to the outer part of a list, and each link answers for itself. */
const APART = ['list_pages', 'list_page', 'list_page_current'];
/** States of the outer part are for this one too. */
export const followsRoot = (part: string) => part !== ROOT && !APART.includes(part);
/** Class of each part that has a style. */
const classOf = (name: string, part: string) => (part === ROOT ? name : `${name}-${part}`);

export function cssOf(
	styles: ElementStyles,
	{ name, selector: root, write, hasRoot, canForce, weight = 1 }: CssOptions,
): string {
	const strong = STRONG.repeat(weight);
	const rules: string[] = [];
	for (const state of states) {
		for (const { handle: breakpoint } of breakpoints.toReversed()) {
			const inside = Object.entries(styles).flatMap(([part, widths]) => {
				const lines = Object.entries(widths[breakpoint]?.[state.handle] ?? {}).flatMap(
					([property, value]) => {
						const text = write(property as StyleProperty, value!);
						if (text === undefined) return [];
						const names =
							property === 'backdrop-filter'
								? [`-webkit-${property}`, property]
								: // An anchor inside takes its gap back, see `Core.svelte`.
									property === 'row-gap' && part === ROOT
									? [property, '--snaga-row-gap']
									: [property];
						return names.map((one) => `${one}: ${text}`);
					},
				);
				if (lines.length === 0) return [];
				const selector = (condition: string) =>
					!hasRoot || !followsRoot(part)
						? `${(part === ROOT || !hasRoot ? root : undefined) ?? `.${classOf(name, part)}`}${strong}${condition}`
						: `${condition && `.${name}${condition} `}.${classOf(name, part)}${strong}`;
				const selectors = [
					selector(state.selector),
					...(canForce && state.selector ? [selector(`[${STATE_MARK}=${state.handle}]`)] : []),
				];
				return [`${selectors.join(', ')} { ${lines.join('; ')} }`];
			});
			if (inside.length === 0) continue;
			const width = widthRule(breakpoint);
			rules.push(width ? `${width} { ${inside.join(' ')} }` : inside.join('\n'));
		}
	}
	return rules.join('\n');
}
/** Of a part in the editor, so that it finds the part on the page. */
export const partMark = (id: string, part: string) => `snaga-t-${id}-${part}`;
/** On `<body>` while the editor looks at it without the styles of the CMS. */
export const BARE_MARK = 'data-snaga-bare';
/** Before the classes that `cssOf` gives. */
export const STYLE_CLASS = 'snaga-s-';
