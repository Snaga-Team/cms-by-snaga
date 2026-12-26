import AlignCenterHorizontal from '@lucide/svelte/icons/align-center-horizontal';
import AlignCenterVertical from '@lucide/svelte/icons/align-center-vertical';
import AlignEndHorizontal from '@lucide/svelte/icons/align-end-horizontal';
import AlignEndVertical from '@lucide/svelte/icons/align-end-vertical';
import AlignHorizontalDistributeCenter from '@lucide/svelte/icons/align-horizontal-distribute-center';
import AlignHorizontalJustifyCenter from '@lucide/svelte/icons/align-horizontal-justify-center';
import AlignHorizontalJustifyEnd from '@lucide/svelte/icons/align-horizontal-justify-end';
import AlignHorizontalJustifyStart from '@lucide/svelte/icons/align-horizontal-justify-start';
import AlignHorizontalSpaceAround from '@lucide/svelte/icons/align-horizontal-space-around';
import AlignHorizontalSpaceBetween from '@lucide/svelte/icons/align-horizontal-space-between';
import AlignStartHorizontal from '@lucide/svelte/icons/align-start-horizontal';
import AlignStartVertical from '@lucide/svelte/icons/align-start-vertical';
import AlignVerticalDistributeCenter from '@lucide/svelte/icons/align-vertical-distribute-center';
import AlignVerticalJustifyCenter from '@lucide/svelte/icons/align-vertical-justify-center';
import AlignVerticalJustifyEnd from '@lucide/svelte/icons/align-vertical-justify-end';
import AlignVerticalJustifyStart from '@lucide/svelte/icons/align-vertical-justify-start';
import AlignVerticalSpaceAround from '@lucide/svelte/icons/align-vertical-space-around';
import AlignVerticalSpaceBetween from '@lucide/svelte/icons/align-vertical-space-between';
import ArrowDown from '@lucide/svelte/icons/arrow-down';
import ArrowLeft from '@lucide/svelte/icons/arrow-left';
import ArrowRight from '@lucide/svelte/icons/arrow-right';
import ArrowUp from '@lucide/svelte/icons/arrow-up';
import Baseline from '@lucide/svelte/icons/baseline';
import Italic from '@lucide/svelte/icons/italic';
import Minus from '@lucide/svelte/icons/minus';
import StretchHorizontal from '@lucide/svelte/icons/stretch-horizontal';
import StretchVertical from '@lucide/svelte/icons/stretch-vertical';
import Strikethrough from '@lucide/svelte/icons/strikethrough';
import TextAlignCenter from '@lucide/svelte/icons/text-align-center';
import TextAlignEnd from '@lucide/svelte/icons/text-align-end';
import TextAlignJustify from '@lucide/svelte/icons/text-align-justify';
import TextAlignStart from '@lucide/svelte/icons/text-align-start';
import Underline from '@lucide/svelte/icons/underline';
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
