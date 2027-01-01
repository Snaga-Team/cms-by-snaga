import { SaxesParser } from 'saxes';
import { ImportFileError } from '../csv-read.ts';

/** One `item` of the export: an entry, a file, a line of a menu, anything WordPress keeps as a post. */
export interface WxrItem {
	/** In the old site. Slugs and titles change, this does not. */
	id: string;
	type: string;
	title: string;
	link: string;
	slug: string;
	status: string;
	/** The entry has a password. The password itself is not kept. */
	locked: boolean;
	/** ISO moment. Undefined for one that was never published. */
	date: string | undefined;
	parent: string;
	/** Its place among the others, for a line of a menu. */
	order: number;
	author: string;
	content: string;
	excerpt: string;
	terms: { taxonomy: string; slug: string; name: string }[];
	meta: { key: string; value: string }[];
	/** Address of the file, when the item is one. */
	file: string;
	/** Only their number: they have addresses of people in them. */
	comments: number;
	/** Too long to be read. Its texts are cut. */
	tooLong: boolean;
}
export interface WxrTerm {
	/** In the old site. A line of a menu names the term by it. */
	id: string;
	taxonomy: string;
	slug: string;
	name: string;
	/** Slug of the term above it. */
	parent: string;
}
export interface WxrHead {
	title: string;
	/** Address of the old site. */
	address: string;
	/** Name to show, by login. */
	authors: Map<string, string>;
	terms: WxrTerm[];
}

/** Letters in one item. A longer one is not a text that somebody wrote. */
export const MOST_LETTERS = 5_000_000;
/** WordPress nests at most five. */
const MOST_NESTED = 20;

const NOT_WORDPRESS =
	'This is not an export of WordPress. Make one in WordPress under Tools → Export.';
const BROKEN = 'The XML is damaged or ends too early. Export the site again.';

/** WordPress lets these through, and XML does not. */
const forbidden = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g;

/** `0000-00-00` stands for no date. */
function momentOf(gmt: string): string | undefined {
	const match = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d)$/.exec(gmt.trim());
	const time = match ? Date.parse(`${match[1]}T${match[2]}Z`) : NaN;
	return match && !match[1]!.startsWith('0000') && !Number.isNaN(time)
		? new Date(time).toISOString()
		: undefined;
}

type Values = Record<string, string>;
const groups: Record<string, string> = {
	'wp:author': 'author',
	'wp:category': 'term',
	'wp:tag': 'term',
	'wp:term': 'term',
};

/**
 * Reads the export piece by piece and hands over one item at a time. Throws `ImportFileError` when
 * the XML is broken. Entities of the file itself are not supported at all, so nothing outside of it
 * can be read.
 */
export async function readWxr(
	source: AsyncIterable<Uint8Array>,
	{
		head: onHead,
		item: onItem,
	}: {
		/** Comes once, before the items. */
		head?: (head: WxrHead) => void;
		item: (item: WxrItem) => void | Promise<void>;
	},
): Promise<void> {
	const parser = new SaxesParser({ position: false });
	const path: string[] = [];
	const channel: Values = {};
	const head: WxrHead = { title: '', address: '', authors: new Map(), terms: [] };
	let text: string[] = [];
	let isHeadDone = false;
	/** Fields of the open item, and of the group inside of it or of the channel. */
	let item: Values | undefined;
	let group: Values = {};
	let term = { taxonomy: '', slug: '' };
	let letters = 0;
	let terms: WxrItem['terms'] = [];
	let meta: WxrItem['meta'] = [];
	let comments = 0;
	const ready: WxrItem[] = [];

	const finishHead = () => {
		if (isHeadDone) return;
		isHeadDone = true;
		if (!channel['wp:wxr_version']) throw new ImportFileError(NOT_WORDPRESS);
		head.title = channel.title ?? '';
		head.address = channel['wp:base_blog_url'] || channel.link || '';
		onHead?.(head);
	};
	const finishItem = (own: Values) =>
		ready.push({
			id: own['wp:post_id'] ?? '',
			type: own['wp:post_type'] ?? '',
			title: own.title ?? '',
			link: own.link ?? '',
			slug: own['wp:post_name'] ?? '',
			status: own['wp:status'] ?? '',
			locked: !!own['wp:post_password'],
			date: momentOf(own['wp:post_date_gmt'] ?? ''),
			parent: own['wp:post_parent'] ?? '',
			order: Number(own['wp:menu_order']) || 0,
			author: own['dc:creator'] ?? '',
			content: own['content:encoded'] ?? '',
			excerpt: own['excerpt:encoded'] ?? '',
			terms,
			meta,
			file: own['wp:attachment_url'] ?? '',
			comments,
			tooLong: letters > MOST_LETTERS,
		});
	const finishGroup = (name: string) => {
		if (name === 'wp:author') {
			const login = group['wp:author_login'];
			if (login) head.authors.set(login, group['wp:author_display_name'] || login);
			return;
		}
		const [taxonomy, slug, label, parent] = {
			'wp:category': ['category', 'wp:category_nicename', 'wp:cat_name', 'wp:category_parent'],
			'wp:tag': ['post_tag', 'wp:tag_slug', 'wp:tag_name', ''],
		}[name] ?? [group['wp:term_taxonomy'] ?? '', 'wp:term_slug', 'wp:term_name', 'wp:term_parent'];
		head.terms.push({
			id: group['wp:term_id'] ?? '',
			taxonomy: taxonomy!,
			slug: group[slug!] ?? '',
			name: group[label!] ?? '',
			parent: group[parent!] ?? '',
		});
	};

	parser.on('error', () => {
		throw new ImportFileError(BROKEN);
	});
	parser.on('doctype', () => {
		throw new ImportFileError(
			'The file declares its own document type, which WordPress never does.',
		);
	});
	parser.on('opentag', ({ name, attributes }) => {
		path.push(name);
		text = [];
		if (path.length > MOST_NESTED) throw new ImportFileError(BROKEN);
		if (path.length === 1 && name !== 'rss') throw new ImportFileError(NOT_WORDPRESS);
		if (path.length === 3 && name === 'item') {
			finishHead();
			item = {};
			letters = 0;
			terms = [];
			meta = [];
			comments = 0;
		} else if ((path.length === 3 && groups[name]) || (item && path.length === 4)) {
			group = {};
			term = {
				taxonomy: String(attributes.domain ?? ''),
				slug: String(attributes.nicename ?? ''),
			};
		}
	});
	const add = (piece: string) => {
		if (path[3] === 'wp:comment') return;
		if (item) {
			letters += piece.length;
			if (letters > MOST_LETTERS) return;
		}
		text.push(piece);
	};
	parser.on('text', add);
	parser.on('cdata', add);
	parser.on('closetag', () => {
		const name = path.at(-1)!;
		const value = text.join('');
		const depth = path.length;
		if (item) {
			if (depth === 3) {
				finishItem(item);
				item = undefined;
			} else if (depth === 5) group[name] = value;
			else if (depth === 4) {
				if (name === 'wp:comment') comments++;
				else if (name === 'wp:postmeta') {
					meta.push({ key: group['wp:meta_key'] ?? '', value: group['wp:meta_value'] ?? '' });
				} else if (name === 'category') terms.push({ ...term, name: value });
				else item[name] = value;
			}
		} else if (depth === 4 && groups[path[2]!]) group[name] = value;
		else if (depth === 3) {
			if (groups[name]) finishGroup(name);
			else channel[name] ??= value;
		}
		path.pop();
		text = [];
	});

	const decoder = new TextDecoder('utf-8', { fatal: true });
	const decode = (chunk?: Uint8Array) => {
		try {
			return decoder.decode(chunk, { stream: chunk !== undefined }).replace(forbidden, '');
		} catch {
			throw new ImportFileError('The file is not in UTF-8. Export the site again.');
		}
	};
	const give = async () => {
		for (const one of ready.splice(0)) await onItem(one);
	};
	for await (const chunk of source) {
		parser.write(decode(chunk));
		await give();
	}
	parser.write(decode());
	parser.close();
	finishHead();
	await give();
}
