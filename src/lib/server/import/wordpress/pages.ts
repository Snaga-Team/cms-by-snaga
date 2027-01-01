import type { RichText } from '../../../rich-text.ts';
import { isMenuUrl } from '../../../menu.ts';
import { standInFor } from '../to-rich-text.ts';
import { parseBlocks, type WpBlock } from './blocks.ts';
import {
	contentOf,
	readContent,
	type ContentNote,
	type ContentSource,
	type Stub,
} from './content.ts';

/**
 * An element of the Visual Editor as the import writes it. Its id is unique in the page. A picture
 * has a stand-in until its file is there, the same as in a text.
 */
export interface PageElement {
	id: string;
	component: string;
	props?: Record<string, unknown>;
	slots?: Record<string, PageElement[]>;
}

/** What a page of WordPress becomes in the Visual Editor, and what of it stays behind. */
export interface PageContent {
	elements: PageElement[];
	/** Addresses of the files that the page brings: its pictures, and those inside its texts. */
	images: string[];
	/** Blocks that the CMS cannot show, in their places. */
	stubs: Stub[];
	notes: Set<ContentNote>;
	builders: Set<string>;
}

export interface PageOptions {
	/** The main picture of the page, see `readContent`. */
	featured?: string | undefined;
	/** Name of the entry, for the files that it uploaded. */
	id?: string;
	/** Of the Elementor builder, the value of `_elementor_data`. */
	elementor?: string;
}

const isBlock = (piece: unknown): piece is WpBlock => typeof piece === 'object' && piece !== null;
const attr = (value: unknown) => (typeof value === 'string' && value ? value : undefined);
const unescape = (text: string) =>
	text
		.replaceAll('&quot;', '"')
		.replaceAll('&#039;', "'")
		.replaceAll('&lt;', '<')
		.replaceAll('&gt;', '>')
		.replaceAll('&amp;', '&');
const stripTags = (html: string) =>
	unescape(html.replace(/<[^<>]*>/g, '').replace(/&nbsp;/g, ' '))
		.replace(/\s+/g, ' ')
		.trim();
/** The value of an attribute of the first such tag. */
const attributeOf = (html: string, tag: string, name: string) => {
	const found = new RegExp(`<${tag}\\b[^<>]*\\s${name}=(?:"([^"]*)"|'([^']*)')`, 'i').exec(html);
	return attr(found?.[1] ?? found?.[2]);
};
const captionIn = (html: string) => /<figcaption\b[^<>]*>([\s\S]*?)<\/figcaption>/i.exec(html)?.[1];

/**
 * Turns the blocks of a page into the elements of the Visual Editor, as the table of blocks in the
 * specification says: a run of text becomes one Rich Text, pictures, videos, buttons, columns and
 * groups become their own elements. Anything else stays in the Rich Text as a stub.
 */
export function pageOf(
	text: string,
	source: ContentSource,
	options: PageOptions = {},
): PageContent {
	const out: PageContent = {
		elements: [],
		images: [],
		stubs: [],
		notes: new Set(),
		builders: new Set(),
	};
	let count = 0;
	const idOf = () => `e${++count}`;
	/** The featured picture is shown above the page, so a text that starts with it drops it. */
	let first = true;

	function absorb(read: ReturnType<typeof readContent>) {
		for (const note of read.notes) out.notes.add(note);
		for (const name of read.builders) out.builders.add(name);
		for (const address of read.images) out.images.push(address);
		for (const part of read.parts) if ('stub' in part) out.stubs.push(part.stub);
	}

	/** Rich Text of some HTML, or undefined when there is nothing in it. */
	function richOf(html: string): PageElement | undefined {
		const read = readContent(html, source, { id: options.id });
		absorb(read);
		const content = contentOf(read.parts);
		return content.length > 0 ? textElement(content) : undefined;
	}
	const textElement = (content: RichText['content']): PageElement => ({
		id: idOf(),
		component: 'rich_text',
		props: { content: { type: 'doc', content } },
	});

	/** A picture of the old site, or undefined when it cannot be kept. */
	function pictureOf(address: string | undefined, alt?: string): PageElement | undefined {
		if (!address) return undefined;
		const file = source.files.original(unescape(address));
		if (!('url' in file)) {
			out.notes.add(file.problem === 'foreign' ? 'foreign' : 'images');
			return undefined;
		}
		out.images.push(file.url);
		const words = alt && unescape(alt).trim();
		const image = [{ asset: standInFor(file.url), ...(words && { alt: words }) }];
		return { id: idOf(), component: 'image', props: { image } };
	}

	/** Image block: its picture, then its caption as a text of its own. Undefined: no picture in it. */
	function imageBlock(block: WpBlock): PageElement[] | undefined {
		const html = block.content.filter((piece) => typeof piece === 'string').join('');
		const address =
			attributeOf(html, 'img', 'src') ?? attr(block.attrs.url) ?? attr(block.attrs.src);
		if (!address) return undefined;
		const picture = pictureOf(address, attributeOf(html, 'img', 'alt'));
		const caption = captionIn(html);
		const words = caption ? richOf(`<p>${caption}</p>`) : undefined;
		return [...(picture ? [picture] : []), ...(words ? [words] : [])];
	}

	/** Buttons with a link. A button without one cannot be kept, so the whole block stays as text. */
	function buttonsOf(block: WpBlock): PageElement[] | undefined {
		const buttons = block.content.filter(isBlock).filter(({ name }) => name === 'core/button');
		const made: PageElement[] = [];
		for (const button of buttons) {
			const html = button.content.filter((piece) => typeof piece === 'string').join('');
			const href = /<a\b[^<>]*\shref="([^"]*)"/.exec(html)?.[1];
			const label = stripTags(html);
			const url = href ? unescape(href) : undefined;
			// Text has the same rule: an address that is not safe or not complete is no link.
			if (!url || !label || !isMenuUrl(url)) return undefined;
			made.push({
				id: idOf(),
				component: 'button',
				props: { label, link: [{ url }], variant: 'primary' },
			});
		}
		return made.length > 0 ? made : undefined;
	}

	/** One block that has an element of its own, or undefined: it goes to the text around it. */
	function elementsOfBlock(block: WpBlock): PageElement[] | undefined {
		const inner = block.content.filter(isBlock);
		switch (block.name) {
			case 'core/image':
				return imageBlock(block);
			case 'core/gallery': {
				const pictures = inner.filter(({ name }) => name === 'core/image');
				if (pictures.length === 0) return undefined;
				const children = pictures.flatMap((picture) => imageBlock(picture) ?? []);
				return [{ id: idOf(), component: 'grid', slots: { children } }];
			}
			case 'core/video': {
				// WordPress keeps the address in the HTML, and only the id of the file in the block.
				const html = block.content.filter((piece) => typeof piece === 'string').join('');
				const address = attributeOf(html, 'video', 'src') ?? attributeOf(html, 'source', 'src');
				const url = address && unescape(address);
				if (!url || !/^https?:/i.test(url)) return undefined;
				out.notes.add('videos');
				const caption = captionIn(html);
				const words = caption ? richOf(`<p>${caption}</p>`) : undefined;
				const video = { id: idOf(), component: 'video', props: { url } };
				return [video, ...(words ? [words] : [])];
			}
			case 'core/buttons':
				return buttonsOf(block);
			case 'core/columns': {
				const columns = inner.filter(({ name }) => name === 'core/column');
				if (columns.length === 0) return undefined;
				const children = columns.map((column) => ({
					id: idOf(),
					component: 'column',
					slots: { children: walk(column.content.filter(isBlock)) },
				}));
				return [{ id: idOf(), component: 'row', slots: { children } }];
			}
			case 'core/group':
				return [{ id: idOf(), component: 'container', slots: { children: walk(inner) } }];
			default:
				return undefined;
		}
	}

	/** The elements of a list of blocks. Blocks next to each other with no element of their own share a text. */
	function walk(blocks: readonly WpBlock[]): PageElement[] {
		const sink: PageElement[] = [];
		let run: string[] = [];
		const flush = () => {
			if (run.length === 0) return;
			const read = readContent(run.join('\n'), source, {
				id: options.id,
				featured: first ? options.featured : undefined,
			});
			first = false;
			absorb(read);
			run = [];
			const content = contentOf(read.parts);
			if (content.length > 0) sink.push(textElement(content));
		};
		for (const block of blocks) {
			const made = elementsOfBlock(block);
			if (made) {
				flush();
				sink.push(...made);
			} else run.push(block.source);
		}
		flush();
		return sink;
	}

	/**
	 * The widgets of Elementor, in their order. Undefined when one of them has something that only the
	 * text of the page says: Elementor keeps the words of all widgets there.
	 */
	function elementorOf(data: string): PageElement[] | undefined {
		let tree: unknown;
		try {
			tree = JSON.parse(data);
		} catch {
			return undefined;
		}
		const widgets = widgetsIn(tree);
		const isKnown = widgets.every(
			({ type }) => KNOWN_WIDGETS.has(type) || SILENT_WIDGETS.has(type),
		);
		if (!isKnown && text.trim()) return undefined;
		return widgets.flatMap(({ type, values }) => {
			if (type === 'text-editor') return richOf(String(values.editor ?? '')) ?? [];
			if (type === 'heading') {
				const level = /^h[1-6]$/.exec(String(values.header_size))?.[0] ?? 'h2';
				return richOf(`<${level}>${String(values.title ?? '')}</${level}>`) ?? [];
			}
			if (type === 'image') {
				const image = values.image as { url?: unknown; alt?: unknown } | undefined;
				return pictureOf(attr(image?.url), attr(image?.alt)) ?? [];
			}
			if (type === 'button') {
				const label = stripTags(String(values.text ?? ''));
				const url = attr((values.link as { url?: unknown } | undefined)?.url);
				if (!label) return [];
				if (!url || !isMenuUrl(url)) return richOf(`<p>${String(values.text)}</p>`) ?? [];
				const props = { label, link: [{ url }], variant: 'primary' };
				return { id: idOf(), component: 'button', props };
			}
			return [];
		});
	}

	const built = options.elementor ? elementorOf(options.elementor) : undefined;
	if (options.elementor) {
		out.builders.add('Elementor');
		out.notes.add('builder');
	}
	out.elements = built?.length ? built : walk(parseBlocks(text));
	return { ...out, images: [...new Set(out.images)] };
}

/** Those that become elements. */
const KNOWN_WIDGETS = new Set(['text-editor', 'heading', 'image', 'button']);
/** They only place other things. */
const SILENT_WIDGETS = new Set(['spacer', 'divider', 'menu-anchor']);

function widgetsIn(node: unknown): { type: string; values: Record<string, unknown> }[] {
	if (Array.isArray(node)) return node.flatMap(widgetsIn);
	if (typeof node !== 'object' || node === null) return [];
	const { widgetType, settings, elements } = node as Record<string, unknown>;
	const values = (typeof settings === 'object' && settings ? settings : {}) as Record<
		string,
		unknown
	>;
	return [
		...(typeof widgetType === 'string' ? [{ type: widgetType, values }] : []),
		...widgetsIn(elements),
	];
}
