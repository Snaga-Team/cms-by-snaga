import { STYLE_CLASS, isContained, type StyleValue } from '../../styles.ts';
import type { Control, Need, StyleProperty } from '../../style-properties.ts';

/** What the page itself says about a part of an element. */
export interface Look {
	/** Without the styles of this part: what the code of the site gives it, or what it inherits. */
	values: Record<StyleProperty, string>;
	/** As it is now. */
	display: string;
	position: string;
	/** Of the element around it. */
	parentDisplay: string;
}

/** `rgb(240, 89, 32)` as people write it. Other colors stay as they are. */
export function showCss(text: string): string {
	const parts = /^rgb\((\d+), (\d+), (\d+)\)$/.exec(text)?.slice(1);
	if (parts) return `#${parts.map((part) => Number(part).toString(16).padStart(2, '0')).join('')}`;
	return text === 'rgba(0, 0, 0, 0)' ? 'transparent' : text;
}

/** Undefined when the page does not have the part. */
export function lookAt(
	document: Document | undefined,
	mark: string,
	properties: Iterable<StyleProperty>,
): Look | undefined {
	const element = document?.querySelector<HTMLElement>(`.${CSS.escape(mark)}`);
	const window = document?.defaultView;
	if (!element || !window) return undefined;
	const computed = window.getComputedStyle(element);
	const { display, position } = computed;
	const parent = element.parentElement && window.getComputedStyle(element.parentElement);
	const own = [...element.classList].filter((name) => name.startsWith(STYLE_CLASS));
	const inline = element.getAttribute('style');
	// A transition would show the value on its way.
	element.style.setProperty('transition', 'none', 'important');
	element.classList.remove(...own);
	const map = 'computedStyleMap' in element ? element.computedStyleMap() : undefined;
	const read = (property: StyleProperty) => {
		// It tells `auto`, where the other gives the size of the box.
		const value = map?.get(property);
		return showCss(value ? String(value) : computed.getPropertyValue(property));
	};
	const values = Object.fromEntries(
		[...properties].map((property) => [
			property,
			property.startsWith('transition-') ? '' : read(property),
		]),
	);
	element.classList.add(...own);
	// Takes the old look back before transitions work again.
	void computed.color;
	if (inline === null) element.removeAttribute('style');
	else element.setAttribute('style', inline);
	return { values, display, position, parentDisplay: parent?.display ?? 'block' };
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
