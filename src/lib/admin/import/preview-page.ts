import type { PreviewView } from '../../server/import/import-types.ts';

/** The two tabs of an entry in the preview: its fields, or the page it becomes on the new site. */
export type PreviewTab = 'fields' | 'page';

export const PREVIEW_TABS: readonly { value: PreviewTab; label: string }[] = [
	{ value: 'fields', label: 'Fields' },
	{ value: 'page', label: 'Page' },
];

/** Anything that is not a tab of the preview opens the fields. */
export function tabOf(value: string | null | undefined): PreviewTab {
	return value === 'page' ? 'page' : 'fields';
}

/** The tab is a part of the address: it stays from entry to entry and after a refresh. */
export const previewLink = (id: string, key: string, tab: PreviewTab) =>
	`/admin/import/${id}/preview/${encodeURIComponent(key)}${tab === 'page' ? '?view=page' : ''}`;

/** Where the old page of an entry can be seen: a link to it, or the reason there is none. */
export type OldPage = { href: string } | { reason: string };

export function oldPageOf({ source, oldPage }: Pick<PreviewView, 'source' | 'oldPage'>): OldPage {
	if (oldPage) return { href: oldPage };
	return {
		reason:
			source === 'csv'
				? 'The table has no address of the old page.'
				: 'The export has no address of the old page.',
	};
}
