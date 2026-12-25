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
};
const marks: Record<string, RichTextFeature> = {
	bold: 'bold',
	italic: 'italic',
	strike: 'strike',
	link: 'link',
	code: 'code',
};
const MAX_DEPTH = 20;

const isObject = (value: unknown): value is Record<string, unknown> =>
	typeof value === 'object' && value !== null && !Array.isArray(value);

export const isRichText = (value: unknown): value is RichText =>
	isObject(value) && value.type === 'doc' && Array.isArray(value.content);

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
		const own = node.marks ?? [];
		const inside = node.content ?? [];
		if (!Array.isArray(own) || !Array.isArray(inside)) return false;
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

/** The words alone, for lists, searches and limits. */
export function textOf(value: unknown): string {
	if (!isRichText(value)) return '';
	const visit = (node: RichTextNode): string => {
		if (node.type === 'text') return node.text ?? '';
		if (node.type === 'hardBreak') return '\n';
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

/** Safe HTML for `{@html}`. What is unknown is left out, its text stays. */
export function richTextToHtml(value: unknown): string {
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
