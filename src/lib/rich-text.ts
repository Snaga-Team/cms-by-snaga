import { assetIdPattern } from './asset-types.ts';
import { isMenuUrl } from './menu.ts';

/** What a field of type `rich_text` can allow. Paragraphs and line breaks are always there. */
export const richTextFeatures = [
	'heading',
	'bold',
	'italic',
	'strike',
	'link',
	'bullet_list',
	'ordered_list',
	'quote',
	'code',
	'image',
] as const;
export type RichTextFeature = (typeof richTextFeatures)[number];
export const HEADING_LEVELS = [2, 3, 4] as const;

interface RichTextMark {
	type: string;
	attrs?: Record<string, unknown> | undefined;
}
export interface RichTextNode {
	type: string;
	text?: string | undefined;
	attrs?: Record<string, unknown> | undefined;
	marks?: RichTextMark[] | undefined;
	content?: RichTextNode[] | undefined;
}
/**
 * The value of a field: a tree of known nodes, not HTML. A page is made from it here, so a file or
 * a request cannot bring code to the site.
 */
export interface RichText {
	type: 'doc';
	content: RichTextNode[];
}

/** The feature that a node or a mark needs. `null`: always allowed. */
const nodes: Record<string, RichTextFeature | null> = {
	paragraph: null,
	text: null,
	hardBreak: null,
	heading: 'heading',
	bulletList: 'bullet_list',
	orderedList: 'ordered_list',
	listItem: null,
	blockquote: 'quote',
	codeBlock: 'code',
	image: 'image',
	// A block of an import that the CMS cannot show. Nothing with one is published.
	stub: null,
};
const marks: Record<string, RichTextFeature> = {
	bold: 'bold',
	italic: 'italic',
	strike: 'strike',
	link: 'link',
	code: 'code',
};
/** They hold only text, so a picture stands between them. */
const lines = new Set(['paragraph', 'heading', 'codeBlock']);
const MAX_DEPTH = 20;

/** A picture between paragraphs: a block of type `image` with these attributes. */
export interface RichTextImage {
	/** Id of a file in Assets. */
	asset: string;
	/** Only for this place. Without it the file has a text of its own. */
	alt?: string;
	caption?: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export const isRichText = (value: unknown): value is RichText =>
	isObject(value) && value.type === 'doc' && Array.isArray(value.content);

/** Undefined for another node and for a broken one. */
export function imageOf({ type, attrs }: RichTextNode): RichTextImage | undefined {
	if (type !== 'image' || !isObject(attrs)) return undefined;
	const { asset, alt, caption } = attrs;
	const isText = (value: unknown) =>
		value === undefined || value === null || typeof value === 'string';
	if (typeof asset !== 'string' || !assetIdPattern.test(asset)) return undefined;
	if (!isText(alt) || !isText(caption)) return undefined;
	return {
		asset,
		...(alt ? { alt: alt as string } : {}),
		...(caption ? { caption: caption as string } : {}),
	};
}

/** Pictures in the text, in their order. */
export function imagesIn(value: unknown): RichTextImage[] {
	const visit = (node: RichTextNode): RichTextImage[] =>
		isObject(node)
			? [
					imageOf(node) ?? [],
					(Array.isArray(node.content) ? node.content : []).flatMap(visit),
				].flat()
			: [];
	return isRichText(value) ? value.content.flatMap(visit) : [];
}

/** A block of an old site that did not move: its name and its source, to show and to remove. */
export interface RichTextStub {
	name: string;
	source: string;
}

/** Undefined for another node and for a broken one. */
export function stubOf({ type, attrs }: RichTextNode): RichTextStub | undefined {
	if (type !== 'stub' || !isObject(attrs)) return undefined;
	const { name, source } = attrs;
	if (typeof name !== 'string' || typeof source !== 'string') return undefined;
	return { name, source };
}

/** Stubs in the text, in their order. */
export function stubsIn(value: unknown): RichTextStub[] {
	const visit = (node: RichTextNode): RichTextStub[] =>
		isObject(node)
			? [
					stubOf(node as RichTextNode) ?? [],
					(Array.isArray(node.content) ? node.content : []).flatMap(visit),
				].flat()
			: [];
	return isRichText(value) ? value.content.flatMap(visit) : [];
}

/** Neither words, pictures nor stubs. */
export const isBlankText = (value: RichText) =>
	textOf(value) === '' && imagesIn(value).length === 0 && stubsIn(value).length === 0;

/** Why the value cannot be stored. Undefined when it is well formed. */
export function richTextProblem(value: unknown): string | undefined {
	if (!isRichText(value)) return 'must be formatted text';
	const check = (node: unknown, depth: number): boolean => {
		if (!isObject(node) || typeof node.type !== 'string' || !Object.hasOwn(nodes, node.type)) {
			return false;
		}
		if (depth > MAX_DEPTH) return false;
		if (node.type === 'text' && typeof node.text !== 'string') return false;
		const level = isObject(node.attrs) ? node.attrs.level : undefined;
		if (node.type === 'heading' && !HEADING_LEVELS.some((known) => known === level)) return false;
		if (node.type === 'image' && (!imageOf(node as unknown as RichTextNode) || node.content)) {
			return false;
		}
		if (node.type === 'stub' && (!stubOf(node as unknown as RichTextNode) || node.content)) {
			return false;
		}
		const own = node.marks ?? [];
		const inside = node.content ?? [];
		if (!Array.isArray(own) || !Array.isArray(inside)) return false;
		if (lines.has(node.type) && inside.some((child) => child?.type === 'image')) return false;
		return (
			own.every((mark) => {
				if (!isObject(mark) || typeof mark.type !== 'string') return false;
				if (!Object.hasOwn(marks, mark.type)) return false;
				const href = isObject(mark.attrs) ? mark.attrs.href : undefined;
				return mark.type !== 'link' || (typeof href === 'string' && isMenuUrl(href));
			}) && inside.every((child) => check(child, depth + 1))
		);
	};
	return value.content.every((node) => check(node, 0))
		? undefined
		: 'has formatting that this version does not know';
}

/** Features in the text that are not in `allowed`. */
export function extraFeatures(value: RichText, allowed: readonly RichTextFeature[]) {
	const found = new Set<RichTextFeature>();
	const visit = (node: RichTextNode) => {
		const own = nodes[node.type];
		if (own) found.add(own);
		for (const { type } of node.marks ?? []) if (marks[type]) found.add(marks[type]);
		node.content?.forEach(visit);
	};
	value.content.forEach(visit);
	return [...found].filter((feature) => !allowed.includes(feature));
}

/** The words alone, for lists, searches and limits. Of a picture it is the caption. */
export function textOf(
	value: unknown,
	wordsOf: (image: RichTextImage) => string = ({ caption = '' }) => caption,
): string {
	if (!isRichText(value)) return '';
	const visit = (node: RichTextNode): string => {
		if (node.type === 'text') return node.text ?? '';
		if (node.type === 'hardBreak') return '\n';
		const image = imageOf(node);
		if (image) return wordsOf(image);
		const inside = (node.content ?? []).map(visit);
		return inside.join(node.content?.some(({ type }) => type === 'text') ? '' : '\n');
	};
	return value.content.map(visit).join('\n').trim();
}

/** Not one of a list or a quote. */
export function firstParagraph(value: unknown): string {
	if (!isRichText(value)) return '';
	const paragraphs = value.content.filter(({ type }) => type === 'paragraph');
	return paragraphs.map((node) => textOf({ ...value, content: [node] })).find(Boolean) ?? '';
}

const escape = (text: string) =>
	text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;');

const tags: Record<string, string> = {
	paragraph: 'p',
	bulletList: 'ul',
	orderedList: 'ol',
	listItem: 'li',
	blockquote: 'blockquote',
	bold: 'strong',
	italic: 'em',
	strike: 's',
	code: 'code',
};

/** Attributes of `<img>`. */
export type ShownImage = Record<'src' | 'srcset' | 'alt', string> &
	Record<'width' | 'height', number>;
/** Undefined for a file that is gone: the site leaves it out. */
export type ShowImage = (image: RichTextImage) => ShownImage | undefined;

/** The place on the page is not known here, so the browser measures it, and no rule of the site is needed. */
function imageHtml(image: RichTextImage, show: ShowImage | undefined): string {
	const shown = show?.(image);
	if (!shown) return '';
	const { src, srcset, width, height, alt } = shown;
	const attributes = Object.entries({
		src,
		srcset,
		sizes: 'auto, 100vw',
		width,
		height,
		alt,
		loading: 'lazy',
		decoding: 'async',
		style: 'max-width: 100%; height: auto',
	}).map(([name, value]) => `${name}="${escape(String(value))}"`);
	const caption = image.caption ? `<figcaption>${escape(image.caption)}</figcaption>` : '';
	return `<figure><img ${attributes.join(' ')}>${caption}</figure>`;
}

/** Colors come from the text around it: the site has its own. */
const STUB_STYLE = 'border: 1px dashed; padding: 0.75em 1em; opacity: 0.75';

/**
 * Safe HTML for `{@html}`. What is unknown is left out, its text stays. `showStubs` is only for
 * people who prepare the entry: they see where a block of the old site did not move.
 */
export function richTextToHtml(
	value: unknown,
	show?: ShowImage,
	{ showStubs = false } = {},
): string {
	if (!isRichText(value)) return '';
	const wrap = (tag: string | undefined, inside: string) =>
		tag ? `<${tag}>${inside}</${tag}>` : inside;
	const visit = (node: RichTextNode): string => {
		if (!isObject(node)) return '';
		if (node.type === 'text') {
			return (Array.isArray(node.marks) ? node.marks : []).reduce(
				(inside, mark) => {
					if (mark.type !== 'link') return wrap(tags[mark.type], inside);
					const href = mark.attrs?.href;
					return typeof href === 'string' && isMenuUrl(href)
						? `<a href="${escape(href)}">${inside}</a>`
						: inside;
				},
				escape(String(node.text ?? '')),
			);
		}
		if (node.type === 'hardBreak') return '<br>';
		const image = imageOf(node);
		if (image) return imageHtml(image, show);
		// Nothing of it goes to the site: such an entry is not published.
		if (node.type === 'stub') {
			const name = escape(String(node.attrs?.name ?? ''));
			return showStubs ? `<div style="${STUB_STYLE}">Not transferred: ${name}</div>` : '';
		}
		const inside = (Array.isArray(node.content) ? node.content : []).map(visit).join('');
		if (node.type === 'codeBlock') return `<pre><code>${inside}</code></pre>`;
		if (node.type === 'heading') {
			const level = HEADING_LEVELS.find((known) => known === node.attrs?.level) ?? 2;
			return wrap(`h${level}`, inside);
		}
		return wrap(tags[node.type], inside);
	};
	return value.content.map(visit).join('');
}
