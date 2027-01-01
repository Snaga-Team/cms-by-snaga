import { isComposition, textsIn } from '../../composition.ts';
import { isRichText, richTextToHtml } from '../../rich-text.ts';
import { PAGES } from '../../admin-path.ts';
import { readAddresses } from '../content/addresses.ts';
import { keyFrom } from '../content/drafts.ts';
import type { EntryRef, Project } from '../content/entry-types.ts';
import type { LiveEntry } from '../content/live-entries.ts';
import { previewAt } from '../visual/preview-request.ts';
import type { ReadyRow } from './check.ts';
import { standInFor } from './to-rich-text.ts';
import type { StoredImport } from './imports.ts';
import type { PreviewPage } from './import-types.ts';
import type { ImportPart } from './run.ts';

/** The id of a preview of an entry of an import. It is not a working copy, so it has its own form. */
const PREFIX = 'import!';

export const isImportPreviewId = (id: string): boolean => id.startsWith(PREFIX);

/** The import, and the key that its source gives the entry. */
export const importPreviewId = (importId: string, key: string): string =>
	`${PREFIX}${importId}/${encodeURIComponent(key)}`;

export function parseImportPreviewId(id: string): { importId: string; key: string } | undefined {
	const [, importId, key] = new RegExp(`^${PREFIX}([^/]+)/(.+)$`).exec(id) ?? [];
	if (!importId || key === undefined) return undefined;
	try {
		return { importId, key: decodeURIComponent(key) };
	} catch {
		return undefined;
	}
}

export interface FoundRow {
	part: ImportPart;
	row: ReadyRow;
}

/** The row that the import would write for this key. Rows with errors are not among the parts. */
export function rowOf(parts: readonly ImportPart[], key: string): FoundRow | undefined {
	for (const part of parts) {
		const row = part.ready.find(({ source }) => source === key);
		if (row) return { part, row };
	}
	return undefined;
}

/**
 * The entry as the import would write it before the transfer adds files and terms: the values of the
 * row. Read-only: nothing is saved.
 */
export function entryOf(locale: string, { part, row }: FoundRow): LiveEntry {
	const data = { ...row.data };
	// A field for files is empty until they come, so the preview gets their stand-ins.
	for (const [handle, urls] of Object.entries(row.downloads)) {
		data[handle] ??= urls.map((url) => ({ asset: standInFor(url) }));
	}
	return {
		collection: part.collection.handle,
		key: keyFrom(row.data),
		locale,
		data,
		inherited: [],
	};
}

/** The texts of the entry with its placeholders, for a look without a page. */
const htmlOf = ({ part, row }: FoundRow): string =>
	part.fields
		.flatMap(({ handle }) => {
			const value = row.data[handle];
			return isRichText(value) ? [value] : isComposition(value) ? textsIn(value) : [];
		})
		.map((text) => richTextToHtml(text, undefined, { showStubs: true }))
		.join('');

/** Slugs of the pages above, the nearest last, as far as the import has them. */
function slugsAbove(parts: readonly ImportPart[], { row }: FoundRow): string[] {
	const slugs: string[] = [];
	const seen = new Set<string>();
	for (let { parent } = row; parent !== undefined && !seen.has(parent);) {
		seen.add(parent);
		const above = rowOf(parts, parent)?.row;
		if (typeof above?.data.slug === 'string') slugs.unshift(above.data.slug);
		parent = above?.parent;
	}
	return slugs;
}

/**
 * Where the Page of the entry is on the site. Without an address it says why and gives the texts:
 * the site cannot show a page that it has no address for.
 */
export async function pageAddressOf(
	project: Project,
	stored: Pick<StoredImport, 'id' | 'locale'>,
	parts: readonly ImportPart[],
	found: FoundRow,
): Promise<PreviewPage> {
	const { part, row } = found;
	const { collection } = part;
	const without = (reason: string) => ({ reason, html: htmlOf(found) });
	if (collection.handle !== PAGES && !collection.route) {
		return without('The collection has no route, so the site has no page for its entries.');
	}
	const slug = typeof row.data.slug === 'string' ? row.data.slug : undefined;
	if (!slug) return without('The entry has no slug, so it has no address.');
	const ref: EntryRef = {
		collection: collection.handle,
		key: keyFrom(row.data),
		locale: stored.locale,
	};
	const { planned } = await readAddresses(project, collection, [], []);
	const own = collection.handle === PAGES ? [...slugsAbove(parts, found), slug].join('/') : slug;
	const address = planned(ref, own);
	if (!address) return without('The site has no address for this entry.');
	return { href: previewAt(address, importPreviewId(stored.id, row.source)) };
}

/**
 * The pictures of the row that are not brought yet, by the stand-in name that its text uses. Their
 * addresses are the old site's; the preview shows them, nothing else does.
 */
export function remoteImagesOf({ downloads }: ReadyRow): Map<string, string> {
	return new Map(
		Object.values(downloads)
			.flat()
			.map((url) => [standInFor(url), url]),
	);
}
