import { isDeepStrictEqual } from 'node:util';
import { propertyNames } from '../../style-properties.ts';
import { BASE, breakpoints, isBreakpoint, isState, states } from '../../styles.ts';
import { CliError } from './cli-types.ts';

/**
 * Styles of one part in one line, for coding agents:
 * `padding: 0 $gap; color: $ink | mobile: padding: 0 | hover: color: $brand`.
 * Files keep the long form, and this is only a way to read and write it.
 */
type Declarations = Record<string, unknown>;
type Widths = Record<string, Record<string, Declarations>>;

const names = (all: readonly { handle: string }[]) => all.map(({ handle }) => handle).join('|');
const PLACE = new RegExp(
	`^(?:(${names(breakpoints)})(?:\\s+(${names(states)}))?|(${names(states)})):\\s*(?=[\\w-]+\\s*:)`,
);
const SIDES = ['top', 'right', 'bottom', 'left'];
const CORNERS = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const EDGE = ['width', 'style', 'color'];

/** What one value stands for. The files have only long names, so each value has one source. */
const SHORT: Record<string, string[]> = {
	padding: SIDES.map((side) => `padding-${side}`),
	margin: SIDES.map((side) => `margin-${side}`),
	inset: SIDES,
	'border-radius': CORNERS.map((corner) => `border-${corner}-radius`),
	gap: ['row-gap', 'column-gap'],
	overflow: ['overflow-x', 'overflow-y'],
};
/** `1px solid $line`, for some sides at once. */
const EDGES: Record<string, string[]> = {
	border: SIDES.map((side) => `border-${side}`),
	...Object.fromEntries(SIDES.map((side) => [`border-${side}`, [`border-${side}`]])),
	outline: ['outline'],
};

/** Splits where `mark` stands outside of brackets and quotes. */
function split(text: string, mark: string): string[] {
	const parts = [''];
	let depth = 0;
	let quote = '';
	for (const char of text) {
		if (quote) quote = char === quote ? '' : quote;
		else if (char === '"' || char === "'") quote = char;
		else if (char === '(') depth++;
		else if (char === ')') depth--;
		if (char === mark && depth === 0 && !quote) parts.push('');
		else parts[parts.length - 1] += char;
	}
	return parts.map((part) => part.trim()).filter(Boolean);
}

function readDeclarations(text: string): Declarations {
	const values: Declarations = {};
	for (const line of split(text, ';')) {
		const [, name = '', raw = ''] = /^([\w-]+)\s*:\s*(.+)$/s.exec(line) ?? [];
		if (!name) throw new CliError(`“${line}” is not “property: value”`);
		const value = raw.replace(/\$([a-z][a-z0-9_]*)/g, 'var(--snaga-$1)');
		const words = split(value, ' ');
		if (Object.hasOwn(SHORT, name)) {
			const all = SHORT[name]!;
			if (words.length > all.length) throw new CliError(`“${line}” has too many values`);
			const [a, b = a, c = a, d = b] = words;
			all.forEach((property, index) => (values[property] = [a, b, c, d][index]));
		} else if (Object.hasOwn(EDGES, name)) {
			if (words.length !== 3) throw new CliError(`Write “${name}: 1px solid $line”, not “${line}”`);
			for (const edge of EDGES[name]!) {
				EDGE.forEach((part, index) => (values[`${edge}-${part}`] = words[index]));
			}
		} else if (propertyNames.has(name)) values[name] = value;
		else throw new CliError(`The CMS does not know the property “${name}”. Use its long names`);
	}
	return values;
}

export function readCss(text: string): Widths {
	const widths: Widths = {};
	for (const block of split(text, '|')) {
		const found = PLACE.exec(block);
		const all = (widths[found?.[1] ?? BASE] ??= {});
		const state = found?.[2] ?? found?.[3] ?? 'default';
		all[state] = { ...all[state], ...readDeclarations(block.slice(found?.[0].length ?? 0)) };
	}
	return widths;
}

function writeDeclarations(all: Declarations): string {
	const rest = { ...all };
	const lines: string[] = [];
	const take = (properties: string[], name: string, join: (values: string[]) => string | false) => {
		const values = properties.map((property) => rest[property]);
		if (!values.every((value) => typeof value === 'string')) return;
		const text = join(values);
		if (text === false) return;
		for (const property of properties) delete rest[property];
		lines.push(`${name}: ${text}`);
	};
	for (const [name, properties] of Object.entries(SHORT)) {
		take(properties, name, ([a, b, c, d]) => {
			if (d !== undefined && b !== d) return [a, b, c, d].join(' ');
			if (c !== undefined && a !== c) return [a, b, c].join(' ');
			return a === b ? a! : `${a} ${b}`;
		});
	}
	for (const [name, edges] of Object.entries(EDGES)) {
		const properties = edges.flatMap((edge) => EDGE.map((part) => `${edge}-${part}`));
		take(properties, name, (values) => {
			const first = values.slice(0, 3);
			return values.every((value, index) => value === first[index % 3]) && first.join(' ');
		});
	}
	for (const [name, value] of Object.entries(rest)) lines.push(`${name}: ${value}`);
	return lines.join('; ').replace(/var\(--snaga-([a-z][a-z0-9_]*)\)/g, '$$$1');
}

/** Undefined for what one line cannot say, such as a picture of the library. */
export function writeCss(styles: unknown): string | undefined {
	try {
		const text = Object.entries(styles as Widths)
			.flatMap(([width, all]) =>
				Object.entries(all).map(([state, values]) => {
					const place = [width !== BASE && width, state !== 'default' && state].filter(Boolean);
					const isKnown = isBreakpoint(width) && isState(state);
					if (!isKnown) throw new CliError('No such place');
					return (place.length > 0 ? `${place.join(' ')}: ` : '') + writeDeclarations(values);
				}),
			)
			.join(' | ');
		return text && isDeepStrictEqual(readCss(text), styles) ? text : undefined;
	} catch {
		// Files edited by hand can have anything here.
		return undefined;
	}
}
