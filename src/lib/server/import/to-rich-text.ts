import { Marked } from 'marked';
import { type DefaultTreeAdapterTypes, defaultTreeAdapter, parseFragment } from 'parse5';
import { isDeepStrictEqual } from 'node:util';
import { isMenuUrl } from '../../menu.ts';
import {
	imageOf,
	imagesIn,
	isRichText,
	type RichText,
	type RichTextNode,
} from '../../rich-text.ts';
import { isComposition, mapTexts, type CompositionNode } from '../../composition.ts';
import { hashOf } from '../storage/files.ts';

type HtmlNode = DefaultTreeAdapterTypes.ChildNode;
type HtmlElement = DefaultTreeAdapterTypes.Element;
type Mark = NonNullable<RichTextNode['marks']>[number];

/** What formatted text has no place for. How many of each were met. */
export interface Lost {
	images: number;
	tables: number;
	embeds: number;
	scripts: number;
	links: number;
	rules: number;
	/** Elements inside too many others. Their text is gone too. */
	deep: number;
}
export interface Converted {
	value: RichText;
	lost: Lost;
	/** Addresses of the pictures, which have a stand-in for the id of a file until they are there. */
	images: string[];
}
interface Options {
	/** The field takes pictures. */
	images?: boolean;
	/** Another address for a picture, such as the one of its original. Undefined loses the picture. */
	address?: (src: string) => string | undefined;
}

/** An address that the import can download from. */
export function fileAddress(text: string): string | undefined {
	const url = URL.canParse(text) ? new URL(text) : undefined;
	const isGood = url?.protocol === 'https:' && url.hostname.includes('.') && !url.username;
	return isGood ? url.href : undefined;
}

/** Looks like the id of a file, which a picture must have. Nothing has it, so the site shows nothing. */
export const standInFor = (url: string) => hashOf(url).slice(0, 12);

/** Puts files in the place of their stand-ins. The others stay, and can get theirs later. */
function placeImages(value: RichText, assets: ReadonlyMap<string, string>): RichText {
	const visit = (node: RichTextNode): RichTextNode => {
		const asset = assets.get(imageOf(node)?.asset ?? '');
		return {
			...node,
			...(asset && { attrs: { ...node.attrs, asset } }),
			...(node.content && { content: node.content.map(visit) }),
		};
	};
	return { ...value, content: value.content.map(visit) };
}

const marks: Record<string, string> = {
	b: 'bold',
	strong: 'bold',
	i: 'italic',
	em: 'italic',
	cite: 'italic',
	s: 'strike',
	strike: 'strike',
	del: 'strike',
	code: 'code',
	kbd: 'code',
	samp: 'code',
	tt: 'code',
};
const blocks = new Set(
	`address article aside center dd details div dl dt fieldset figcaption figure footer form header
	main nav p section summary`.split(/\s+/),
);
const embeds = new Set(['iframe', 'object', 'embed', 'video', 'audio', 'svg', 'canvas', 'math']);
const scripts = new Set(['script', 'style', 'noscript', 'link', 'meta', 'base']);
const silent = new Set(['template', 'head', 'title', 'input', 'select', 'textarea', 'button']);

/** Rich text nests at most 20 levels, and a list takes two. */
const MOST_NESTED = 14;
/** Each level of the HTML is a call. */
const MOST_DEEP = 200;

interface Place {
	marks: Mark[];
	/** Lists and quotes around it. */
	nested: number;
	deep: number;
}

/** Collects blocks. Text between them becomes paragraphs. */
class Blocks {
	readonly done: RichTextNode[] = [];
	#line: RichTextNode[] = [];

	text(text: string, own: Mark[]) {
		const before = this.#line.at(-1);
		// One space between words, and none at the start of a line.
		const clean =
			!before || before.type === 'hardBreak' || before.text?.endsWith(' ')
				? text.replace(/^ /, '')
				: text;
		if (!clean) return;
		if (before?.type === 'text' && isDeepStrictEqual(before.marks ?? [], own)) before.text += clean;
		else this.#line.push({ type: 'text', text: clean, ...(own.length > 0 && { marks: own }) });
	}
	break() {
		if (this.#line.length > 0) this.#line.push({ type: 'hardBreak' });
	}
	/** Ends the line and gives it. */
	take(): RichTextNode[] {
		const line = this.#line;
		this.#line = [];
		for (let last = line.at(-1); last; last = line.at(-1)) {
			if (last.type === 'text') last.text = last.text!.trimEnd();
			if (last.text) break;
			line.pop();
		}
		return line;
	}
	end() {
		const content = this.take();
		if (content.length > 0) this.done.push({ type: 'paragraph', content });
	}
	add(...nodes: RichTextNode[]) {
		this.end();
		this.done.push(...nodes);
	}
}

const isElement = (node: HtmlNode): node is HtmlElement => defaultTreeAdapter.isElementNode(node);
const attribute = (node: HtmlElement, name: string) =>
	node.attrs.find((one) => one.name === name)?.value;

/**
 * Builds formatted text from the elements that it knows. Nothing is copied: a script, a handler or
 * an attribute has no way into the result. What is lost is counted.
 */
export function fromHtml(html: string, { images = true, address }: Options = {}): Converted {
	const lost: Lost = {
		images: 0,
		tables: 0,
		embeds: 0,
		scripts: 0,
		links: 0,
		rules: 0,
		deep: 0,
	};

	const addresses = new Map<string, string>();
	let placed = 0;
	function image(node: HtmlElement, out: Blocks, caption = '') {
		const own = attribute(node, 'src')?.trim() ?? '';
		const src = address && images ? (address(own) ?? '') : own;
		const url = images ? fileAddress(src.startsWith('//') ? `https:${src}` : src) : undefined;
		if (!url) return void lost.images++;
		const asset = standInFor(url);
		const alt = attribute(node, 'alt')?.trim();
		addresses.set(asset, url);
		placed++;
		out.add({ type: 'image', attrs: { asset, ...(alt && { alt }), ...(caption && { caption }) } });
	}
	/** One picture with words under it. Other figures are just their parts. */
	function figure(node: HtmlElement, out: Blocks): boolean {
		const parts = node.childNodes.filter(isElement);
		const caption = parts.find(({ tagName }) => tagName === 'figcaption');
		const [first, ...others] = parts.filter((part) => part !== caption);
		// The picture can be a link to itself.
		const linked = first?.tagName === 'a' ? first.childNodes.filter(isElement) : [];
		const picture = linked.length === 1 ? linked[0] : first;
		if (others.length > 0 || picture?.tagName !== 'img') return false;
		image(picture, out, caption && plain(caption.childNodes, 0).replace(/\s+/g, ' ').trim());
		return true;
	}

	function inside(parent: { childNodes: HtmlNode[] }, place: Place): RichTextNode[] {
		const out = new Blocks();
		walk(parent.childNodes, out, place);
		out.end();
		return out.done;
	}

	/** Only text and marks: for a heading or a cell. */
	function line(parent: { childNodes: HtmlNode[] }, place: Place): RichTextNode[] {
		return inside(parent, place).flatMap((block, index) => {
			const flat = (node: RichTextNode): RichTextNode[] =>
				node.type === 'text' || node.type === 'hardBreak'
					? [node]
					: (node.content ?? []).flatMap(flat);
			return [...(index > 0 ? [{ type: 'text', text: ' ' }] : []), ...flat(block)];
		});
	}

	function plain(nodes: HtmlNode[], deep: number): string {
		if (deep > MOST_DEEP) {
			lost.deep++;
			return '';
		}
		return nodes
			.map((node) => {
				if (defaultTreeAdapter.isTextNode(node)) return node.value;
				if (!isElement(node)) return '';
				return node.tagName === 'br' ? '\n' : plain(node.childNodes, deep + 1);
			})
			.join('');
	}

	function items(list: HtmlElement, place: Place): RichTextNode[] {
		const found: RichTextNode[] = [];
		const loose = new Blocks();
		const settle = () => {
			loose.end();
			const nodes = loose.done.splice(0);
			if (nodes.length === 0) return;
			// Old pages put a list right into a list: it belongs to the item before it.
			const last = found.at(-1);
			if (last) last.content!.push(...nodes);
			else found.push(item(nodes));
		};
		for (const child of list.childNodes) {
			if (isElement(child) && child.tagName === 'li') {
				settle();
				found.push(item(inside(child, place)));
			} else walk([child], loose, place);
		}
		settle();
		return found.filter(({ content }) => content!.length > 1 || content![0]!.content);
	}
	const item = (content: RichTextNode[]): RichTextNode => ({
		type: 'listItem',
		content: content[0]?.type === 'paragraph' ? content : [{ type: 'paragraph' }, ...content],
	});

	function table(node: HtmlElement, out: Blocks, place: Place) {
		lost.tables++;
		const visit = (nodes: HtmlNode[], deep: number) => {
			if (deep > MOST_DEEP) return void lost.deep++;
			for (const child of nodes) {
				if (!isElement(child)) continue;
				if (child.tagName !== 'tr') {
					if (child.tagName === 'caption') out.add(...inside(child, { ...place, deep }));
					else visit(child.childNodes, deep + 1);
					continue;
				}
				const cells = child.childNodes
					.filter(isElement)
					.map((cell) => line(cell, { ...place, deep: deep + 1 }))
					.filter((cell) => cell.length > 0);
				const content = cells.flatMap((cell, index) =>
					index > 0 ? [{ type: 'text', text: ' | ' }, ...cell] : cell,
				);
				if (content.length > 0) out.add({ type: 'paragraph', content });
			}
		};
		visit(node.childNodes, place.deep + 1);
	}

	function element(node: HtmlElement, out: Blocks, place: Place) {
		const { tagName } = node;
		if (scripts.has(tagName)) return void lost.scripts++;
		if (embeds.has(tagName)) return void lost.embeds++;
		if (silent.has(tagName)) return;
		if (tagName === 'img') return image(node, out);
		if (tagName === 'figure' && figure(node, out)) return;
		if (tagName === 'br') return out.break();
		if (tagName === 'hr') {
			lost.rules++;
			return out.end();
		}
		if (tagName === 'table') return table(node, out, place);
		if (/^h[1-6]$/.test(tagName)) {
			const content = line(node, place);
			// The title of the page is the first level, so the text starts with the second.
			const level = Math.min(Math.max(Number(tagName[1]), 2), 4);
			return content.length > 0
				? out.add({ type: 'heading', attrs: { level }, content })
				: out.end();
		}
		if (tagName === 'pre') {
			const text = plain(node.childNodes, place.deep).replace(/\n$/, '');
			return text ? out.add({ type: 'codeBlock', content: [{ type: 'text', text }] }) : out.end();
		}
		const isList = tagName === 'ul' || tagName === 'ol' || tagName === 'menu';
		if ((isList || tagName === 'blockquote') && place.nested < MOST_NESTED) {
			const within = { ...place, nested: place.nested + (isList ? 2 : 1) };
			const content = isList ? items(node, within) : inside(node, within);
			if (content.length === 0) return out.end();
			const type = tagName === 'ol' ? 'orderedList' : isList ? 'bulletList' : 'blockquote';
			return out.add({ type, content });
		}
		if (blocks.has(tagName) || isList || tagName === 'blockquote' || tagName === 'li') {
			out.end();
			walk(node.childNodes, out, place);
			return out.end();
		}
		walk(node.childNodes, out, { ...place, marks: withMark(node, place.marks) });
	}

	function withMark(node: HtmlElement, own: Mark[]): Mark[] {
		if (node.tagName === 'a') {
			const href = attribute(node, 'href')?.trim();
			// An anchor without an address marks a place.
			if (!href) return own;
			if (!isMenuUrl(href)) {
				lost.links++;
				return own;
			}
			return [...own.filter(({ type }) => type !== 'link' && type !== 'code'), link(href)];
		}
		const type = Object.hasOwn(marks, node.tagName) ? marks[node.tagName] : undefined;
		if (!type || own.some((mark) => mark.type === type)) return own;
		// Code goes with no other mark. The address of a link matters more.
		if (type === 'code') return own.some((mark) => mark.type === 'link') ? own : [{ type }];
		return own.some((mark) => mark.type === 'code') ? own : [...own, { type }];
	}
	const link = (href: string): Mark => ({ type: 'link', attrs: { href } });

	function walk(nodes: HtmlNode[], out: Blocks, place: Place) {
		if (place.deep > MOST_DEEP) return void lost.deep++;
		const next = { ...place, deep: place.deep + 1 };
		for (const node of nodes) {
			if (defaultTreeAdapter.isTextNode(node)) {
				out.text(node.value.replace(/[ \t\r\n\f]+/g, ' '), place.marks);
			} else if (isElement(node)) element(node, out, next);
		}
	}

	const content = inside(parseFragment(html), { marks: [], nested: 0, deep: 0 });
	const value: RichText = { type: 'doc', content };
	// A heading and a cell keep only words.
	const kept = imagesIn(value).map(({ asset }) => asset);
	lost.images += placed - kept.length;
	return { value, lost, images: [...new Set(kept)].map((asset) => addresses.get(asset)!) };
}

const markdown = new Marked({ async: false, gfm: true });

/** HTML in the text goes through the same cleaning. */
export const fromMarkdown = (text: string, options?: Options): Converted =>
	fromHtml(markdown.parse(text, { async: false }), options);

/** The value of a field for files, or of a text, with the files that came for it. */
export function withFiles(value: unknown, found: { url: string; asset: string }[]): unknown {
	const assets = new Map(found.map(({ url, asset }) => [standInFor(url), asset]));
	if (isRichText(value)) return placeImages(value, assets);
	if (isComposition(value)) {
		return placePictures(
			mapTexts(value, (text) => placeImages(text, assets)) as typeof value,
			assets,
		);
	}
	return [...((value as object[] | undefined) ?? []), ...found.map(({ asset }) => ({ asset }))];
}
/** The same for the elements that show a picture, at any depth. */
const placePictures = (
	nodes: readonly CompositionNode[],
	assets: ReadonlyMap<string, string>,
): CompositionNode[] =>
	nodes.map((node) => {
		const image = node.props?.image;
		return {
			...node,
			...(Array.isArray(image) && {
				props: {
					...node.props,
					image: image.map((use) => {
						const asset = assets.get(use?.asset);
						return asset ? { ...use, asset } : use;
					}),
				},
			}),
			...(node.slots && {
				slots: Object.fromEntries(
					Object.entries(node.slots).map(([name, inside]) => [name, placePictures(inside, assets)]),
				),
			}),
		};
	});
/** Fields that hold a whole text. Its pictures can come later, and it is there without them. */
export const isText = (type: string) => type === 'rich_text' || type === 'visual_editor';

const count = (amount: number, noun: string) => `${amount} ${noun}${amount === 1 ? '' : 's'}`;

/** What the person has to know about each kind. */
export function describeLost(lost: Lost): { message: string; fix: string }[] {
	const { images, tables, embeds, scripts, links, rules, deep } = lost;
	return [
		images > 0 && {
			message: `${count(images, 'image')} inside the text will not be imported`,
			fix: 'An image needs a full address that starts with https://, a place outside headings and tables, and a field that allows images.',
		},
		tables > 0 && {
			message: `${count(tables, 'table')} will become plain lines`,
			fix: 'Formatted text has no tables. The cells stay as text with | between them.',
		},
		embeds > 0 && {
			message: `${count(embeds, 'embedded part')} such as a video will not be imported`,
			fix: 'Add a link to it instead.',
		},
		scripts > 0 && {
			message: `${count(scripts, 'script or style')} will be removed`,
			fix: 'Code from the text never gets on the site.',
		},
		links > 0 && {
			message: `${count(links, 'link')} will become plain text`,
			fix: 'A link starts with https://, /, #, mailto: or tel:.',
		},
		rules > 0 && {
			message: `${count(rules, 'divider line')} will be removed`,
			fix: 'Formatted text has no divider lines.',
		},
		deep > 0 && {
			message: 'A part of the text will be lost: its elements are nested too deeply',
			fix: 'Simplify the HTML of the text.',
		},
	].filter((one) => one !== false);
}
