import { fontWeight, isFont } from '../../asset-types.ts';
import { familyOfVariable, type FontValue, type Variable } from '../../theme.ts';
import { toRow } from '../assets/asset-answers.ts';
import { findAssets } from '../assets/assets.ts';
import type { Asset } from '../assets/asset-schemas.ts';
import type { AssetRow } from '../assets/assets-types.ts';
import { findFontAddresses } from '../assets/public-assets.ts';
import type { FieldError } from '../../field-types.ts';
import type { EntryData } from '../content/entry-types.ts';
import { readOrSkip } from '../storage/files.ts';
import { fontOf, readShared } from './shared-styles.ts';

/** Variables that are fonts: files of Assets, given to visitors from the domain of the site. */

export type FontNames = ReadonlyMap<string, Asset>;

const idsIn = (all: readonly (EntryData | undefined)[]) =>
	new Set(all.flatMap((data) => fontOf(data)?.files.map(({ asset }) => asset) ?? []));

/** Files that the variables name, by id. */
export const findFontFiles = (
	root: string,
	all: readonly (EntryData | undefined)[],
): Promise<FontNames> => findAssets(root, idsIn(all));

export async function showFontFiles(
	root: string,
	all: readonly (EntryData | undefined)[],
): Promise<Record<string, AssetRow>> {
	// Without a disk that does not answer the rest of the library is still of use.
	const files = await findAssets(root, idsIn(all), { stale: true });
	return Object.fromEntries([...files].map(([id, file]) => [id, toRow(file)]));
}

/** Files that cannot be a font of the site. */
export const fontErrorsIn = (data: EntryData, files: FontNames): FieldError[] =>
	(fontOf(data)?.files ?? []).flatMap(({ asset }) => {
		const file = files.get(asset);
		if (file && isFont(file.type)) return [];
		const message = file ? `${file.name} is not WOFF2` : 'A file of this font is gone from Assets';
		return [{ handle: 'font', message }];
	});
export const fontErrors = async (root: string, data: EntryData): Promise<FieldError[]> =>
	fontErrorsIn(data, await findFontFiles(root, [data]));

const factsOf = (
	file: FontValue['files'][number],
	facts: { minWeight: number; maxWeight: number; style: 'normal' | 'italic' } | undefined,
) => ({
	weight: file.weight ?? (facts ? fontWeight(facts) : '400'),
	style: file.style ?? facts?.style ?? 'normal',
});

/** `Plex.woff2 (400), Plex Italic.woff2 (400 italic)`, for the review. */
export const showFont = ({ files }: FontValue, names: FontNames): string =>
	files
		.map((one) => {
			const file = names.get(one.asset);
			const { weight, style } = factsOf(one, file?.font);
			const look = `${weight.replace(' ', '–')}${style === 'italic' ? ' italic' : ''}`;
			return `${file?.name ?? 'Missing file'} (${look})`;
		})
		.join(', ');

/** A file that is gone is left out, and the text has the fallback. */
export async function fontsCss(
	root: string,
	variables: ReadonlyMap<string, Variable>,
): Promise<string> {
	const fonts = [...variables].flatMap(([handle, { font }]) => (font ? [{ handle, font }] : []));
	const ids = new Set(fonts.flatMap(({ font }) => font.files.map(({ asset }) => asset)));
	const found = await findFontAddresses(root, ids);
	return fonts
		.flatMap(({ handle, font }) =>
			font.files.flatMap((one) => {
				const file = found.get(one.asset);
				if (!file) return [];
				const { weight, style } = factsOf(one, file.font);
				return [
					`@font-face { font-family: "${familyOfVariable(handle)}"; src: url("${file.href}") format("woff2"); font-weight: ${weight}; font-style: ${style}; font-display: swap }`,
				];
			}),
		)
		.join('\n');
}

/** Whether a person who sees drafts of styles has this font on the page. */
export async function isInTrials(
	root: string,
	trials: ReadonlyMap<string, EntryData>,
	asset: string,
): Promise<boolean> {
	const { variables } = await readShared(root, 'draft', readOrSkip, trials);
	return [...variables.values()].some(({ font }) => font?.files.some((one) => one.asset === asset));
}
