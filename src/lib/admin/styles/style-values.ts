import { STYLE_CLASS, isContained, type StyleValue, BARE_MARK } from '../../styles.ts';
import type { Control, Need, StyleProperty } from '../../style-properties.ts';
import { groupOf, nameOfVariable, useOfVariable, type Variable } from '../../theme.ts';

/** What the page itself says about a part of an element. */
export interface Look {
	/** Without the styles of this part: what the code of the site gives it, or what it inherits. */
	values: Record<StyleProperty, string>;
	/** As it is now. */
	display: string;
	position: string;
	/** Of the element around it. */
	parentDisplay: string;
	parentDirection: string;
}

/** `rgb(240, 89, 32)` as people write it. Other colors stay as they are. */
export function showCss(text: string): string {
	const parts = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(text)?.slice(1);
	if (parts) return `#${parts.map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`;
	return text === 'rgba(0, 0, 0, 0)' ? 'transparent' : text;
}

type Variables = ReadonlyMap<string, Pick<Variable, 'group'>>;
/** Values that no page has. A property that shows one takes it from the variable. */
export function probesOf(variables: Variables): Map<string, { handle: string; value: string }> {
	return new Map(
		[...variables].flatMap(([handle, { group }], index) => {
			const number = index + 1;
			const value =
				group === 'colors'
					? `rgb(1, ${number >> 8}, ${number & 255})`
					: group === 'spacing' || group === 'radius'
						? `${7000 + number}px`
						: undefined;
			return value === undefined ? [] : [[`${group} ${value}`, { handle, value }] as const];
		}),
	);
}
/**
 * Which variables the code of the site uses. The browser tells only the colors and sizes that come
 * out, so for a moment each variable gets a value of its own, and nothing of it is painted.
 */
function usedVariables(
	document: Document,
	computed: CSSStyleDeclaration,
	properties: readonly StyleProperty[],
	variables: Variables,
): Map<StyleProperty, string> {
	const probes = probesOf(variables);
	const found = new Map<StyleProperty, string>();
	const Sheet = document.defaultView?.CSSStyleSheet;
	if (probes.size === 0 || !Sheet) return found;
	// A transition of an element around this one would show the old value.
	const still = new Sheet();
	still.replaceSync('*, *::before, *::after { transition: none !important; }');
	const former = [...document.adoptedStyleSheets];
	const root = document.documentElement;
	const inline = root.getAttribute('style');
	document.adoptedStyleSheets = [...former, still];
	for (const { handle, value } of probes.values()) {
		root.style.setProperty(nameOfVariable(handle), value, 'important');
	}
	for (const property of properties) {
		const probe = probes.get(`${groupOf(property)} ${computed.getPropertyValue(property)}`);
		if (probe) found.set(property, probe.handle);
	}
	if (inline === null) root.removeAttribute('style');
	else root.setAttribute('style', inline);
	void computed.color;
	document.adoptedStyleSheets = former;
	return found;
}

/** Undefined when the page does not have the part. */
export function lookAt(
	document: Document | undefined,
	mark: string,
	properties: Iterable<StyleProperty>,
	variables: Variables = new Map(),
): Look | undefined {
	const element = document?.querySelector<HTMLElement>(`.${CSS.escape(mark)}`);
	const window = document?.defaultView;
	if (!element || !window) return undefined;
	const computed = window.getComputedStyle(element);
	const { display, position } = computed;
	const names = [...properties];
	const parent = element.parentElement && window.getComputedStyle(element.parentElement);
	const own = [...element.classList].filter((name) => name.startsWith(STYLE_CLASS));
	const inline = element.getAttribute('style');
	// A transition would show the value on its way.
	element.style.setProperty('transition', 'none', 'important');
	element.classList.remove(...own);
	const isBody = element === document?.body;
	if (isBody) element.setAttribute(BARE_MARK, '');
	const map = 'computedStyleMap' in element ? element.computedStyleMap() : undefined;
	const read = (property: StyleProperty) => {
		// It tells `auto`, where the other gives the size of the box.
		const value = map?.get(property);
		const text = showCss(value ? String(value) : computed.getPropertyValue(property));
		// A line that is not drawn has a width in the browser all the same.
		const line = /^(border-.+|outline)-width$/.test(property);
		if (line && computed.getPropertyValue(property.replace('width', 'style')) === 'none')
			return '0px';
		if (property.endsWith('-gap') && text === 'normal') return '0px';
		// Newer browsers answer `flow-end` for `flex-end`.
		return /^(align|justify)-/.test(property) ? text.replace(/^flow-/, 'flex-') : text;
	};
	const values = Object.fromEntries(
		names.map((property) => [property, property.startsWith('transition-') ? '' : read(property)]),
	);
	for (const [property, handle] of usedVariables(document!, computed, names, variables)) {
		values[property] = useOfVariable(handle);
	}
	element.classList.add(...own);
	if (isBody) element.removeAttribute(BARE_MARK);
	// Takes the old look back before transitions work again.
	void computed.color;
	if (inline === null) element.removeAttribute('style');
	else element.setAttribute('style', inline);
	return {
		values,
		display,
		position,
		parentDisplay: parent?.display ?? 'block',
		parentDirection: parent?.flexDirection ?? 'row',
	};
}

/** Whether the property does anything there. */
export function isUseful(need: Need | undefined, look: Look | undefined): boolean {
	if (need === undefined) return true;
	if (!look) return false;
	const { display, parentDisplay, position } = look;
	if (need === 'positioned') return position !== 'static';
	const where = need.startsWith('in-') ? parentDisplay : display;
	return ['flex', 'grid'].some((kind) => need.includes(kind) && where.endsWith(kind));
}

/**
 * What the person has typed as CSS: `24` is 24 pixels where a length is needed, and `24 + 8` is a
 * calculation. Undefined when the browser does not know such a value.
 */
export function readTyped(
	property: StyleProperty,
	typed: string,
	control: Control,
	supports: (property: string, value: string) => boolean = CSS.supports,
): string | undefined {
	const text = typed.trim();
	if (text === '' || !isContained(text)) return undefined;
	const spaced = text
		.replace(/\s*([+*/])\s*/g, ' $1 ')
		.replace(/(?<=[\w%)])\s*-\s*(?=[\d.(])/g, ' - ');
	const candidates = [
		text,
		...(control === 'length' ? [`${text}px`] : []),
		...(/^[\d.(-]/.test(text)
			? [`calc(${spaced})`, ...(control === 'length' ? [`calc((${spaced}) * 1px)`] : [])]
			: []),
	];
	return candidates.find((value) => isContained(value) && supports(property, value));
}
/** The number that starts the value, changed by the arrow keys. */
export function stepped(text: string, by: number): string | undefined {
	const [, number, unit] = /^(-?\d*\.?\d+)([a-z%]*)$/i.exec(text.trim()) ?? [];
	return number === undefined ? undefined : `${Number((Number(number) + by).toFixed(4))}${unit}`;
}

export const showStyle = (value: StyleValue, nameOf: (asset: string) => string | undefined) =>
	typeof value === 'string' ? value : (nameOf(value[0]!.asset) ?? 'A file that is gone');
