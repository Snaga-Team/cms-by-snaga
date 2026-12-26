import type { FieldSettings } from './server/blueprints/blueprint-schema.ts';
import { CHILDREN, own, type CompositionNode, type NewElement } from './composition.ts';
import { ANY_CONTAINER, assetTypeNames, isImage } from './asset-types.ts';

/** What a developer tells about a slot. */
export interface SlotConfig {
	/** Made from the handle when missing. */
	label?: string;
	/** Handles of the components that fit, the built-in ones too. Everything when missing. */
	accepts?: string[];
	min?: number;
	max?: number;
	/** The same as `min: 1`. */
	required?: boolean;
	/** `false`: the elements stay in their order. */
	reorder?: boolean;
	/** `false`: the elements cannot be removed. */
	remove?: boolean;
	/** What a new component has here. */
	defaults?: NewElement[];
}

/**
 * What a developer tells about a component. Its look is a Svelte component of the site, given to
 * `<Composition>` under the same handle.
 */
export interface ComponentConfig {
	label?: string;
	/**
	 * For the admin: code of SVG, such as a file imported with `?raw`. Only its shape matters, the
	 * color is that of the text around.
	 */
	icon?: string;
	/**
	 * Handles of the components it can be directly inside of, for a part that is nothing on its own,
	 * such as an item of an accordion. Anywhere when missing.
	 */
	parents?: string[];
	/**
	 * What people fill in: the same types and settings as in blueprints. The container `*` of a field
	 * of type `assets` takes files of all containers.
	 */
	fields?: FieldSettings[];
	/** Places for other elements. `children` is the one for ordinary content. */
	slots?: Record<string, SlotConfig>;
	/**
	 * Parts that can have a style of their own, with their names. They take no elements. `root` is the
	 * outer one: its states, such as hover, work for all parts. The component gets their classes as the
	 * prop `styles` and puts each on its part: `class={styles.root}`.
	 */
	styles?: Record<string, string>;
}

const content = { [CHILDREN]: { label: 'Content' } };
const text = { handle: 'text', type: 'text', required: true } as const;
const svg = {
	handle: 'svg',
	label: 'SVG code',
	type: 'code',
	language: 'html',
	required: true,
} as const;
const alt = {
	handle: 'alt',
	type: 'text',
	label: 'Alternative text',
	instructions: 'Leave it empty for a decoration.',
} as const;
const size = (handle: string, value: string) =>
	({
		handle,
		type: 'number',
		label: value,
		integer: true,
		min: 1,
		max: 4000,
		required: true,
	}) as const;
const shape = [
	size('width', 'Width, px'),
	size('height', 'Height, px'),
	{ handle: 'color', type: 'color' },
] as const;
const picture = {
	type: 'assets',
	container: ANY_CONTAINER,
	types: assetTypeNames.filter(isImage),
	max: 1,
} as const;
const icon = { accepts: ['icon', 'svg'], max: 1 };

type Core = ComponentConfig & { label: string };
/** The elements that every site has, by the groups of the component library. */
export const coreComponents: Record<string, Record<string, Core>> = {
	Structure: {
		section: { label: 'Section', slots: content },
		container: { label: 'Container', slots: content },
		div: { label: 'Div', slots: content },
		row: { label: 'Row', slots: content },
		column: { label: 'Column', slots: content },
		grid: { label: 'Grid', slots: content },
	},
	Typography: {
		heading: {
			label: 'Heading',
			fields: [
				text,
				{
					handle: 'level',
					type: 'select',
					options: ['1', '2', '3', '4', '5', '6'].map((value) => ({
						value,
						label: `Heading ${value}`,
					})),
					default: '2',
				},
			],
		},
		paragraph: { label: 'Paragraph', fields: [{ ...text, type: 'textarea' }] },
		text: { label: 'Text', fields: [text] },
		rich_text: {
			label: 'Rich Text',
			fields: [{ handle: 'content', type: 'rich_text', required: true }],
		},
		list: {
			label: 'List',
			fields: [
				{ handle: 'ordered', type: 'toggle', label: 'Numbered' },
				{ handle: 'items', type: 'repeater', required: true, fields: [text] },
			],
		},
		blockquote: {
			label: 'Blockquote',
			fields: [
				{ ...text, type: 'textarea' },
				{ handle: 'source', type: 'text' },
			],
		},
	},
	Basic: {
		button: {
			label: 'Button',
			fields: [
				{ handle: 'label', type: 'text', required: true },
				{ handle: 'link', type: 'link', required: true },
				{
					handle: 'variant',
					type: 'select',
					options: [
						{ value: 'primary', label: 'Primary' },
						{ value: 'secondary', label: 'Secondary' },
					],
					default: 'primary',
				},
			],
			slots: {
				leading_icon: { label: 'Leading icon', ...icon },
				trailing_icon: { label: 'Trailing icon', ...icon },
				badge: { label: 'Badge', accepts: ['text'], max: 1 },
			},
			styles: { root: 'Root', label: 'Label' },
		},
		link: {
			label: 'Link',
			fields: [
				{ handle: 'label', type: 'text', required: true },
				{ handle: 'link', type: 'link', required: true },
			],
		},
		link_block: {
			label: 'Link Block',
			fields: [{ handle: 'link', type: 'link', required: true }],
			slots: content,
		},
		divider: { label: 'Divider' },
		spacer: { label: 'Spacer', fields: [{ ...size('height', 'Height, px'), default: 32 }] },
	},
	Media: {
		image: {
			label: 'Image',
			fields: [{ handle: 'image', ...picture, required: true }],
		},
		video: {
			label: 'Video',
			fields: [
				{
					handle: 'url',
					type: 'text',
					label: 'Address of the file',
					format: 'url',
					required: true,
				},
				{ handle: 'poster', ...picture },
			],
		},
		// Drawn in the color of the text around it.
		icon: { label: 'Icon', fields: [svg, alt] },
		svg: { label: 'SVG', fields: [svg, alt] },
	},
	Forms: {
		form: {
			label: 'Form',
			fields: [
				{ handle: 'form', type: 'forms', max: 1, required: true },
				{ handle: 'submit', type: 'text', label: 'Button', default: 'Send' },
				{
					handle: 'success',
					type: 'select',
					options: [
						{ value: 'message', label: 'Show message' },
						{ value: 'page', label: 'Open a page' },
					],
					default: 'message',
					required: true,
				},
				{
					handle: 'message',
					type: 'textarea',
					default: 'Thank you. Your message was sent.',
					conditions: [
						{ action: 'hide', rules: [{ field: 'success', operator: 'equals', value: 'page' }] },
					],
				},
				{
					handle: 'page',
					type: 'link',
					targets: ['page', 'entry'],
					required: true,
					conditions: [
						{ action: 'show', rules: [{ field: 'success', operator: 'equals', value: 'page' }] },
					],
				},
			],
			styles: { root: 'Root', button: 'Button' },
		},
	},
	Shapes: {
		rectangle: { label: 'Rectangle', fields: [...shape] },
		ellipse: { label: 'Ellipse', fields: [...shape] },
	},
};

const LOREM =
	'Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.';
/** What a new element says until the person writes their own: without it there is nothing to see. */
const samples: Record<string, Record<string, unknown>> = {
	heading: { text: 'Heading' },
	paragraph: { text: LOREM },
	text: { text: 'Text' },
	rich_text: {
		content: {
			type: 'doc',
			content: [{ type: 'paragraph', content: [{ type: 'text', text: LOREM }] }],
		},
	},
	list: { items: ['First item', 'Second item', 'Third item'].map((text) => ({ text })) },
	blockquote: { text: LOREM },
	button: { label: 'Button' },
	link: { label: 'Link' },
};
export const samplesOf = (component: string): Record<string, unknown> =>
	structuredClone(own(samples, component) ?? {});
export function isSample({ component, props = {} }: CompositionNode, prop: string): boolean {
	const sample = own(own(samples, component) ?? {}, prop);
	return sample !== undefined && JSON.stringify(sample) === JSON.stringify(own(props, prop));
}
