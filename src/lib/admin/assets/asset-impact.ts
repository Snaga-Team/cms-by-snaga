import { formatSize } from '../../asset-types.ts';
import type { AssetRow } from '../../server/assets/assets-types.ts';
import type { UseRow } from '../../server/assets/uses.ts';

/** What a change of the file touches. A page counts once, however many fields use the file. */
export function impactOf(uses: readonly UseRow[]) {
	const pages = (version: UseRow['version']) => [
		...new Map(
			uses
				.filter((use) => use.version === version)
				.map((use) => [`${use.collection}/${use.key}/${use.locale}`, use]),
		).values(),
	];
	const live = pages('live');
	const names = live
		.slice(0, 2)
		// A font of the theme has no language.
		.map(({ title, locale }) => (locale ? `${title} (${locale.toUpperCase()})` : title));
	const more = live.length - names.length;
	return {
		live,
		drafts: pages('draft').length,
		/** `Home (EN), About (DE) and 3 more`. */
		liveNames: more > 0 ? `${names.join(', ')} and ${more} more` : names.join(' and '),
	};
}

/** The parts of a warning that apply, as one paragraph. */
export const sentences = (...parts: (string | false)[]) => parts.filter(Boolean).join(' ');
/** The size of a file, with its dimensions when it is a picture. */
export const detailsOf = (row: AssetRow) =>
	[row.width && `${row.width} × ${row.height} px`, formatSize(row.size)]
		.filter(Boolean)
		.join(' / ');
