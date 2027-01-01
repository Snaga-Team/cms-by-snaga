import { adminPath } from '../../admin-path.ts';
import type { ImportRow, ImportView } from '../../server/import/import-types.ts';

/** Such as `Blog and Works`. */
export const collectionsOf = ({ collections }: Pick<ImportRow, 'collections'>) =>
	new Intl.ListFormat('en').format(collections.map(({ title }) => title));

/** `entry`: such as `blog/first`. */
export function entryLink(entry: string, { locale }: Pick<ImportRow, 'locale'>): string {
	const [collection, key] = entry.split('/') as [string, string];
	return `/admin/${adminPath(collection, key)}?locale=${locale}`;
}

/** Where the entries were chosen. Undefined: the export is deleted, or it was a table. */
export const choiceLink = ({ from }: Pick<ImportView, 'from'>) =>
	from && `/admin/import/wordpress/${from}/choose`;
