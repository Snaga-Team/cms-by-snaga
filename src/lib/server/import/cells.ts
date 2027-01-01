import type { Field } from '../blueprints/blueprint-schema.ts';
import type { ImportProblem } from './import-types.ts';
import type { Names } from './lookups.ts';
import { richTextFeatures } from '../../rich-text.ts';
import { describeLost, fileAddress, fromMarkdown } from './to-rich-text.ts';

export type CellProblem = Pick<ImportProblem, 'level' | 'message' | 'fix'>;
export interface Cell {
	value?: unknown;
	problems: CellProblem[];
	/** Addresses of files that the import brings to Assets, see `value` for those already there. */
	downloads?: string[];
}

export const OLD_URL = 'old_url';
/** Between several values in one cell. */
const BETWEEN = '|';
/** Parsing takes longer than the text grows. */
const MOST_LETTERS = 200_000;

const good = (value: unknown): Cell => ({ value, problems: [] });
const bad = (message: string, fix?: string): Cell => ({
	problems: [{ level: 'error', message, fix }],
});
const shorten = (text: string) => (text.length > 60 ? `${text.slice(0, 60)}…` : text);
const quote = (text: string) => `“${shorten(text)}”`;
const listed = (values: string[]) =>
	values.length > 8 ? `${values.slice(0, 8).join(', ')}, …` : values.join(', ');

const partsOf = (text: string) => [
	...new Set(
		text
			.split(BETWEEN)
			.map((part) => part.trim())
			.filter(Boolean),
	),
];

const EXCEL = 'A table program can change it by itself: give the column the format Text.';

function optionCell(options: { value: string; label: string }[], parts: string[]): Cell {
	const problems = parts
		.filter((part) => !options.some(({ value }) => value === part))
		.map((part): CellProblem => {
			const near = options.find(({ value, label }) =>
				[value, label].some((one) => one.toLowerCase() === part.toLowerCase()),
			);
			return {
				level: 'error',
				message: `${quote(part)} is not an option`,
				fix: near
					? `Write ${near.value}.`
					: `Use one of: ${listed(options.map(({ value }) => value))}.`,
			};
		});
	return problems.length > 0 ? { problems } : good(parts);
}

function namedCell(
	parts: string[],
	names: Names,
	/** What it is called, and the value of a field that has it. */
	thing: 'term' | 'entry' | 'file',
	use: (id: string) => object,
): Cell {
	const problems: CellProblem[] = [];
	const value = parts.flatMap((part) => {
		const found = names.find(part);
		if (found.length === 1) return [use(found[0]!.id)];
		const suggested = names.suggest(part);
		problems.push(
			found.length > 1
				? {
						level: 'error',
						message: `${quote(part)} fits more than one ${thing}`,
						fix: `Use one of: ${listed(found.map(({ name }) => name))}.`,
					}
				: {
						level: 'error',
						message: `There is no ${thing} ${quote(part)}`,
						fix: suggested
							? `Write ${suggested}.`
							: thing === 'file'
								? 'Upload it to Assets first, or write its https:// address.'
								: `Create the ${thing} first, or remove it from the cell.`,
					},
		);
		return [];
	});
	return { value, problems };
}

function assetsCell(field: Extract<Field, { type: 'assets' }>, text: string, names: Names): Cell {
	const parts = partsOf(text);
	const isAddress = (part: string) => /^[a-z][a-z0-9+.-]*:/i.test(part) || part.startsWith('//');
	const cell = namedCell(
		parts.filter((part) => !isAddress(part)),
		names,
		'file',
		(asset) => ({ asset }),
	);
	const downloads: string[] = [];
	for (const part of parts.filter(isAddress)) {
		const url = fileAddress(part);
		if (url) {
			downloads.push(url);
		} else {
			cell.problems.push({
				level: 'error',
				message: `${quote(part)} is not an address of a file on the web`,
				fix: 'Write a full address that starts with https://.',
			});
		}
	}
	const { max = Infinity } = field;
	if (parts.length > max) {
		cell.problems.push({
			level: 'error',
			message: `${parts.length} files, but the field takes at most ${max}`,
			fix: 'Remove the extra ones.',
		});
	}
	return { ...cell, downloads };
}

const digits = /^-?\d+(\.\d+)?$/;

/** Reads one cell that is not empty. `names` is there for the fields that name other things. */
export function readCell(field: Field, raw: string, names: Names | undefined): Cell {
	// The sign that keeps a table program from running the cell, see `csv.ts`.
	const text = raw.replace(/^'(?= *[=+\-@])/, '').trim();
	switch (field.type) {
		case 'text':
			return /[\r\n]/.test(text)
				? bad('The text has several lines', 'Put it on one line.')
				: good(text);
		case 'textarea':
			return good(text.replace(/\r\n?/g, '\n'));
		case 'rich_text': {
			if (text.length > MOST_LETTERS) {
				return bad(`The text is longer than ${MOST_LETTERS.toLocaleString('en')} characters`);
			}
			const allowed: readonly string[] = field.allow ?? richTextFeatures;
			const { value, lost, images } = fromMarkdown(text, { images: allowed.includes('image') });
			return {
				value,
				downloads: images,
				problems: describeLost(lost).map((one) => ({ level: 'warning', ...one })),
			};
		}
		case 'number': {
			if (digits.test(text)) return good(Number(text));
			const fixed = text.replace(',', '.');
			return bad(
				`${quote(text)} is not a number`,
				digits.test(fixed) ? `Write ${fixed}.` : 'Write only digits, such as 12.5.',
			);
		}
		case 'toggle':
			return /^(true|false)$/i.test(text)
				? good(text.toLowerCase() === 'true')
				: bad(`${quote(text)} is not on or off`, 'Write true or false.');
		case 'date':
			return /^\d{4}-\d{2}-\d{2}$/.test(text)
				? good(text)
				: bad(`${quote(text)} is not a date`, `Write it as 2026-12-29. ${EXCEL}`);
		case 'time': {
			const [, hours, minutes] = /^(\d{1,2}):(\d{2})(?::00)?$/.exec(text) ?? [];
			return hours
				? good(`${hours.padStart(2, '0')}:${minutes}`)
				: bad(`${quote(text)} is not a time`, 'Write it as 14:30.');
		}
		case 'datetime': {
			const [, date, hours, minutes] =
				/^(\d{4}-\d{2}-\d{2})[T ](\d{1,2}):(\d{2})(?::00)?$/.exec(text) ?? [];
			return date
				? good(`${date}T${hours!.padStart(2, '0')}:${minutes}`)
				: bad(`${quote(text)} is not a date and time`, `Write it as 2026-12-29 14:30. ${EXCEL}`);
		}
		case 'color':
			return good(text);
		case 'radio':
		case 'select':
		case 'checkboxes': {
			const several = field.type === 'checkboxes' || (field.type === 'select' && field.multiple);
			const cell = optionCell(field.options, several ? partsOf(text) : [text]);
			return several || !cell.value ? cell : good((cell.value as string[])[0]);
		}
		case 'taxonomy':
			return namedCell(partsOf(text), names!, 'term', (term) => ({ term }));
		case 'entries':
			return namedCell(partsOf(text), names!, 'entry', (entry) => ({ entry }));
		case 'assets':
			return assetsCell(field, text, names!);
		default:
			throw new Error(`No column for a field of type ${field.type}`);
	}
}

/** Where the entry was on the old site. */
export function readOldUrl(raw: string): Cell {
	const text = raw.trim();
	const isPath = /^\/(?![/\\])[^\s\\]*$/.test(text);
	const isFull = /^https?:\/\/[^\s/\\]+\.[^\s\\]*$/i.test(text) && URL.canParse(text);
	return isPath || isFull
		? good(text)
		: bad(
				`${quote(text)} is not an address of a page`,
				'Write it as /blog/first-post or https://old-site.com/blog/first-post.',
			);
}
