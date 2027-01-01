import { elementsIn, isComposition, textsIn } from '../../composition.ts';
import { imagesIn, isRichText, stubsIn } from '../../rich-text.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { ReadyRow } from './check.ts';
import type { NewTerm, ImportPart } from './run.ts';
import type { PreviewEntry, PreviewField, PreviewView } from './import-types.ts';

/** Longer texts of the source are cut: a preview shows what is there, not the whole thing. */
export const MOST_SHOWN = 200;

/** One line of what the source says, cut for a preview. */
export function cutText(text: string): string {
	const flat = text.replace(/\s+/g, ' ').trim();
	return flat.length > MOST_SHOWN ? `${flat.slice(0, MOST_SHOWN - 1)}…` : flat;
}

const titleOf = (row: ReadyRow): string => {
	const { title } = row.data;
	return typeof title === 'string' && title ? title : (row.from?.title ?? '');
};

/** Entries that the import would write, in the order of the source. Writes nothing. */
export const entriesOf = (parts: readonly ImportPart[]): PreviewEntry[] =>
	parts.flatMap((part) =>
		part.ready.map((row) => ({
			key: row.source,
			title: titleOf(row),
			collection: part.collection.title,
			held: row.held,
		})),
	);

/** The text of a value as the draft shows it. Links to terms become the names of new terms. */
function draftText(value: unknown, terms: ReadonlyMap<string, string>): string {
	if (value === undefined || value === null) return '';
	if (typeof value === 'string') return value;
	if (typeof value === 'number' || typeof value === 'boolean') return String(value);
	const texts = isComposition(value) ? textsIn(value) : [];
	if (texts.length > 0) return cutText(texts.map((text) => draftText(text, terms)).join(' '));
	if (Array.isArray(value))
		return value
			.map((one) => draftText(one, terms))
			.filter(Boolean)
			.join(', ');
	if (typeof value !== 'object') return '';
	const node = value as Record<string, unknown>;
	if ('term' in node) return terms.get(String(node.term)) ?? String(node.term);
	if (node.type === 'doc' && Array.isArray(node.content)) {
		return cutText(node.content.map(textOf).filter(Boolean).join(' '));
	}
	return '';
}

/** The letters of a node of Rich Text: inline pieces run together, blocks are told apart by the caller. */
const textOf = (node: unknown): string => {
	if (!node || typeof node !== 'object') return '';
	const { text, content } = node as { text?: unknown; content?: unknown };
	if (typeof text === 'string') return text;
	return Array.isArray(content) ? content.map(textOf).join('') : '';
};

const PARTS = { image: 'picture', video: 'video', button: 'button' } as const;

/** What a text or a page has besides its words. */
function partsOf(value: unknown): string | undefined {
	if (!isRichText(value) && !isComposition(value)) return undefined;
	const texts = isRichText(value) ? [value] : textsIn(value);
	const elements = isComposition(value) ? elementsIn(value).map(({ node }) => node.component) : [];
	const amounts = Object.entries(PARTS).map(([component, name]) => {
		const own = elements.filter((one) => one === component).length;
		const inside = component === 'image' ? texts.flatMap((text) => imagesIn(text)).length : 0;
		return [own + inside, name] as const;
	});
	const stubs = texts.flatMap((text) => stubsIn(text)).length;
	const parts = [...amounts, [stubs, 'placeholder'] as const]
		.filter(([amount]) => amount > 0)
		.map(([amount, name]) => `${amount} ${name}${amount === 1 ? '' : 's'}`);
	return parts.length > 0 ? parts.join(', ') : undefined;
}

/** What the draft gets for one field, and why it may differ from the source. */
function fieldOf(row: ReadyRow, field: Field, terms: ReadonlyMap<string, string>): PreviewField {
	const { handle, label } = field;
	const value = row.data[handle];
	const files = row.downloads[handle] ?? [];
	// Files of a text are its pictures, and those are counted among its parts.
	const draft =
		value === undefined && files.length > 0
			? files.map((address) => cutText(basename(address))).join(', ')
			: draftText(value, terms);
	const texts = isRichText(value) ? [value] : isComposition(value) ? textsIn(value) : [];
	const stubs = [...new Set(texts.flatMap((text) => stubsIn(text)).map(({ name }) => name))];
	const notes = [
		...row.problems.filter(({ column }) => column === handle).map(({ message }) => message),
		...(files.length > 0 ? ['The files are downloaded during the import'] : []),
		...(stubs.length > 0 ? [`Placeholder: ${stubs.join(', ')}. Remove it to publish`] : []),
	];
	// A time is written for people, not for programs.
	const from = (row.from?.[handle] ?? '').replace(
		/^(\d{4}-\d\d-\d\d)T(\d\d:\d\d):\d\d(\.\d+)?Z$/,
		'$1 $2 UTC',
	);
	return {
		handle,
		label,
		source: row.names?.[handle] ?? (from ? handle : undefined),
		from,
		draft,
		parts: partsOf(value),
		note: notes.length > 0 ? `${notes.join('. ')}.` : undefined,
	};
}

const basename = (address: string) => {
	const path = address.split(/[?#]/)[0] ?? address;
	return path.slice(path.lastIndexOf('/') + 1) || address;
};

/**
 * The fields of one entry: what the source says, what the draft gets and the note. `undefined` when
 * the entry is not among those that the import would write.
 */
export function previewOf(
	parts: readonly ImportPart[],
	terms: readonly NewTerm[],
	key: string,
): Omit<PreviewView, 'page' | 'source' | 'oldPage'> | undefined {
	const names = new Map(terms.map(({ id, title }) => [id, title]));
	for (const part of parts) {
		const row = part.ready.find(({ source }) => source === key);
		if (!row) continue;
		const fields = part.fields.map((field) => fieldOf(row, field, names));
		const handles = new Set(part.fields.map(({ handle }) => handle));
		const notes = row.problems
			.filter(({ column }) => !handles.has(column))
			.map(({ message }) => message);
		const { title: collection } = part.collection;
		return { key, title: titleOf(row), collection, held: row.held, fields, notes };
	}
	return undefined;
}
