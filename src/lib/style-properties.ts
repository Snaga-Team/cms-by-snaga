/**
 * What can be styled. The editor draws its panel from this list, and the server takes nothing that
 * is not in it. Only long names: `padding-top` and never `padding`, so each value has one source.
 */
export type Control =
	/** Any CSS value. */
	| 'text'
	/** A number alone means pixels. */
	| 'length'
	| 'color'
	/** CSS, such as a gradient, or a file of the library. */
	| 'image';
interface StyleOption {
	value: string;
	label: string;
}
export type Need =
	'flex' | 'grid' | 'flex-or-grid' | 'in-flex' | 'in-grid' | 'in-flex-or-grid' | 'positioned';
interface RowDefinition {
	label: string;
	/** One input changes all of its properties at once. */
	parts: { label?: string; properties: string[] }[];
	/** The same properties one by one. */
	each?: { label: string; property: string }[];
	control?: Control;
	options?: readonly StyleOption[];
	/** The options stand next to each other. */
	isSegmented?: boolean;
	/** Hidden until the person asks for more. */
	advanced?: boolean;
	/** Has an effect only when the element, or the one around it, is laid out like this. */
	needs?: Need;
}

const title = (value: string) =>
	(value.charAt(0).toUpperCase() + value.slice(1)).replaceAll('-', ' ');
const options = (...values: string[]): StyleOption[] =>
	values.map((value) => ({ value, label: title(value) }));
const named = (record: Record<string, string>): StyleOption[] =>
	Object.entries(record).map(([value, label]) => ({ value, label }));
const one = (
	label: string,
	property: string,
	more: Omit<RowDefinition, 'label' | 'parts'> = {},
) => ({ label, parts: [{ properties: [property] }], ...more });

const sides = ['top', 'right', 'bottom', 'left'];
const bySide = (label: string, name: (side: string) => string) => ({
	label,
	parts: [
		{ label: 'left and right', properties: [name('left'), name('right')] },
		{ label: 'top and bottom', properties: [name('top'), name('bottom')] },
	],
	each: sides.map((side) => ({ label: title(side), property: name(side) })),
});
const allSides = (label: string, name: (side: string) => string) => ({
	label,
	parts: [{ properties: sides.map(name) }],
	each: sides.map((side) => ({ label: title(side), property: name(side) })),
});
const corners = ['top-left', 'top-right', 'bottom-right', 'bottom-left'];
const alignment = named({
	'flex-start': 'Start',
	center: 'Center',
	'flex-end': 'End',
	stretch: 'Stretch',
	baseline: 'Baseline',
});
const lines = options('none', 'solid', 'dashed', 'dotted', 'double');
const blends = options(
	...['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn'],
	...['hard-light', 'soft-light', 'difference', 'exclusion', 'hue', 'saturation', 'color'],
	'luminosity',
);

const definitions: { handle: string; label: string; rows: RowDefinition[] }[] = [
	{
		handle: 'layout',
		label: 'Layout',
		rows: [
			one('Display', 'display', {
				isSegmented: true,
				options: options('block', 'flex', 'grid', 'none'),
			}),
			one('Inline display', 'display', {
				advanced: true,
				options: options('inline', 'inline-block', 'inline-flex', 'inline-grid'),
			}),
			one('Direction', 'flex-direction', {
				needs: 'flex',
				options: named({
					row: 'Horizontal',
					column: 'Vertical',
					'row-reverse': 'Horizontal, reversed',
					'column-reverse': 'Vertical, reversed',
				}),
			}),
			one('Wrap', 'flex-wrap', {
				needs: 'flex',
				options: named({ nowrap: 'No wrap', wrap: 'Wrap', 'wrap-reverse': 'Wrap, reversed' }),
			}),
			one('Columns', 'grid-template-columns', { needs: 'grid' }),
			one('Rows', 'grid-template-rows', { needs: 'grid' }),
			one('Auto flow', 'grid-auto-flow', {
				needs: 'grid',
				options: options('row', 'column', 'dense'),
			}),
			one('Alignment', 'align-items', { needs: 'flex-or-grid', options: alignment }),
			one('Justify', 'justify-content', {
				needs: 'flex-or-grid',
				options: [
					...alignment.slice(0, 3),
					...options('space-between', 'space-around', 'space-evenly'),
				],
			}),
			{
				label: 'Gap',
				control: 'length',
				needs: 'flex-or-grid',
				parts: [
					{ label: 'between columns', properties: ['column-gap'] },
					{ label: 'between rows', properties: ['row-gap'] },
				],
			},
			one('Grow', 'flex-grow', { needs: 'in-flex' }),
			one('Shrink', 'flex-shrink', { needs: 'in-flex' }),
			one('Basis', 'flex-basis', { needs: 'in-flex', control: 'length' }),
			one('Column', 'grid-column', { needs: 'in-grid' }),
			one('Row', 'grid-row', { needs: 'in-grid' }),
			one('Align self', 'align-self', { needs: 'in-flex-or-grid', options: alignment }),
			one('Justify self', 'justify-self', { needs: 'in-grid', options: alignment.slice(0, 4) }),
			one('Order', 'order', { needs: 'in-flex-or-grid' }),
		],
	},
	{
		handle: 'size',
		label: 'Size',
		rows: [
			one('Width', 'width', { control: 'length' }),
			one('Height', 'height', { control: 'length' }),
			one('Min width', 'min-width', { control: 'length' }),
			one('Max width', 'max-width', { control: 'length' }),
			one('Min height', 'min-height', { control: 'length' }),
			one('Max height', 'max-height', { control: 'length' }),
			one('Ratio', 'aspect-ratio'),
			one('Object fit', 'object-fit', {
				advanced: true,
				options: options('cover', 'contain', 'fill', 'scale-down', 'none'),
			}),
			one('Object position', 'object-position', { advanced: true }),
			one('Overflow X', 'overflow-x', {
				advanced: true,
				options: options('visible', 'hidden', 'clip', 'auto', 'scroll'),
			}),
			one('Overflow Y', 'overflow-y', {
				advanced: true,
				options: options('visible', 'hidden', 'clip', 'auto', 'scroll'),
			}),
		],
	},
	{
		handle: 'spacing',
		label: 'Spacing',
		rows: [
			{ ...bySide('Padding', (side) => `padding-${side}`), control: 'length' },
			{ ...bySide('Margin', (side) => `margin-${side}`), control: 'length' },
		],
	},
	{
		handle: 'position',
		label: 'Position',
		rows: [
			one('Position', 'position', {
				options: options('static', 'relative', 'absolute', 'fixed', 'sticky'),
			}),
			{ ...bySide('Offset', (side) => side), control: 'length', needs: 'positioned' },
			one('Layer', 'z-index'),
		],
	},
	{
		handle: 'typography',
		label: 'Typography',
		rows: [
			one('Font', 'font-family'),
			one('Weight', 'font-weight', {
				options: named({
					'300': 'Light',
					'400': 'Regular',
					'500': 'Medium',
					'600': 'SemiBold',
					'700': 'Bold',
					'800': 'ExtraBold',
				}),
			}),
			one('Size', 'font-size', { control: 'length' }),
			one('Line height', 'line-height'),
			one('Tracking', 'letter-spacing', { control: 'length' }),
			one('Color', 'color', { control: 'color' }),
			one('Align', 'text-align', { options: options('start', 'center', 'end', 'justify') }),
			one('Italic', 'font-style', {
				advanced: true,
				options: named({ normal: 'Off', italic: 'On' }),
			}),
			one('Case', 'text-transform', {
				advanced: true,
				options: options('none', 'uppercase', 'lowercase', 'capitalize'),
			}),
			one('Decoration', 'text-decoration-line', {
				advanced: true,
				options: options('none', 'underline', 'line-through', 'overline'),
			}),
			one('White space', 'white-space', {
				advanced: true,
				options: options('normal', 'nowrap', 'pre', 'pre-line', 'pre-wrap'),
			}),
			one('Wrapping', 'text-wrap', {
				advanced: true,
				options: options('wrap', 'nowrap', 'balance', 'pretty'),
			}),
			one('Word break', 'overflow-wrap', {
				advanced: true,
				options: options('normal', 'break-word', 'anywhere'),
			}),
			one('Overflow', 'text-overflow', { advanced: true, options: options('clip', 'ellipsis') }),
			one('Features', 'font-feature-settings', { advanced: true }),
			one('Variable axes', 'font-variation-settings', { advanced: true }),
			one('Text shadow', 'text-shadow', { advanced: true }),
		],
	},
	{
		handle: 'background',
		label: 'Background',
		rows: [
			one('Color', 'background-color', { control: 'color' }),
			one('Image or gradient', 'background-image', { control: 'image' }),
			one('Size', 'background-size', { options: options('cover', 'contain', 'auto') }),
			one('Position', 'background-position'),
			one('Repeat', 'background-repeat', {
				options: named({
					'no-repeat': 'None',
					repeat: 'Both ways',
					'repeat-x': 'Horizontal',
					'repeat-y': 'Vertical',
				}),
			}),
			one('Attachment', 'background-attachment', {
				advanced: true,
				options: options('scroll', 'fixed', 'local'),
			}),
			one('Blend', 'background-blend-mode', { advanced: true, options: blends }),
		],
	},
	{
		handle: 'border',
		label: 'Border',
		rows: [
			{
				label: 'Radius',
				control: 'length',
				parts: [{ properties: corners.map((corner) => `border-${corner}-radius`) }],
				each: corners.map((corner) => ({
					label: title(corner),
					property: `border-${corner}-radius`,
				})),
			},
			{ ...allSides('Weight', (side) => `border-${side}-width`), control: 'length' },
			{ ...allSides('Style', (side) => `border-${side}-style`), options: lines },
			{ ...allSides('Color', (side) => `border-${side}-color`), control: 'color' },
			one('Outline', 'outline-width', { advanced: true, control: 'length' }),
			one('Outline style', 'outline-style', { advanced: true, options: lines }),
			one('Outline color', 'outline-color', { advanced: true, control: 'color' }),
			one('Outline offset', 'outline-offset', { advanced: true, control: 'length' }),
		],
	},
	{
		handle: 'effects',
		label: 'Effects',
		rows: [
			one('Opacity', 'opacity'),
			one('Shadow', 'box-shadow'),
			one('Filter', 'filter'),
			one('Backdrop', 'backdrop-filter'),
			one('Blend', 'mix-blend-mode', { advanced: true, options: blends }),
			one('Cursor', 'cursor', {
				advanced: true,
				options: options('auto', 'pointer', 'default', 'not-allowed'),
			}),
		],
	},
	{
		handle: 'transform',
		label: 'Transform and transition',
		rows: [
			one('Move', 'translate'),
			one('Scale', 'scale'),
			one('Rotate', 'rotate'),
			one('Skew', 'transform'),
			one('Origin', 'transform-origin'),
			one('Transition', 'transition-property'),
			one('Duration', 'transition-duration'),
			one('Delay', 'transition-delay'),
			one('Easing', 'transition-timing-function', {
				options: options('ease', 'linear', 'ease-in', 'ease-out', 'ease-in-out'),
			}),
		],
	},
];

/** A name from the list above. */
export type StyleProperty = string;
export interface StyleRow extends RowDefinition {
	id: string;
	control: Control;
}
export interface StyleGroup {
	handle: string;
	label: string;
	rows: StyleRow[];
}
export const styleGroups: StyleGroup[] = definitions.map((group) => ({
	...group,
	rows: group.rows.map((row) => ({
		...row,
		id: `${group.handle}-${row.label.toLowerCase().replaceAll(' ', '-')}`,
		control: row.control ?? 'text',
	})),
}));
export const propertiesOf = ({ parts }: Pick<StyleRow, 'parts'>) =>
	parts.flatMap(({ properties }) => properties);
export const propertyNames: ReadonlySet<string> = new Set(
	styleGroups.flatMap(({ rows }) => rows.flatMap(propertiesOf)),
);
/** `Spacing`, the group that the property is in. */
export const groupOfProperty = (property: StyleProperty): string | undefined =>
	styleGroups.find(({ rows }) => rows.some((row) => propertiesOf(row).includes(property)))?.label;
/** `Padding top`: for messages and lists. */
export function labelOfProperty(property: StyleProperty): string {
	for (const { label, rows } of styleGroups) {
		const row = rows.find((one) => propertiesOf(one).includes(property));
		if (!row) continue;
		const side = row.each?.find((one) => one.property === property)?.label.toLowerCase();
		const part = row.parts.length > 1 && row.parts.find((one) => one.properties[0] === property);
		const name = ['Color', 'Size', 'Position', 'Style', 'Weight'].includes(row.label)
			? label === row.label
				? label
				: `${label} ${row.label.toLowerCase()}`
			: row.label;
		return [name, side ?? (part && part.label)].filter(Boolean).join(' ');
	}
	return property;
}
