import type { FieldSettings } from './server/blueprints/blueprint-schema.ts';
import {
	ANCHOR,
	CHILDREN,
	COLLECTION_LIST,
	EMPTY_SLOT,
	own,
	SEARCH,
	type CompositionNode,
	type NewElement,
} from './composition.ts';
import { pageTexts, searchTexts } from './list-pages.ts';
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

/** Values that show a component as it is meant to be. */
export interface ExampleConfig {
	label: string;
	/** Properties that are not here have the values of a new component. */
	props?: Record<string, unknown>;
	/** The same for its slots. An empty list leaves a slot empty. */
	slots?: Record<string, NewElement[]>;
}

/**
 * What a developer tells about a component. Its look is a Svelte component of the site, given to
 * `<Composition>` under the same handle.
 */
export interface ComponentConfig {
	label?: string;
	/** What it is for and when to use it. People read it in the section Components. */
	description?: string;
	/** Ready values that people open with one press in the section Components. */
	examples?: ExampleConfig[];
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

/** So many entries stand in one list: each of them is a whole card on the page. */
export const MOST_CARDS = 100;
export const entrySorts = ['newest', 'oldest', 'title', 'title_desc'] as const;
export type EntrySort = (typeof entrySorts)[number];

/** Texts of the links between pages. A translation has its own ones. */
const pageText = (handle: keyof typeof pageTexts, label: string, instructions?: string) =>
	({
		handle,
		type: 'text',
		label,
		...(instructions && { instructions }),
		default: pageTexts[handle],
		conditions: [{ action: 'show', rules: [{ field: 'pages', operator: 'equals', value: true }] }],
	}) satisfies FieldSettings;

const isSearch = { field: 'source', operator: 'equals', value: 'search' } as const;
/** What only a list of a collection has. */
const ofCollection = {
	localizable: false,
	conditions: [{ action: 'hide', rules: [isSearch] }],
} satisfies Partial<FieldSettings>;
const searchText = (handle: keyof typeof searchTexts, label: string, instructions?: string) =>
	({
		handle,
		type: 'text',
		label,
		...(instructions && { instructions }),
		default: searchTexts[handle],
		conditions: [{ action: 'show', rules: [isSearch] }],
	}) satisfies FieldSettings;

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
		// Visitors see nothing of it. The editor draws a line in its place.
		[ANCHOR]: {
			label: 'Anchor',
			fields: [
				{
					handle: 'id',
					type: 'text',
					label: 'ID',
					instructions: 'Links lead here with # and this ID: /pricing#faq. No spaces and no #.',
					pattern: '[^\\s#]+',
					required: true,
				},
			],
		},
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
	Collections: {
		[COLLECTION_LIST]: {
			label: 'Collection List',
			// The same in all languages: a translation shows the entries of its own language.
			fields: [
				{
					handle: 'source',
					type: 'select',
					options: [
						{ value: 'collection', label: 'Collection' },
						{ value: 'search', label: 'Search results' },
					],
					default: 'collection',
					localizable: false,
				},
				{ handle: 'collection', type: 'collection', required: true, ...ofCollection },
				{
					handle: 'terms',
					type: 'collection_terms',
					label: 'With terms',
					instructions: 'Entries with any of these terms. Without terms, all entries.',
					...ofCollection,
				},
				{
					handle: 'skip_current',
					type: 'toggle',
					label: 'Hide the current entry',
					instructions: 'For more entries under an article. The number of entries stays the same.',
					default: false,
					...ofCollection,
				},
				{
					handle: 'sort',
					type: 'select',
					label: 'Order',
					instructions: 'By the first date field of the collection. Without one, by title.',
					options: [
						{ value: 'newest', label: 'Newest first' },
						{ value: 'oldest', label: 'Oldest first' },
						{ value: 'title', label: 'Title, A to Z' },
						{ value: 'title_desc', label: 'Title, Z to A' },
					] satisfies { value: EntrySort; label: string }[],
					default: 'newest',
					...ofCollection,
				},
				{
					handle: 'limit',
					type: 'number',
					label: 'Number of entries',
					instructions: 'With pages, on each of them.',
					integer: true,
					min: 1,
					max: MOST_CARDS,
					default: 6,
					localizable: false,
				},
				{
					handle: 'pages',
					type: 'toggle',
					label: 'Pages',
					instructions: 'Links to the other entries. Only one list on a page can have them.',
					default: false,
					localizable: false,
				},
				pageText('previous', 'Link to the previous page'),
				pageText('next', 'Link to the next page'),
				pageText('page_name', 'Word for a page', 'In the title of the browser tab: Blog — Page 2.'),
				searchText('search_prompt', 'Before a search'),
				searchText(
					'search_empty',
					'Nothing found',
					'Elements in the slot Empty state take the place of this text.',
				),
				searchText('search_preparing', 'Search is not ready'),
				searchText('search_limited', 'Too many searches'),
			],
			slots: {
				[CHILDREN]: { label: 'Item', defaults: [{ component: 'div' }] },
				[EMPTY_SLOT]: { label: 'Empty state' },
			},
			styles: {
				root: 'Root',
				item: 'Item',
				list_pages: 'Pages',
				list_page: 'Page link',
				list_page_current: 'Current page',
			},
		},
		[SEARCH]: {
			label: 'Search',
			fields: [
				{
					handle: 'page',
					type: 'link',
					label: 'Page with results',
					instructions: 'It needs a Collection List with the source Search results.',
					targets: ['page', 'entry'],
					required: true,
					localizable: false,
				},
				{ handle: 'label', type: 'text', label: 'Label', default: 'Search' },
				{ handle: 'button', type: 'text', label: 'Button', default: 'Search' },
			],
			styles: { root: 'Root', label: 'Label', input: 'Field', button: 'Button' },
		},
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
