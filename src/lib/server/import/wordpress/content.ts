import { imageOf, type RichText, type RichTextNode } from '../../../rich-text.ts';
import { fromHtml, standInFor, type Lost } from '../to-rich-text.ts';
import { parseBlocks, type WpBlock } from './blocks.ts';
import type { OldFiles } from './old-files.ts';
import { builderOf } from './builders.ts';
import { splitShortcodes, type Shortcode } from './shortcodes.ts';

/** What stays in the place of something that the CMS cannot show. */
export interface Stub {
	kind: 'block' | 'shortcode';
	name: string;
	source: string;
}
export type ContentPart = { text: RichText } | { stub: Stub };
/** The parts as the nodes of formatted text: a stub is a node of its own, in its place. */
export const contentOf = (parts: readonly ContentPart[]): RichTextNode[] =>
	parts.flatMap((part) =>
		'text' in part
			? part.text.content
			: [{ type: 'stub', attrs: { name: part.stub.name, source: part.stub.source } }],
	);
/** What a person has to know about a text. */
export type ContentNote =
	| Exclude<keyof Lost, 'images'>
	| 'layout'
	| 'builder'
	| 'media'
	| 'videos'
	| 'foreign'
	| 'images'
	| 'gone';
export interface OldContent {
	parts: ContentPart[];
	notes: Set<ContentNote>;
	/** Constructors whose layout is in the text, such as “Divi”. */
	builders: Set<string>;
	/** Addresses of the originals. */
	images: string[];
}
export interface ContentSource {
	files: OldFiles;
	/** Text of a block that is used in many entries, by its id. */
	reusable: (id: string) => string | undefined;
}

/** Their HTML says everything. */
const plain = new Set(
	`paragraph heading list list-item quote pullquote code preformatted verse image gallery media-text
	cover buttons button html separator table details missing file`
		.split(/\s+/)
		.map((name) => `core/${name}`),
);
const layouts = new Set(['core/columns', 'core/column', 'core/group', 'core/text-columns']);
/** They only place other things. */
const silent = new Set(['core/spacer', 'core/more', 'core/nextpage']);
/** Inside each other. A block can contain itself by mistake. */
const MOST_REUSED = 5;

const escape = (text: string) =>
	text.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
const linkTo = (url: string) => `<p><a href="${escape(url)}">${escape(url)}</a></p>`;
const pictureOf = (url: string) => `<figure><img src="${escape(url)}"></figure>`;
const captionIn = (html: string) => /<figcaption\b[^<>]*>([\s\S]*?)<\/figcaption>/i.exec(html)?.[1];

const around =
	'address|article|aside|blockquote|center|dd|details|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|pre|section|summary|table|tbody|td|tfoot|th|thead|tr|ul';
const blockStart = new RegExp(`<(?:${around})\\b[^<>]*>`, 'gi');
const blockEnd = new RegExp(`</(?:${around})>`, 'gi');
const startsWithBlock = new RegExp(`^</?(?:${around})\\b`, 'i');

/** The old editor keeps paragraphs as empty lines, and WordPress makes them when it shows the page. */
export function addParagraphs(text: string): string {
	return text
		.replace(/\r\n?/g, '\n')
		.split(/(<pre\b[\s\S]*?<\/pre>)/i)
		.map((piece, index) => {
			if (index % 2 === 1) return piece;
			return piece
				.replace(/<[^<>]*>/g, (tag) => tag.replaceAll('\n', ' '))
				.replace(blockStart, '\n\n$&')
				.replace(blockEnd, '$&\n\n')
				.split(/\n\s*\n/)
				.map((part) => part.trim())
				.filter(Boolean)
				.map((part) =>
					startsWithBlock.test(part)
						? part
						: `<p>${part.replace(/(?:<br\s*\/?>)?[ \t]*\n/gi, '<br>')}</p>`,
				)
				.join('\n');
		})
		.join('');
}

/**
 * Turns the text of an entry into formatted text. What cannot be shown stays as a stub in its
 * place. `featured` is the main picture of the entry: a text that starts with it would show it twice.
 */
export function readContent(
	text: string,
	{ files, reusable }: ContentSource,
	{ id = '', featured }: { id?: string; featured?: string | undefined } = {},
): OldContent {
	const notes = new Set<ContentNote>();
	const builders = new Set<string>();
	/** HTML that is not finished, and stubs between it. */
	const pieces: (string | Stub)[] = [];
	const put = (piece: string | Stub) => {
		const last = pieces.at(-1);
		if (typeof piece === 'string' && typeof last === 'string') {
			pieces[pieces.length - 1] = last + piece;
		} else pieces.push(piece);
	};

	function media(block: WpBlock): boolean {
		const html = block.content.filter((piece) => typeof piece === 'string').join('');
		const { url, src } = block.attrs;
		const address =
			[url, src].find((one) => typeof one === 'string') ?? /\ssrc="([^"]+)"/.exec(html)?.[1];
		if (!address) return false;
		notes.add('media');
		put(linkTo(String(address).replaceAll('&amp;', '&')));
		const caption = captionIn(html);
		if (caption) put(`<p>${caption}</p>`);
		return true;
	}

	function visit(block: WpBlock, reused: number) {
		const { name, attrs } = block;
		const stub = () => put({ kind: 'block', name: name!, source: block.source });
		const inside = () => {
			for (const piece of block.content) {
				if (typeof piece === 'string') put(piece);
				else visit(piece, reused);
			}
		};
		if (name === undefined || name === 'core/freeform') {
			for (const piece of block.content) {
				if (typeof piece !== 'string') visit(piece, reused);
				else if (piece.trim()) put(addParagraphs(piece));
			}
			return;
		}
		if (silent.has(name)) return;
		if (name === 'core/shortcode') {
			// It has a line for itself, whatever stands around it.
			put('\n');
			inside();
			return put('\n');
		}
		if (name === 'core/block') {
			const shared = reused < MOST_REUSED ? reusable(String(attrs.ref ?? '')) : undefined;
			if (shared === undefined) return stub();
			return parseBlocks(shared).forEach((one) => visit(one, reused + 1));
		}
		if (/^core(?:-embed\/|\/(?:embed|video|audio)$)/.test(name))
			return void (media(block) || stub());
		if (layouts.has(name)) notes.add('layout');
		else if (!plain.has(name)) return stub();
		inside();
	}

	function shortcode(code: Shortcode): string | Stub {
		const { name, attrs, inside, source } = code;
		if (name === 'caption' || name === 'wp_caption') {
			const match = /^\s*((?:<a\b[^<>]*>\s*)?<img\b[^<>]*>(?:\s*<\/a>)?)([\s\S]*)$/i.exec(
				inside ?? '',
			);
			const words = match?.[2]!.trim() || escape(attrs.caption ?? '');
			if (match) return `<figure>${match[1]}<figcaption>${words}</figcaption></figure>`;
		}
		if (name === 'gallery') {
			const ids = (attrs.ids ?? attrs.include)?.split(',').map((one) => one.trim()) ?? files.of(id);
			const found = ids.flatMap((one) => files.byId(one) ?? []);
			if (found.length < ids.length) notes.add('gone');
			if (ids.length > 0) return found.map(pictureOf).join('');
		}
		if (['embed', 'video', 'audio'].includes(name)) {
			const { src, mp4, m4v, webm, mp3, m4a, ogg, wav } = attrs;
			const words = name === 'embed' ? inside?.trim() : undefined;
			const url = words || [src, mp4, m4v, webm, mp3, m4a, ogg, wav].find(Boolean);
			if (url) {
				notes.add('media');
				return linkTo(url.replaceAll('&amp;', '&'));
			}
		}
		return { kind: 'shortcode', name, source };
	}

	for (const block of parseBlocks(text)) visit(block, 0);
	const flat = pieces.splice(0);
	for (const piece of flat) {
		if (typeof piece !== 'string') put(piece);
		else {
			for (const part of splitShortcodes(piece, (name) => {
				notes.add('builder');
				builders.add(builderOf(name) ?? 'Page builder');
			})) {
				put(typeof part === 'string' ? part : shortcode(part));
			}
		}
	}

	const parts: ContentPart[] = [];
	const images = new Set<string>();
	/** Pictures of the piece that have a note of their own. */
	let lostHere = 0;
	for (const piece of pieces) {
		if (typeof piece !== 'string') {
			parts.push({ stub: piece });
			continue;
		}
		// An address on a line of its own is a player in WordPress.
		const html = piece.replace(/<p>\s*(https?:\/\/[^\s<>"]+)\s*<\/p>/gi, (_, url: string) => {
			notes.add('media');
			return linkTo(url.replaceAll('&amp;', '&'));
		});
		const {
			value,
			lost,
			images: found,
		} = fromHtml(html, {
			address(src) {
				const file = files.original(src);
				if ('url' in file) return file.url;
				notes.add(file.problem === 'foreign' ? 'foreign' : 'images');
				lostHere++;
				return undefined;
			},
		});
		// Those have a reason of their own already.
		const { images: lostImages, ...others } = lost;
		if (lostImages > lostHere) notes.add('images');
		lostHere = 0;
		for (const [name, amount] of Object.entries(others)) {
			if (amount > 0) notes.add(name as keyof typeof others);
		}
		const [first, ...rest] = value.content;
		const isRepeated =
			parts.length === 0 && featured && first && imageOf(first)?.asset === standInFor(featured);
		if (isRepeated) value.content = rest;
		for (const url of found) images.add(url);
		if (isRepeated && !rest.some((node) => imageOf(node)?.asset === standInFor(featured))) {
			images.delete(featured);
		}
		if (value.content.length > 0) parts.push({ text: value });
	}
	return { parts, notes, builders, images: [...images] };
}
