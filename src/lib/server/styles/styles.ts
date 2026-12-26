/// <reference path="./css-tree.d.ts" />
import { createHash } from 'node:crypto';
import { lexer, parse, walk } from 'css-tree/dist/csstree.esm';
import type { StyleProperty } from '../../style-properties.ts';
import { labelOfProperty, propertyNames } from '../../style-properties.ts';
import {
	cssOf,
	entriesOf,
	isContained,
	ROOT,
	STYLE_CLASS,
	type ElementStyles,
	type StyleValue,
} from '../../styles.ts';
import { useOfVariable, variableIn } from '../../theme.ts';

/** Far more than any value needs. */
const LONGEST = 1000;
/** Words that a calculation can have besides numbers. */
const MATH_WORDS = ['e', 'pi', 'infinity', '-infinity', 'nan', 'nearest', 'up', 'down', 'to-zero'];
const MATH = ['calc', 'min', 'max', 'clamp', 'round', 'mod', 'rem', 'abs', 'sign'];

const known = new Map<string, boolean>();
/** The value belongs to the property by the grammar of CSS, and can do nothing outside of it. */
export function isCssValue(property: string, text: string): boolean {
	const key = `${property}:${text}`;
	const before = known.get(key);
	if (before !== undefined) return before;
	const result = check(property, text);
	// People try out a lot, and a server runs for months.
	if (known.size > 5000) known.clear();
	known.set(key, result);
	return result;
}
function check(property: string, text: string): boolean {
	if (!propertyNames.has(property) || text.length > LONGEST || text.trim() === '') return false;
	if (!isContained(text)) return false;
	try {
		let isFine = true;
		const tree = parse(text, {
			context: 'value',
			onParseError: () => (isFine = false),
		});
		walk(tree, (node) => {
			if (node.type !== 'Function' || !MATH.includes(node.name.toLowerCase())) return;
			for (const inside of node.children) {
				if (inside.type === 'Identifier' && !MATH_WORDS.includes(inside.name.toLowerCase())) {
					isFine = false;
				}
			}
		});
		return isFine && lexer.matchProperty(property, tree).error === null;
	} catch {
		return false;
	}
}

/** Undefined: the value is fine. */
export function styleProblem(property: StyleProperty, value: StyleValue): string | undefined {
	const label = labelOfProperty(property);
	if (typeof value !== 'string') {
		return property === 'background-image' ? undefined : `${label} cannot be a file`;
	}
	// Whether there is such a variable and it suits the property is known only when it is published.
	if (variableIn(value) !== undefined) return undefined;
	return isCssValue(property, value) ? undefined : `${label} cannot be “${value.slice(0, 100)}”`;
}
/** Mistakes in the styles of one element. */
export const styleErrors = (raw: unknown): string[] =>
	entriesOf(raw).flatMap(({ property, value }) => styleProblem(property, value) ?? []);

/** For the page of the site. */
interface Sheet {
	css: string;
	/** Class of each part that has a style. */
	classes: Record<string, string>;
}
/**
 * One class for all that gives the element its look: its `layers`, the weakest first. So the order
 * does not depend on what else is on the page.
 *
 * `addressOf`: of a picture in the library. `useVariable`: whether the property can have it. A wrong
 * value of a file edited by hand is left out, and the rest stays.
 */
export function sheetOf(
	id: string,
	all: readonly ElementStyles[],
	parts: Readonly<Record<string, string>>,
	addressOf: (asset: string) => string | undefined,
	useVariable: (handle: string, property: StyleProperty) => boolean,
	canForce: boolean,
	/** For what has no class: where its rules go, and how many weaker layers stand elsewhere. */
	{ selector, below = 0 }: { selector?: string; below?: number } = {},
): Sheet | undefined {
	const layers = all
		.map((styles): ElementStyles =>
			// In the order of the component: a later part can be a special case of an earlier one.
			Object.fromEntries(
				Object.keys(parts).flatMap((part) =>
					Object.hasOwn(styles, part) ? [[part, styles[part]!]] : [],
				),
			),
		)
		.filter((styles) => Object.keys(styles).length > 0);
	if (layers.length === 0) return undefined;
	const write = (property: StyleProperty, value: StyleValue) => {
		if (styleProblem(property, value) !== undefined) return undefined;
		const variable = variableIn(value);
		if (variable !== undefined) {
			return useVariable(variable, property) ? useOfVariable(variable) : undefined;
		}
		if (typeof value === 'string') return value;
		const address = addressOf(value[0]!.asset);
		return address && !/["\\<\n]/.test(address) ? `url("${address}")` : undefined;
	};
	// With the id, so that an element inside its twin does not answer to the states of the outer one.
	const hash = createHash('sha256')
		.update(JSON.stringify([id, layers]))
		.digest('hex');
	const name = `${STYLE_CLASS}${hash.slice(0, 10)}`;
	const hasRoot = Object.hasOwn(parts, ROOT);
	const css = layers
		.map((styles, index) =>
			cssOf(styles, { name, selector, write, hasRoot, canForce, weight: below + index + 1 }),
		)
		.filter(Boolean)
		.join('\n');
	if (css === '') return undefined;
	const styled = new Set([...(hasRoot ? [ROOT] : []), ...layers.flatMap(Object.keys)]);
	return {
		css,
		classes: Object.fromEntries(
			[...styled].map((part) => [part, part === ROOT ? name : `${name}-${part}`]),
		),
	};
}
