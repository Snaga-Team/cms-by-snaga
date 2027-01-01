import type { RawField } from '../../blueprint-draft.ts';
import { ANY_CONTAINER } from '../../asset-types.ts';
import type { WpNewField, WpSource } from '../../server/import/wordpress/wordpress-types.ts';
import { handleFrom } from '../handle-from.ts';

/** A column of the template for a table, so no field can have this handle. */
const OLD_URL = 'old_url';
const MOST_LETTERS = 60;

/** Names of custom fields are written by machines: `opening_hours` becomes `Opening hours`. */
export function labelOf({ label, kind }: Pick<WpSource, 'label' | 'kind'>): string {
	if (kind !== 'value') return label;
	const words = label.replace(/[-_]+/g, ' ').trim() || label;
	return words.charAt(0).toUpperCase() + words.slice(1);
}

function freeHandle(label: string, taken: ReadonlySet<string>): string {
	const plain = handleFrom(label)
		.replace(/^_+/, '')
		.slice(0, MOST_LETTERS - 10);
	const base = /^[a-z]/.test(plain) ? plain : plain ? `field_${plain}` : 'field';
	// `author` is kept by the CMS, and a number after it would say nothing.
	if (!taken.has(base)) return base;
	if (!taken.has(`${base}_name`) && base === 'author') return `${base}_name`;
	for (let next = 2; ; next++) if (!taken.has(`${base}_${next}`)) return `${base}_${next}`;
}

/** What goes into a field of its own. A new taxonomy is already on the site and has its handle. */
export interface Wanted {
	source: WpSource;
	field: WpNewField;
}

/** New fields for the end of a blueprint, and the handle that each source got. */
export function newFields(
	wanted: readonly Wanted[],
	{ there, reserved }: { there: readonly string[]; reserved: readonly string[] },
): { fields: RawField[]; handles: Record<string, string> } {
	const taken = new Set([...there, ...reserved, 'title', 'slug', OLD_URL]);
	const handles: Record<string, string> = {};
	const fields = wanted.map(({ source, field: { type, taxonomy } }): RawField => {
		const label = labelOf(source);
		const handle = freeHandle(label, taken);
		taken.add(handle);
		handles[source.id] = handle;
		const field = { handle, type, label };
		if (type === 'assets') return { ...field, container: ANY_CONTAINER, max: 1 };
		return type === 'taxonomy' ? { ...field, taxonomy } : field;
	});
	return { fields, handles };
}

/** The handle for a new taxonomy next to those that are there. */
export const taxonomyHandle = (label: string, there: readonly string[]): string =>
	freeHandle(label, new Set(there));
