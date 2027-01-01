import Anchor from '@lucide/svelte/icons/anchor';
import AppWindow from '@lucide/svelte/icons/app-window';
import Blocks from '@lucide/svelte/icons/blocks';
import Box from '@lucide/svelte/icons/box';
import Check from '@lucide/svelte/icons/check';
import Circle from '@lucide/svelte/icons/circle';
import CircleAlert from '@lucide/svelte/icons/circle-exclamation-point';
import ClipboardList from '@lucide/svelte/icons/clipboard-list';
import Clock from '@lucide/svelte/icons/clock';
import CodeXml from '@lucide/svelte/icons/code-xml';
import Columns3 from '@lucide/svelte/icons/columns-3';
import Frame from '@lucide/svelte/icons/frame';
import Grid2x2 from '@lucide/svelte/icons/grid-2x2';
import Heading from '@lucide/svelte/icons/letter-h';
import Image from '@lucide/svelte/icons/image';
import Link from '@lucide/svelte/icons/link';
import List from '@lucide/svelte/icons/list';
import LayoutList from '@lucide/svelte/icons/layout-list';
import Lock from '@lucide/svelte/icons/lock';
import Minus from '@lucide/svelte/icons/minus';
import MoveVertical from '@lucide/svelte/icons/move-vertical';
import Pilcrow from '@lucide/svelte/icons/pilcrow';
import Quote from '@lucide/svelte/icons/quote';
import Rows3 from '@lucide/svelte/icons/rows-3';
import Search from '@lucide/svelte/icons/search';
import Shapes from '@lucide/svelte/icons/shapes';
import Square from '@lucide/svelte/icons/square';
import SquareMousePointer from '@lucide/svelte/icons/square-mouse-pointer';
import SquarePlay from '@lucide/svelte/icons/square-play';
import Text from '@lucide/svelte/icons/text-align-start';
import Type from '@lucide/svelte/icons/type';
import {
	ANCHOR,
	COLLECTION_LIST,
	SEARCH,
	elementAt,
	isComposition,
	labelOfNode,
	own,
	partsOf,
	SHARED,
	type ComponentInfo,
	type Components,
	type CompositionNode,
	type LocalElement,
	PAGE_BODY,
	PAGE_BODY_ID,
	pageBodyIn,
	withPageBody,
	itemName,
} from '../../composition.ts';
import { showValue, type Names } from '../../merge.ts';
import { isEmpty } from '../../is-empty.ts';
import { ownElements, type PropState } from '../../translated-page.ts';
import { bindingsOf, cardAround, emptyAround, type Source } from '../../bindings.ts';
import { labelFrom } from '../../blueprint-draft.ts';
import type { Field } from '../../server/blueprints/blueprint-schema.ts';
import type { DraftForm } from '../content/draft-form.svelte.ts';

export type EditorField = Extract<Field, { type: 'visual_editor' }>;

const icons: Record<string, typeof Box> = {
	section: Frame,
	container: Square,
	div: Square,
	// As the elements inside stand: side by side, and one under another.
	row: Columns3,
	column: Rows3,
	grid: Grid2x2,
	heading: Heading,
	paragraph: Pilcrow,
	text: Type,
	rich_text: Text,
	list: List,
	blockquote: Quote,
	button: SquareMousePointer,
	link: Link,
	link_block: Link,
	divider: Minus,
	spacer: MoveVertical,
	[ANCHOR]: Anchor,
	image: Image,
	video: SquarePlay,
	icon: Shapes,
	svg: CodeXml,
	rectangle: Square,
	ellipse: Circle,
	form: ClipboardList,
	[COLLECTION_LIST]: LayoutList,
	[SEARCH]: Search,
	[SHARED]: Blocks,
	[PAGE_BODY]: AppWindow,
};
export interface ElementLook {
	icon: typeof Box;
	/** Code of SVG, stronger than the icon. */
	svg?: string | undefined;
}
/** Components of the site look the same, unless their description has an icon. */
export const iconOf = (component: string) => own(icons, component) ?? Box;
export const lookOf = (components: Components, component: string): ElementLook => ({
	icon: iconOf(component),
	svg: own(components, component)?.icon,
});

/** What a translation says about a value, the most urgent first. */
const translationStates: readonly { state: PropState; label: string; icon: typeof Box }[] = [
	{ state: 'outdated', label: 'Outdated', icon: Clock },
	{ state: 'missing', label: 'Missing', icon: CircleAlert },
	{ state: 'translated', label: 'Translated', icon: Check },
	{ state: 'inherited', label: 'Inherited', icon: Link },
	{ state: 'origin', label: 'Origin only', icon: Lock },
];
/** Of the whole element: what its most urgent value is. */
export const translationOf = (form: DraftForm, path: string) => {
	const states = form.translated.get(path)?.map(({ state }) => state) ?? [];
	return translationStates.find(({ state }) => states.includes(state));
};

/** For a list, where the names people gave are not at hand. */
export const plainNameOf = (source: Source): string =>
	'file' in source
		? 'a file'
		: 'entry' in source
			? labelFrom(source.entry)
			: 'item' in source
				? itemName(source.item)
				: `${labelFrom(source.global)} / ${labelFrom(source.field)}`;

/** What tells the element from others of its kind: its first text. */
export function summaryOf(
	field: EditorField,
	{ component, props = {}, bind }: CompositionNode,
	names: Names,
): string {
	// Its name already says which section it is.
	if (component === SHARED) return props.variant ? labelFrom(String(props.variant)) : '';
	const fields = own(field.components, component)?.fields ?? [];
	const bound = bindingsOf({ bind });
	const first = fields.find(({ handle }) => bound[handle] || !isEmpty(props[handle]));
	const source = first && bound[first.handle];
	if (source) return `Uses ${plainNameOf(source)}`;
	return first ? showValue(props[first.handle], names).replaceAll('\n', ' ') : '';
}

/** Fields with a page of elements that the form shows now. */
export const editorsOf = (form: DraftForm): EditorField[] =>
	form.fields.filter(
		(field): field is EditorField =>
			field.type === 'visual_editor' && !form.states.get(field.handle)?.hidden,
	);
/** As the site shows them: an empty translation has the elements of the origin. */
export const nodesOf = (form: DraftForm, field: EditorField): CompositionNode[] => {
	const value = form.shown[field.handle];
	return isComposition(value) ? value : [];
};

/**
 * What stands for `<body>`, also while it has no styles. Undefined for a shared section, and for a
 * second field with elements: a page has one body.
 */
export const pageBodyOf = (form: DraftForm, field: EditorField): CompositionNode | undefined =>
	own(field.components, PAGE_BODY) && editorsOf(form)[0]?.handle === field.handle
		? pageBodyIn(withPageBody(nodesOf(form, field)))
		: undefined;

export interface ChosenElement {
	/** `editor.hero`. */
	path: string;
	field: EditorField;
	node: CompositionNode;
	label: string;
	/** Undefined: the component is gone. */
	info: ComponentInfo | undefined;
	/** The outermost first. */
	parents: { path: string; label: string; component: string }[];
	/** The Collection List around it, if there is one. */
	card: ReturnType<typeof cardAround>;
	/** Path of the Collection List whose Empty slot it is in. */
	emptyOf: string | undefined;
	/** Belongs to the origin language, so it cannot be edited here. */
	isInherited: boolean;
	/** The page has the layout of the origin: what this language says itself, and what is under it. */
	follows: { own: LocalElement | undefined; original: CompositionNode | undefined } | undefined;
}
/** The element that `editor.hero` or `editor.hero.text` is about. */
export function elementOf(form: DraftForm, path: string | undefined): ChosenElement | undefined {
	if (path === undefined) return undefined;
	const { field: handle, id } = partsOf(path);
	const field = editorsOf(form).find((one) => one.handle === handle);
	const page = field && pageBodyOf(form, field);
	const found =
		field &&
		(elementAt(form.shown[handle], id) ??
			(id === PAGE_BODY_ID && page ? { node: page, parents: [] } : undefined));
	if (!found) return undefined;
	const parents = page && found.node.id !== page.id ? [page, ...found.parents] : found.parents;
	const label = (node: CompositionNode) => labelOfNode(field.components, node);
	const emptyList = emptyAround(found.node, parents);
	return {
		path: `${handle}.${found.node.id}`,
		field,
		node: found.node,
		label: label(found.node),
		info: own(field.components, found.node.component),
		parents: parents.map((node) => ({
			path: `${handle}.${node.id}`,
			label: label(node),
			component: node.component,
		})),
		card: cardAround(found.node, parents),
		emptyOf: emptyList && `${handle}.${emptyList.id}`,
		isInherited: form.isLocked(field),
		follows: form.follows(handle)
			? {
					own: own(ownElements(form.values[handle]), found.node.id),
					original: elementAt(form.origin?.[handle], found.node.id)?.node,
				}
			: undefined,
	};
}
