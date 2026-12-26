import {
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignHorizontalDistributeCenter,
	AlignHorizontalJustifyCenter,
	AlignHorizontalJustifyEnd,
	AlignHorizontalJustifyStart,
	AlignHorizontalSpaceAround,
	AlignHorizontalSpaceBetween,
	AlignStartHorizontal,
	AlignStartVertical,
	AlignVerticalDistributeCenter,
	AlignVerticalJustifyCenter,
	AlignVerticalJustifyEnd,
	AlignVerticalJustifyStart,
	AlignVerticalSpaceAround,
	AlignVerticalSpaceBetween,
	ArrowDown,
	ArrowLeft,
	ArrowRight,
	ArrowUp,
	Baseline,
	Italic,
	Minus,
	StretchHorizontal,
	StretchVertical,
	Strikethrough,
	TextAlignCenter,
	TextAlignEnd,
	TextAlignJustify,
	TextAlignStart,
	Underline,
} from '@lucide/svelte';
import type { Component } from 'svelte';
import type { StyleProperty } from '../../style-properties.ts';

type Icon = Component<{ class?: string }>;
type Icons = Record<string, Icon>;

/** Across a line: what stands in a row moves up and down. */
const acrossRow: Icons = {
	'flex-start': AlignStartHorizontal,
	center: AlignCenterHorizontal,
	'flex-end': AlignEndHorizontal,
	stretch: StretchVertical,
	baseline: Baseline,
};
const acrossColumn: Icons = {
	'flex-start': AlignStartVertical,
	center: AlignCenterVertical,
	'flex-end': AlignEndVertical,
	stretch: StretchHorizontal,
	baseline: Baseline,
};
const alongRow: Icons = {
	'flex-start': AlignHorizontalJustifyStart,
	center: AlignHorizontalJustifyCenter,
	'flex-end': AlignHorizontalJustifyEnd,
	'space-between': AlignHorizontalSpaceBetween,
	'space-around': AlignHorizontalSpaceAround,
	'space-evenly': AlignHorizontalDistributeCenter,
};
const alongColumn: Icons = {
	'flex-start': AlignVerticalJustifyStart,
	center: AlignVerticalJustifyCenter,
	'flex-end': AlignVerticalJustifyEnd,
	'space-between': AlignVerticalSpaceBetween,
	'space-around': AlignVerticalSpaceAround,
	'space-evenly': AlignVerticalDistributeCenter,
};
const icons: Record<StyleProperty, Icons> = {
	'flex-direction': {
		row: ArrowRight,
		column: ArrowDown,
		'row-reverse': ArrowLeft,
		'column-reverse': ArrowUp,
	},
	'text-align': {
		start: TextAlignStart,
		center: TextAlignCenter,
		end: TextAlignEnd,
		justify: TextAlignJustify,
	},
	'font-style': { normal: Minus, italic: Italic },
	'text-transform': { none: Minus },
	'text-decoration-line': { none: Minus, underline: Underline, 'line-through': Strikethrough },
	'justify-self': acrossColumn,
	'justify-items': acrossColumn,
};

/** Undefined: the option is shown by its name. `isColumn`: the elements stand under each other. */
export function iconOf(
	property: StyleProperty,
	value: string,
	isColumn: boolean,
): Icon | undefined {
	const found =
		property === 'align-items' || property === 'align-self'
			? isColumn
				? acrossColumn
				: acrossRow
			: property === 'justify-content'
				? isColumn
					? alongColumn
					: alongRow
				: icons[property];
	return found?.[value];
}

/** Letters or a line that look like the option. */
export function sampleOf(
	property: StyleProperty,
	value: string,
): { text: string; style: string } | undefined {
	if (property === 'text-transform' && value !== 'none')
		return { text: 'ag', style: `${property}: ${value}` };
	if (property === 'text-decoration-line' && value === 'overline')
		return { text: 'O', style: `${property}: ${value}` };
	if (!/^(border-.+|outline)-style$/.test(property)) return undefined;
	return value === 'none'
		? { text: '×', style: '' }
		: {
				text: '',
				style: `width: 1rem; border-top: ${value === 'double' ? 4 : 2}px ${value} currentColor`,
			};
}
