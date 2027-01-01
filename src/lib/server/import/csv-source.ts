import { setImmediate } from 'node:timers/promises';
import type { Access } from '../access/access-types.ts';
import type { Project } from '../content/entry-types.ts';
import type { Collection } from '../storage/collections.ts';
import { OLD_URL, readCell, readOldUrl } from './cells.ts';
import { checkCandidates, type Candidate, type Checked } from './check.ts';
import { cutText } from './preview.ts';
import { ImportFileError, readCsv, type CsvFile, type CsvRecord } from './csv-read.ts';
import { EXAMPLE_TITLE, openTarget, requiredColumns, type Target } from './template.ts';

export const MOST_ROWS = 10_000;

const listed = (names: string[]) => names.map((name) => `“${name.slice(0, 60)}”`).join(', ');

/** Position of each column. The file is refused when they are not those of the template. */
function readHead(target: Target, records: readonly CsvRecord[]): Map<string, number> {
	const [head, ...rows] = records as [CsvRecord, ...CsvRecord[]];
	const known = new Set([
		...target.fields.map(({ handle }) => handle),
		...(target.hasOldUrl ? [OLD_URL] : []),
	]);
	const places = new Map<string, number>();
	const strange: string[] = [];
	const repeated: string[] = [];
	head.cells.forEach((cell, index) => {
		const name = cell.trim().toLowerCase();
		if (!name) {
			if (rows.some(({ cells }) => cells[index]?.trim())) {
				throw new ImportFileError(`Column ${index + 1} has values but no name in the first row.`);
			}
		} else if (!known.has(name)) strange.push(cell.trim());
		else if (places.has(name)) repeated.push(name);
		else places.set(name, index);
	});
	const missing = requiredColumns(target).filter((name) => !places.has(name));
	const reasons = [
		strange.length > 0 && `The template has no such columns: ${listed(strange)}.`,
		repeated.length > 0 && `These columns are there twice: ${listed(repeated)}.`,
		missing.length > 0 && `Required columns are missing: ${listed(missing)}.`,
	].filter((reason) => reason !== false);
	if (reasons.length > 0) {
		throw new ImportFileError(`${reasons.join(' ')} Use the first row of the template as it is.`);
	}
	return places;
}

function readRow(target: Target, places: Map<string, number>, record: CsvRecord, width: number) {
	const candidate: Candidate = { row: record.row, data: {}, problems: [], downloads: {} };
	const { data, problems, downloads } = candidate;
	if (record.cells.slice(width).some((cell) => cell.trim())) {
		problems.push({
			column: '',
			level: 'error',
			message: 'The row has more cells than there are columns',
			fix: 'Put cells that have a separator inside in double quotes.',
		});
	}
	for (const field of target.fields) {
		const { handle } = field;
		const text = record.cells[places.get(handle) ?? -1] ?? '';
		if (!text.trim()) continue;
		const cell = readCell(field, text, target.names.get(handle));
		problems.push(...cell.problems.map((problem) => ({ column: handle, ...problem })));
		if (cell.downloads?.length) downloads[handle] = cell.downloads;
		if (cell.value !== undefined) data[handle] = cell.value;
	}
	const old = target.hasOldUrl ? record.cells[places.get(OLD_URL) ?? -1] : undefined;
	if (old?.trim()) {
		const cell = readOldUrl(old);
		problems.push(...cell.problems.map((problem) => ({ column: OLD_URL, ...problem })));
		candidate.oldUrl = cell.value as string | undefined;
	}
	candidate.from = {};
	for (const { handle } of target.fields) {
		const text = record.cells[places.get(handle) ?? -1]?.trim();
		if (text) candidate.from[handle] = cutText(text);
	}
	return candidate;
}

export interface CheckedCsv extends Checked, Omit<CsvFile, 'records'> {
	/** First titles, to see that the letters are right. */
	titles: string[];
}

/** Throws `ImportFileError` for a file that is refused as a whole. Writes nothing. */
export async function checkCsv(
	project: Project,
	access: Access,
	userId: string,
	{ collection, locale }: { collection: Collection; locale: string },
	bytes: Uint8Array,
	/** The import that goes on. */
	importId?: string | undefined,
): Promise<CheckedCsv> {
	const { encoding, separator, records } = readCsv(bytes, locale);
	const target = await openTarget(project, access, collection, locale);
	const places = readHead(target, records);
	const title = places.get('title')!;
	const rows = records.slice(1).filter(({ cells }) => cells[title]?.trim() !== EXAMPLE_TITLE);
	if (rows.length === 0) throw new ImportFileError('The file has no rows to import.');
	if (rows.length > MOST_ROWS) {
		const most = MOST_ROWS.toLocaleString('en');
		throw new ImportFileError(`The file has more than ${most} rows. Split it into several files.`);
	}
	const candidates: Candidate[] = [];
	for (const [index, record] of rows.entries()) {
		if (index % 25 === 24) await setImmediate();
		candidates.push(readRow(target, places, record, records[0]!.cells.length));
	}
	const checked = await checkCandidates(target, candidates, userId, { importId });
	const titles = candidates.map(({ data }) => data.title).filter((one) => typeof one === 'string');
	return { ...checked, encoding, separator, titles: titles.slice(0, 5) };
}
