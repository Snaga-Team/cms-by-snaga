import { Guess } from './guess.ts';
import { isIP } from 'node:net';
import { isPublicAddress } from '../download.ts';
import { hashOf } from '../../storage/files.ts';
import {
	openEntry,
	plainText,
	readEntries,
	readIndex,
	type Files,
	type OldEntry,
} from './old-entries.ts';
import { notContent, type Reason } from './reasons.ts';
import type { WpEntry, WpLeftOut, WpReview, WpSource, WpType } from './wordpress-types.ts';
import type { WxrItem } from './wxr-read.ts';

const known: Record<string, string> = { post: 'Posts', page: 'Pages', product: 'Products' };
const titleOf = (type: string) => {
	const words = type.replace(/[-_]+/g, ' ').trim();
	return Object.hasOwn(known, type) ? known[type]! : words.charAt(0).toUpperCase() + words.slice(1);
};

const isLocal = (host: string) => {
	const address = host.replace(/^\[|\]$/g, '');
	if (isIP(address)) return !isPublicAddress(address);
	return !host.includes('.') || /\.(?:localhost|local|test|internal|lan|home)$/.test(host);
};

function warningsOf(address: string, hasFiles: boolean, seo: Record<string, number>) {
	const warnings: WpReview['warnings'] = [];
	const url = URL.canParse(address) ? new URL(address) : undefined;
	if (hasFiles && (!url || isLocal(url.hostname))) {
		warnings.push({
			title: 'The files of the old site cannot be downloaded',
			text: `Its address is ${address || 'not in the export'}, which is open only from inside. Put the site online and export it again, or the entries come without files.`,
		});
	} else if (hasFiles && url?.protocol === 'http:') {
		warnings.push({
			title: 'The old site has an address without https',
			text: 'Files are downloaded only over https. If the site does not open with it, the entries come without files.',
		});
	}
	if (Object.values(seo).every((amount) => amount === 0)) {
		warnings.push({
			title: 'No SEO texts were found',
			text: 'The export has no titles and descriptions of Yoast SEO or Rank Math. If the site has them, fill them in after the import.',
		});
	}
	return warnings;
}

const labels: Record<string, string> = { category: 'Categories', post_tag: 'Tags' };
/** What the entry has, besides the title and the address: those always move. */
function sourcesOf(item: WxrItem, old: OldEntry): Omit<WpSource, 'entries'>[] {
	const { text, page, picture, seo, values } = old;
	// A page keeps its text as elements of the Visual Editor.
	const content = text ? text.parts.length : (page?.elements.length ?? 0);
	const has = (is: unknown, id: string, label: string, kind: WpSource['kind']) =>
		is ? [{ id, label, kind }] : [];
	const taxonomies = new Set(item.terms.map(({ taxonomy }) => taxonomy));
	// Its values are looks of the theme, such as “aside”.
	taxonomies.delete('post_format');
	return [
		...has(content, 'content', 'Text', 'html'),
		...has(plainText(item.excerpt), 'excerpt', 'Excerpt', 'text'),
		...has(picture, 'picture', 'Featured image', 'file'),
		...has(item.date, 'date', 'Date', 'date'),
		...has(item.author, 'author', 'Author', 'line'),
		...[...taxonomies].map((name) => ({
			id: `term:${name}`,
			label: labels[name] ?? titleOf(name),
			kind: 'terms' as const,
		})),
		...has(seo.title, 'seo_title', 'SEO title', 'line'),
		...has(seo.description, 'seo_description', 'SEO description', 'line'),
		...[...new Set(values.map(({ key }) => key))].map((key) => ({
			id: `meta:${key}`,
			label: key,
			kind: 'value' as const,
		})),
	];
}

/**
 * Says about each entry of the export whether it can move and what is lost. Writes nothing. The
 * files are read twice, and never as a whole.
 */
export async function reviewWordPress(files: readonly Files[]): Promise<WpReview> {
	const { heads, head, source, uploads } = await readIndex(files);
	const entries: WpEntry[] = [];
	const types = new Map<
		string,
		Omit<WpType, 'sources'> & { names: Set<string>; sources: Map<string, WpSource> }
	>();
	const reasons = new Map<string, WpReview['reasons'][number]>();
	const leftOut = new Map<string, WpLeftOut>();
	const seo: Record<string, number> = { 'Yoast SEO': 0, 'Rank Math': 0 };
	const guesses = new Map<string, Guess>();
	const images = new Set<string>();
	const menuItems = new Set<string>();
	/** Entries that are built with each constructor, of those that are read. */
	const builders = new Map<string, number>();
	let comments = 0;
	let hidden = 0;

	const leave = (title: string, reason: string, count = 1) => {
		const before = leftOut.get(title);
		if (before) before.count += count;
		else if (count > 0) leftOut.set(title, { title, count, reason });
	};

	function look(item: WxrItem) {
		const { type } = item;
		const old = openEntry(item, source, { hasCover: false });
		const { status, title, stops, notes, text, picture } = old;
		const own = types.get(type) ?? {
			name: type,
			title: titleOf(type),
			entries: 0,
			whole: 0,
			noted: 0,
			left: 0,
			fields: [],
			names: new Set<string>(),
			sources: new Map<string, WpSource>(),
		};
		types.set(type, own);

		for (const plugin of old.plugins) seo[plugin]!++;
		if (stops.length === 0) {
			for (const name of text?.builders ?? []) {
				builders.set(name, (builders.get(name) ?? 0) + 1);
			}
			if (picture) images.add(picture);
			for (const url of text?.images ?? []) images.add(url);
			for (const { key, value } of old.values) {
				own.names.add(key);
				const place = `${type}\n${key}`;
				const guess = guesses.get(place) ?? new Guess();
				guesses.set(place, guess);
				guess.add(value, source);
			}
			for (const one of sourcesOf(item, old)) {
				const known = own.sources.get(one.id);
				if (known) known.entries++;
				else own.sources.set(one.id, { ...one, entries: 1 });
			}
		}

		const result = stops.length > 0 ? 'left' : notes.length > 0 ? 'noted' : 'whole';
		own.entries++;
		own[result]++;
		const ids = new Set<string>();
		for (const { message, fix } of stops.length > 0 ? stops : notes) {
			const id = hashOf(message).slice(0, 12);
			if (ids.has(id)) continue;
			ids.add(id);
			const group = reasons.get(id);
			if (!group) {
				const kind = stops.length > 0 ? 'left' : 'noted';
				reasons.set(id, { id, message, fix, result: kind, entries: 1, types: [own.title] });
				continue;
			}
			group.entries++;
			if (!group.types.includes(own.title)) group.types.push(own.title);
		}
		entries.push({
			id: item.id,
			type,
			title: title || 'Untitled',
			status,
			address: item.link,
			result,
			reasons: [...ids],
		});
	}

	await readEntries(files, {
		entry(item) {
			comments += item.comments;
			look(item);
		},
		other(item, isEmpty) {
			comments += item.comments;
			if (isEmpty) return void hidden++;
			if (item.type === 'nav_menu_item') {
				for (const { taxonomy, slug } of item.terms) {
					if (taxonomy === 'nav_menu') menuItems.add(slug);
				}
			}
			const outside = notContent[item.type];
			if (outside) leave(outside.title, outside.reason);
		},
	});

	leave('Comments', 'SnagaCMS has no comments', comments);
	leave('Empty drafts', 'WordPress made them by itself', hidden);
	const unused = [...uploads].filter((id) => {
		const url = source.files.byId(id);
		return !url || !images.has(url);
	}).length;
	// Without an address of the site nothing is known about its files.
	const hasFiles = [...[...uploads].map((id) => source.files.byId(id) ?? ''), ...images].some(
		(url) => !URL.canParse(head.address) || source.files.isOwn(url),
	);
	leave('Unused files', 'No entry that moves has them', unused);
	const terms = new Map(
		heads.flatMap((one) =>
			one.terms.map((term) => [`${term.taxonomy}/${term.slug}`, term] as const),
		),
	);
	const amount = (taxonomy: string) =>
		[...terms.values()].filter((term) => term.taxonomy === taxonomy).length;
	const menus = new Set(menuItems);
	for (const { taxonomy, slug } of terms.values()) if (taxonomy === 'nav_menu') menus.add(slug);
	const others = new Set([...terms.values()].map(({ taxonomy }) => taxonomy));
	for (const name of ['category', 'post_tag', 'nav_menu', 'post_format', 'wp_theme']) {
		others.delete(name);
	}
	const order = (name: string) => ['post', 'page'].indexOf(name) + 1 || 3;
	const sorted = [...types.values()].sort(
		(a, b) => order(a.name) - order(b.name) || b.entries - a.entries,
	);
	const found = [
		...sorted.map(({ title, entries }) => ({ title, count: entries })),
		{ title: 'Categories', count: amount('category') },
		{ title: 'Tags', count: amount('post_tag') },
		...[...others].map((name) => ({ title: titleOf(name), count: amount(name) })),
		{ title: 'Files', count: uploads.size },
		{ title: 'Menus', count: menus.size },
		{ title: 'Authors', count: new Set(heads.flatMap(({ authors }) => [...authors.keys()])).size },
		{ title: 'Comments', count: comments },
		...Object.entries(seo).map(([plugin, amount]) => ({ title: `${plugin} texts`, count: amount })),
	].filter(({ count }) => count > 0);
	const total = (result: WpEntry['result']) =>
		entries.filter((entry) => entry.result === result).length;
	return {
		site: { title: plainText(head.title), address: head.address },
		found,
		counts: { whole: total('whole'), noted: total('noted'), left: total('left') },
		types: sorted.map(({ names, sources, ...type }) => ({
			...type,
			fields: [...names].sort(),
			sources: [...sources.values()].map((one) => {
				const guess = guesses.get(`${type.name}\n${one.id.replace(/^meta:/, '')}`);
				return one.kind === 'value' && guess ? { ...one, guess: guess.type } : one;
			}),
		})),
		reasons: [...reasons.values()].sort((a, b) => b.entries - a.entries),
		builders: [...builders]
			.map(([name, entries]) => ({ name, entries }))
			.sort((a, b) => b.entries - a.entries || a.name.localeCompare(b.name)),
		leftOut: [...leftOut.values()].sort((a, b) => b.count - a.count),
		warnings: warningsOf(head.address, hasFiles, seo),
		entries,
	};
}
