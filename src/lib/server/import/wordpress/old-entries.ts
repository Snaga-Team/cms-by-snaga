import { setImmediate } from 'node:timers/promises';
import { defaultTreeAdapter, parseFragment, type DefaultTreeAdapterTypes } from 'parse5';
import { ImportFileError } from '../csv-read.ts';
import { readContent, type ContentSource, type OldContent } from './content.ts';
import { createOldFiles } from './old-files.ts';
import { builderOf } from './builders.ts';
import { pageOf, type PageContent } from './pages.ts';
import { notContent, noteReasons, stubReason, type Reason } from './reasons.ts';
import type { WpStatus } from './wordpress-types.ts';
import { readWxr, type WxrHead, type WxrItem } from './wxr-read.ts';

/** Titles come with entities, and sometimes with tags. */
export function plainText(html: string): string {
	const visit = (nodes: DefaultTreeAdapterTypes.ChildNode[]): string =>
		nodes
			.map((node) => {
				if (defaultTreeAdapter.isTextNode(node)) return node.value;
				return defaultTreeAdapter.isElementNode(node) ? visit(node.childNodes) : '';
			})
			.join('');
	const text = /[<&]/.test(html) ? visit(parseFragment(html).childNodes) : html;
	return text.replace(/\s+/g, ' ').trim();
}

export function statusOf({ status, locked }: Pick<WxrItem, 'status' | 'locked'>): WpStatus {
	if (status === 'trash') return 'trash';
	if (status === 'private' || locked) return 'closed';
	return status === 'publish' ? 'published' : 'draft';
}

export const seoKeys = {
	'Yoast SEO': ['_yoast_wpseo_title', '_yoast_wpseo_metadesc'],
	'Rank Math': ['rank_math_title', 'rank_math_description'],
};
/** `%%title%%` of Yoast and `%title%` of Rank Math stand for something that only the plugin knows. */
export const isSeoTemplate = (value: string) => /%%?[a-z_]+(?:\([^)]*\))?%%?/i.test(value);

/** Fields that people filled in. Those of plugins start with `_` or with the name of the plugin. */
const isOwnField = (key: string) =>
	!!key && !/^(?:_|rank_math_|wpb_|et_pb_|ekit_|om_|jetpack_|dsq_|inline_featured)/.test(key);
/** Data of PHP. It is never decoded: only its first letters are looked at. */
const isPhpData = (value: string) => /^(?:a|O|C):\d+:/.test(value);

/** The fields of an entry, without the parts of repeated ones. */
export function fieldsOf(meta: WxrItem['meta']) {
	const names = new Set(meta.map(({ key }) => key));
	/** ACF keeps `team_0_name` next to `team`, and the id of the field in `_team`. */
	const repeated = (key: string) => {
		for (const match of key.matchAll(/_\d+_/g)) {
			const base = key.slice(0, match.index);
			if (names.has(`_${base}`)) return base;
		}
		return undefined;
	};
	const simple: { key: string; value: string }[] = [];
	const complex = new Set<string>();
	for (const { key, value } of meta) {
		if (!isOwnField(key)) continue;
		const base = repeated(key);
		if (base !== undefined) complex.add(base);
		else if (isPhpData(value)) complex.add(key);
		else if (value.trim()) simple.push({ key, value });
	}
	return { simple: simple.filter(({ key }) => !complex.has(key)), complex };
}

export type Files = () => AsyncIterable<Uint8Array>;

/** Without `www`: it is the same site. */
export const nameOfSite = (address: string) =>
	(URL.canParse(address) ? new URL(address).host : address).replace(/^www\./, '');

/** As long as Assets takes it. */
const MOST_ALT = 500;

/** What entries need from the rest of the file. It is read first: they can stand before it. */
export async function readIndex(files: readonly Files[]) {
	const heads: WxrHead[] = [];
	const uploads: (Pick<WxrItem, 'id' | 'file' | 'parent'> & { alt: string })[] = [];
	const reusable = new Map<string, string>();
	for (const open of files) {
		await readWxr(open(), {
			head: (head) => heads.push(head),
			item({ id, type, file, parent, content, meta }) {
				if (type === 'attachment') {
					const alt = meta.find(({ key }) => key === '_wp_attachment_image_alt')?.value ?? '';
					uploads.push({ id, file, parent, alt: plainText(alt).slice(0, MOST_ALT).trim() });
				} else if (type === 'wp_block') reusable.set(id, content);
			},
		});
	}
	const [head] = heads;
	if (!head) throw new ImportFileError('There is no file to read.');
	if (heads.some(({ address }) => nameOfSite(address) !== nameOfSite(head.address))) {
		throw new ImportFileError('The files are from different sites. Import each site on its own.');
	}
	const old = createOldFiles(head.address);
	const seen = new Set<string>();
	for (const upload of uploads) {
		if (!seen.has(upload.id)) old.add(upload);
		seen.add(upload.id);
	}
	const source: ContentSource = { files: old, reusable: (id) => reusable.get(id) };
	return { heads, head, source, uploads: seen };
}

const trash: Reason = { message: 'In the trash', fix: 'Restore it in WordPress if you need it.' };
const untitled: Reason = {
	message: 'No title',
	fix: 'Every entry needs a title. Add it in WordPress and export the site again.',
};
const tooLong: Reason = {
	message: 'The entry is too long to be read',
	fix: 'Split it in WordPress.',
};
const future: Reason = {
	message: 'Was waiting for its date',
	fix: 'It comes as a draft. Publish it yourself when the time comes.',
};
const seoTemplate: Reason = {
	message: 'SEO texts are made from a template',
	fix: 'The variables of the plugin do not move. The defaults of the collection are used.',
};
const shop: Reason = {
	message: 'Prices and stock of products do not move',
	fix: 'SnagaCMS has no shop. The title, the text and the main picture move.',
};
const noPicture: Reason = {
	message: 'The featured image is not in the export',
	fix: 'Export All content, or add the picture by hand.',
};

export type OldIndex = Awaited<ReturnType<typeof readIndex>>;

/** What an item of the export is as an entry, and what of it is lost. */
export interface OldEntry {
	status: WpStatus;
	title: string;
	/** Why it stays behind. The rest is empty then. */
	stops: Reason[];
	notes: Reason[];
	text: OldContent | undefined;
	/** A page: its elements in the Visual Editor, instead of `text`. */
	page: PageContent | undefined;
	/** Address of the featured image. */
	picture: string | undefined;
	/** Simple fields that people filled in. */
	values: { key: string; value: string }[];
	seo: Record<'title' | 'description', string>;
	/** Names of the plugins whose texts it has. */
	plugins: string[];
}

/**
 * `hasCover`: the featured image goes into a field of its own, so a text that starts with it drops it.
 * Without such a field the picture in the text is the only one, and it stays.
 */
export function openEntry(
	item: WxrItem,
	source: ContentSource,
	{ hasCover }: { hasCover: boolean },
): OldEntry {
	const { type } = item;
	const status = statusOf(item);
	const stops: Reason[] = [];
	const notes: Reason[] = [];
	const title = plainText(item.title);
	if (status === 'trash') stops.push(trash);
	else if (item.tooLong) stops.push(tooLong);
	else if (!title) stops.push(untitled);

	const meta = new Map(item.meta.map(({ key, value }) => [key, value.trim()]));
	const filled = Object.entries(seoKeys).flatMap(([plugin, keys]) => {
		const [title = '', description = ''] = keys.map((key) => meta.get(key) ?? '');
		return title || description ? [{ plugin, title, description }] : [];
	});
	const seoText = (name: 'title' | 'description') =>
		plainText(filled.map((one) => one[name]).find((text) => text && !isSeoTemplate(text)) ?? '');
	const entry: OldEntry = {
		status,
		title,
		stops,
		notes,
		text: undefined,
		page: undefined,
		picture: undefined,
		values: [],
		seo: { title: seoText('title'), description: seoText('description') },
		plugins: filled.map(({ plugin }) => plugin),
	};
	if (stops.length > 0) return entry;

	const thumbnail = meta.get('_thumbnail_id') ?? '';
	const picture = thumbnail ? source.files.byId(thumbnail) : undefined;
	if (!picture && thumbnail && thumbnail !== '0' && thumbnail !== '-1') notes.push(noPicture);
	// A page keeps its blocks as elements, so it has no text of its own.
	const featured = hasCover ? picture : undefined;
	const page =
		type === 'page'
			? pageOf(item.content, source, {
					id: item.id,
					featured,
					// The data stays when somebody goes back to the editor of WordPress, and is old then.
					elementor:
						meta.get('_elementor_edit_mode') === 'builder'
							? meta.get('_elementor_data')
							: undefined,
				})
			: undefined;
	const text = page ? undefined : readContent(item.content, source, { id: item.id, featured });
	const read = page ?? {
		notes: text!.notes,
		builders: text!.builders,
		stubs: text!.parts.flatMap((part) => ('stub' in part ? [part.stub] : [])),
	};
	if (meta.get('_elementor_edit_mode') === 'builder') read.builders.add('Elementor');
	if (meta.get('_fl_builder_enabled') === '1') read.builders.add('Beaver Builder');
	if (type === 'product') notes.push(shop);
	for (const stub of read.stubs) {
		notes.push(stubReason(stub));
		const built = builderOf(stub.name);
		if (built) read.builders.add(built);
	}
	if (read.builders.size > 0) read.notes.add('builder');
	for (const note of read.notes) notes.push(noteReasons[note]);
	if (filled.some((one) => isSeoTemplate(one.title) || isSeoTemplate(one.description))) {
		notes.push(seoTemplate);
	}
	if (item.status === 'future') {
		const day = item.date?.slice(0, 10);
		notes.push(day ? { ...future, message: `${future.message}, ${day}` } : future);
	}
	const { simple, complex } = fieldsOf(item.meta);
	for (const key of complex) {
		notes.push({
			message: `Field ${key} has repeated or nested values`,
			fix: 'Only simple fields move. Fill it in by hand.',
		});
	}
	return { ...entry, text, page, picture, values: simple };
}

/** Entries of all files, each once. `other`: anything else that WordPress keeps as a post. */
export async function readEntries(
	files: readonly Files[],
	{
		entry,
		other,
	}: { entry: (item: WxrItem) => void; other?: (item: WxrItem, isEmpty: boolean) => void },
): Promise<void> {
	const seen = new Set<string>();
	let count = 0;
	for (const open of files) {
		await readWxr(open(), {
			async item(item) {
				// A long file must not stop the site for everybody else.
				if (++count % 10 === 0) await setImmediate();
				const { id, type, status } = item;
				if (id && seen.has(id)) return;
				seen.add(id);
				const isOutside =
					Object.hasOwn(notContent, type) ||
					['attachment', 'wp_block', 'nav_menu_item'].includes(type);
				// WordPress makes one each time somebody opens the form for a new entry.
				const isEmpty = !isOutside && (status === 'auto-draft' || status === 'inherit');
				if (isOutside || isEmpty) other?.(item, isEmpty);
				else entry(item);
			},
		});
	}
}
