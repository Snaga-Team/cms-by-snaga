import { isTimeZone } from '../../../dates.ts';
import { isRichText, richTextFeatures, imageOf, textOf } from '../../../rich-text.ts';
import type { RichText, RichTextNode } from '../../../rich-text.ts';
import { slugify } from '../../../slug.ts';
import type { Field } from '../../blueprints/blueprint-schema.ts';
import { hashOf } from '../../storage/files.ts';
import { OLD_URL, readCell } from '../cells.ts';
import { textsIn } from '../../../composition.ts';
import { urlsIn } from '../links.ts';
import { addressHashesOf, isOnSite } from '../address-keys.ts';
import type { Candidate } from '../check.ts';
import { cutText } from '../preview.ts';
import type { Names } from '../lookups.ts';
import type { NewTerm } from '../run.ts';
import { addParagraphs, contentOf, readContent, type ContentSource } from './content.ts';
import type { PageElement } from './pages.ts';
import { STUB_FIX } from './reasons.ts';
import { nameOfSite, plainText, type OldEntry } from './old-entries.ts';
import type { WxrHead, WxrItem } from './wxr-read.ts';

/** Terms that are made on the way, for all collections together. */
export interface TermMaker {
	/** Undefined when the term is not there and cannot be made. */
	find: (
		taxonomy: string,
		names: Names,
		term: { slug: string; name: string },
	) => string | undefined;
	made: ReadonlyMap<string, NewTerm>;
}

/** `mayCreate`: the person has the right, and the import is in the first language. */
export function createTermMaker(mayCreate: boolean): TermMaker {
	const made = new Map<string, NewTerm>();
	const bySlug = new Map<string, string>();
	return {
		made,
		find(taxonomy, names, { slug: old, name }) {
			const slug = slugify(decoded(old)) || slugify(name);
			const known = names.find(slug)[0] ?? names.find(names.suggest(name) ?? '')[0];
			if (known) return known.id;
			if (!mayCreate || !slug || !name) return undefined;
			const before = bySlug.get(`${taxonomy}/${slug}`);
			if (before) return before;
			// Only until it is created. The hash keeps it apart from terms that are there.
			const id = `${taxonomy}/new-${hashOf(slug).slice(0, 16)}`;
			bySlug.set(`${taxonomy}/${slug}`, id);
			made.set(id, { id, taxonomy, slug, title: name });
			return id;
		},
	};
}

/** WordPress keeps the slugs of other alphabets with `%`. */
function decoded(slug: string): string {
	try {
		return decodeURIComponent(slug);
	} catch {
		return slug;
	}
}

/** The day and the time on the clock of the site. The export says them in UTC. */
function localMoment(iso: string, timeZone: string): string {
	const parts = new Intl.DateTimeFormat('en-US', {
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone: isTimeZone(timeZone) ? timeZone : 'UTC',
	}).formatToParts(new Date(iso));
	const part = (name: string) => parts.find(({ type }) => type === name)!.value;
	return `${part('year').padStart(4, '0')}-${part('month')}-${part('day')}T${part('hour')}:${part('minute')}`;
}

/** How WordPress itself calls a source field: people know it from there. */
const nameOf = (id: string): string =>
	({
		content: 'post_content',
		excerpt: 'post_excerpt',
		date: 'post_date',
		author: 'post_author',
		picture: 'featured image',
		seo_title: 'SEO title',
		seo_description: 'SEO description',
	})[id] ?? id.replace(/^(term|meta):/, '');

export interface CandidateContext {
	/** By id of the source. */
	fields: ReadonlyMap<string, Field>;
	names: ReadonlyMap<string, Names>;
	hasSlug: boolean;
	/** Where the entries were can become redirects. `denied`: the role does not allow it. */
	redirects: 'yes' | 'no' | 'denied';
	terms: TermMaker;
	source: ContentSource;
	/** Address of the old site. */
	address: string;
	authors: WxrHead['authors'];
	timeZone: string;
}

type Value = { value?: unknown; downloads?: string[] };

/** The text as one element of the Visual Editor. Rows and pictures of its own come later. */
const asPage = (content: RichText) => [
	{
		id: Math.random().toString(36).slice(2, 12).padEnd(10, '0'),
		component: 'rich_text',
		props: { content },
	},
];
const withoutImages = (text: RichText): RichText => ({
	...text,
	content: text.content.filter((node) => !imageOf(node)),
});

function readText(field: Field, text: RichText, images: string[]): Value {
	if (field.type === 'visual_editor') return { value: asPage(text), downloads: images };
	if (field.type !== 'rich_text') {
		const words = textOf(text);
		return { value: field.type === 'text' ? words.replace(/\s+/g, ' ') : words };
	}
	const allowed: readonly string[] = field.allow ?? richTextFeatures;
	return allowed.includes('image')
		? { value: text, downloads: images }
		: { value: withoutImages(text) };
}

/** ACF keeps dates as `20261229` and switches as `1`. */
const asCell = ({ type }: Field, value: string) => {
	if (type === 'toggle') return value === '1' ? 'true' : value === '0' ? 'false' : value;
	if (type === 'date') return value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
	return value;
};

/** What the old site says for a source field, as text. Empty for what a preview does not show. */
function sourceTextOf(id: string, item: WxrItem, old: OldEntry): string {
	if (id === 'content') return plainText(item.content);
	if (id === 'excerpt') return plainText(item.excerpt);
	if (id === 'date') return item.date ?? '';
	if (id === 'author') return item.author;
	if (id === 'picture') return old.picture ?? '';
	if (id === 'seo_title') return old.seo.title;
	if (id === 'seo_description') return old.seo.description;
	if (id.startsWith('term:')) {
		return item.terms
			.filter(({ taxonomy }) => `term:${taxonomy}` === id)
			.map(({ name }) => plainText(name))
			.join(', ');
	}
	if (id.startsWith('meta:')) {
		return old.values.find(({ key }) => `meta:${key}` === id)?.value.trim() ?? '';
	}
	return '';
}

/** One entry of WordPress as it will be here. */
export function candidateOf(item: WxrItem, old: OldEntry, context: CandidateContext): Candidate {
	const { fields, names, source, terms } = context;
	const data: Candidate['data'] = { title: old.title };
	const downloads: Candidate['downloads'] = {};
	const problems: Candidate['problems'] = old.notes.map(({ message, fix }) => ({
		column: '',
		level: 'warning',
		message,
		fix,
	}));
	const warn = (column: string, message: string, fix?: string) => {
		if (problems.some((one) => one.column === column && one.message === message)) return;
		problems.push({ column, level: 'warning', message, fix });
	};
	const put = (field: Field, { value, downloads: files = [] }: Value) => {
		const isBlank = value === undefined || value === '';
		if (!isBlank && !(isRichText(value) && value.content.length === 0)) data[field.handle] = value;
		if (files.length > 0) downloads[field.handle] = files;
	};
	/** A file of the old site for a field of files. */
	const putFile = (field: Field, address: string) => {
		const file = source.files.original(address);
		if ('url' in file) return put(field, { downloads: [file.url] });
		if (file.problem === 'foreign') {
			warn(field.handle, 'The file is on another site', 'Upload it to Assets by hand.');
		} else warn(field.handle, 'The file has no proper address', 'Upload it to Assets by hand.');
	};
	const html = (field: Field, text: string) => {
		const { parts, images } = readContent(text, source, { id: item.id, featured: undefined });
		const content = contentOf(parts);
		if (parts.some((part) => 'stub' in part)) {
			warn(field.handle, 'A block or a shortcode stays as a placeholder', STUB_FIX);
		}
		return readText(field, { type: 'doc', content }, images);
	};

	if (context.hasSlug) {
		const slug = slugify(decoded(item.slug));
		if (slug) data.slug = slug;
	}
	for (const [id, field] of fields) {
		if (id === 'content' && old.page && field.type === 'visual_editor') {
			const { elements, images } = old.page;
			if (elements.length > 0) put(field, { value: elements, downloads: images });
			if (linksToSite(elements, context.address)) {
				warn(
					field.handle,
					'A link leads to the old site',
					'It changes to the new address when its page is imported, and stays otherwise.',
				);
			}
		} else if (id === 'content') {
			const content = contentOf(old.text?.parts ?? []);
			if (content.length > 0) {
				put(field, readText(field, { type: 'doc', content }, old.text?.images ?? []));
			}
			if (leadsTo(content, context.address)) {
				warn(
					field.handle,
					'A link leads to the old site',
					'It changes to the new address when its page is imported, and stays otherwise.',
				);
			}
		} else if (id === 'excerpt') {
			if (field.type === 'rich_text') put(field, html(field, addParagraphs(item.excerpt)));
			else put(field, { value: plainText(item.excerpt) });
		} else if (id === 'date') {
			if (!item.date) continue;
			const moment = localMoment(item.date, context.timeZone);
			put(field, { value: field.type === 'date' ? moment.slice(0, 10) : moment });
		} else if (id === 'author') {
			// Without a name there is only the login, and that is nobody's business.
			put(field, { value: context.authors.get(item.author) ?? '' });
		} else if (id === 'picture') {
			if (old.picture) putFile(field, old.picture);
		} else if (id === 'seo_title') put(field, { value: old.seo.title });
		else if (id === 'seo_description') put(field, { value: old.seo.description });
		else if (id.startsWith('term:') && field.type === 'taxonomy') {
			const own = item.terms.filter(({ taxonomy }) => `term:${taxonomy}` === id);
			const found: string[] = [];
			for (const { slug, name } of own) {
				const term = terms.find(field.taxonomy, names.get(field.handle)!, {
					slug,
					name: plainText(name),
				});
				if (!term) {
					const fix = 'Create it in Taxonomies and check again, or add it by hand.';
					warn(field.handle, 'A term is not in the taxonomy', fix);
				} else if (!found.includes(term)) found.push(term);
			}
			const { max = Infinity } = field;
			if (found.length > max) {
				warn(field.handle, `Only ${max} of the terms can be kept`, 'The first ones stay.');
			}
			if (found.length > 0) put(field, { value: found.slice(0, max).map((term) => ({ term })) });
		} else if (id.startsWith('meta:')) {
			const value = old.values.find(({ key }) => `meta:${key}` === id)?.value.trim();
			if (!value) continue;
			if (field.type === 'assets') {
				if (!/^\d+$/.test(value)) putFile(field, value);
				else {
					const file = source.files.byId(value);
					if (file) putFile(field, file);
					else warn(field.handle, 'The file is not in the export', 'Export All content.');
				}
			} else if (field.type === 'rich_text') put(field, html(field, addParagraphs(value)));
			else {
				const cell = readCell(field, asCell(field, value), names.get(field.handle));
				if (cell.problems.length === 0) put(field, { value: cell.value });
				else {
					const message = 'The value of the old site does not fit, so the field stays empty';
					warn(field.handle, message, 'Fill it in by hand, or choose another field.');
				}
			}
		}
	}

	const urls = [...new Set(Object.values(downloads).flat())];
	const alts = urls.flatMap((url) => {
		const alt = source.files.altOf(url);
		return alt ? [[url, alt] as const] : [];
	});
	const sourceOf = (id: string) =>
		hashOf(`wordpress\n${nameOfSite(context.address)}\n${id}`).slice(0, 16);
	const candidate: Candidate = {
		row: Number(item.id),
		source: sourceOf(item.id),
		data,
		problems,
		downloads,
		alts: Object.fromEntries(alts),
		held: old.status === 'published' ? undefined : old.status === 'closed' ? 'closed' : 'draft',
	};
	if (item.slug) candidate.from = { slug: cutText(decoded(item.slug)) };
	if (isOnSite(item.link, context.address)) candidate.link = item.link;
	candidate.from = { ...candidate.from, title: cutText(old.title) };
	candidate.names = { title: 'title', slug: 'post_name' };
	for (const [id, field] of fields) {
		const text = cutText(sourceTextOf(id, item, old));
		if (text) candidate.from[field.handle] = text;
		candidate.names[field.handle] = nameOf(id);
	}
	// Pages keep their place in the tree: the parent is the page with the id of `post_parent`.
	if (item.type === 'page' && item.parent && item.parent !== '0') {
		candidate.parent = sourceOf(item.parent);
	}
	const oldUrl = old.status === 'published' ? pageOf(item.link, context.address) : undefined;
	if (old.status === 'published') candidate.addresses = addressHashesOf(item, context.address);
	if (oldUrl && context.redirects === 'yes') candidate.oldUrl = oldUrl;
	else if (oldUrl && context.redirects === 'denied') {
		warn(OLD_URL, 'Gets no redirect from the old address', 'Your role does not allow redirects.');
	}
	return candidate;
}

/** A link of a page, in its texts and its buttons, that goes to an address of the old site. */
const linksToSite = (elements: readonly PageElement[], site: string): boolean =>
	textsIn(elements).some(({ content }) => leadsTo(content, site)) ||
	urlsIn(elements).some((url) => isOnSite(url, site));

/** A link of the text that goes to an address of the old site. */
function leadsTo(nodes: readonly RichTextNode[], site: string): boolean {
	return nodes.some(
		(node) =>
			(node.marks ?? []).some(
				({ type, attrs }) =>
					type === 'link' && typeof attrs?.href === 'string' && isOnSite(attrs.href, site),
			) || leadsTo(node.content ?? [], site),
	);
}

/** `/?p=12` is what WordPress gives without proper addresses, and a redirect cannot hold it. */
function pageOf(link: string, site: string): string | undefined {
	if (!URL.canParse(link) || nameOfSite(link) !== nameOfSite(site)) return undefined;
	const { pathname, search } = new URL(link);
	return search || pathname === '/' ? undefined : pathname;
}
