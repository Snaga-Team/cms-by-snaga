import {
	AppWindow,
	Blocks,
	Box,
	Check,
	Circle,
	CircleAlert,
	ClipboardList,
	Clock,
	CodeXml,
	Columns3,
	Frame,
	Grid2x2,
	Heading,
	Image,
	Link,
	List,
	Lock,
	Minus,
	MoveVertical,
	Pilcrow,
	Quote,
	Rows3,
	Shapes,
	Square,
	SquareMousePointer,
	SquarePlay,
	Text,
	Type,
} from '@lucide/svelte';
import {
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
} from '../../composition.ts';
import { showValue, type Names } from '../../merge.ts';
import { isEmpty } from '../../is-empty.ts';
import { ownElements, type PropState } from '../../translated-page.ts';
import { bindingsOf, type Source } from '../../bindings.ts';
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
	image: Image,
	video: SquarePlay,
	icon: Shapes,
	svg: CodeXml,
	rectangle: Square,
	ellipse: Circle,
	form: ClipboardList,
	[SHARED]: Blocks,
	[PAGE_BODY]: AppWindow,
};
export interface ElementLook {
	icon: typeof Box;
	/** Code of SVG, stronger than the icon. */
	svg?: string | undefined;
}
/** Components of the site look the same, unless their description has an icon. */
export const lookOf = (components: Components, component: string): ElementLook => ({
	icon: own(icons, component) ?? Box,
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
		isInherited: form.isLocked(field),
		follows: form.follows(handle)
			? {
					own: own(ownElements(form.values[handle]), found.node.id),
					original: elementAt(form.origin?.[handle], found.node.id)?.node,
				}
			: undefined,
	};
}
