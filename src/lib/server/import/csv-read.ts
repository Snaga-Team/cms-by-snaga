/** Why the whole file is refused. The text is for the person. */
export class ImportFileError extends Error {
	override name = 'ImportFileError';
}

export interface CsvRecord {
	/** Row in a table program. */
	row: number;
	cells: string[];
}
export interface CsvFile {
	encoding: string;
	separator: string;
	records: CsvRecord[];
}

const SAVE_AS_UTF8 = 'Save the file as “CSV UTF-8” and try again.';

/** Excel saves "CSV" in the code page of the computer, and that follows the language. */
const codePages: Record<string, string> = {
	windows1250: 'pl cs sk hu ro hr sl bs sq',
	windows1251: 'uk ru bg be sr mk',
	windows1253: 'el',
	windows1254: 'tr az',
	windows1255: 'he',
	windows1256: 'ar fa ur',
	windows1257: 'lt lv et',
	windows1258: 'vi',
	// One byte is not one letter there, so nothing shows that the guess is wrong.
	unclear: 'ja zh ko',
};
const codePageOf = (locale: string) => {
	const [language] = locale.split('-');
	const found = Object.entries(codePages).find(([, all]) => all.split(' ').includes(language!));
	return (found?.[0] ?? 'windows1252').replace('windows', 'windows-');
};

/** Text of another code page turns into letters that nobody writes next to each other. */
function looksWrong(text: string, codePage: string): boolean {
	if (/[\u0000-\u0008\u000e-\u001f\u0080-\u009f\ufffd]/.test(text)) return true;
	const words = (text.match(/\p{L}+/gu) ?? []).filter((word) => /[^\u0000-\u007f]/.test(word));
	if (words.length === 0) return false;
	const isOdd = /125[13456]/.test(codePage)
		? // Latin letters with one of another alphabet among them. Turkish is Latin itself.
			(word: string) => codePage !== 'windows-1254' && /[a-z]/i.test(word)
		: (word: string) => (word.match(/[^\u0000-\u007f]/g)?.length ?? 0) > word.length / 2;
	// A short word such as "à" is all accents.
	const long = words.filter((word) => word.length > 2);
	return long.filter(isOdd).length > long.length / 5;
}

function decode(bytes: Uint8Array, locale: string): { text: string; encoding: string } {
	const [a, b, c, d] = bytes;
	if (a === 0x50 && b === 0x4b && c === 3 && d === 4) {
		throw new ImportFileError(`This is an Excel workbook or an archive. ${SAVE_AS_UTF8}`);
	}
	const read = (encoding: string) => new TextDecoder(encoding, { fatal: true }).decode(bytes);
	const marked = a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff && 'utf-16be';
	try {
		const text = read(marked || 'utf-8');
		if (!text.includes('\u0000')) return { text, encoding: marked ? 'UTF-16' : 'UTF-8' };
	} catch {
		// Not this one.
	}
	const codePage = codePageOf(locale);
	if (!marked && !codePage.includes('unclear')) {
		const text = read(codePage);
		if (!looksWrong(text, codePage)) {
			return { text, encoding: codePage.replace('windows', 'Windows') };
		}
	}
	throw new ImportFileError(`The encoding of the file is not clear. ${SAVE_AS_UTF8}`);
}

/** `most`: stop after so many records. */
function split(text: string, separator: string, most = Infinity): CsvRecord[] {
	const records: CsvRecord[] = [];
	let cells: string[] = [];
	let at = 0;
	const { length } = text;
	const finish = () => {
		records.push({ row: records.length + 1, cells });
		cells = [];
	};
	while (at < length && records.length < most) {
		let cell = '';
		if (text[at] === '"') {
			const row = records.length + 1;
			for (at++; ; at++) {
				const end = text.indexOf('"', at);
				if (end < 0) {
					throw new ImportFileError(
						`The file is cut off, or a quote in row ${row} is not closed. Export it again.`,
					);
				}
				cell += text.slice(at, end);
				at = end + 1;
				if (text[at] !== '"') break;
				cell += '"';
			}
			if (at < length && text[at] !== separator && text[at] !== '\n' && text[at] !== '\r') {
				throw new ImportFileError(
					`Row ${row} has text after a closing quote. Write a quote inside a cell twice: "".`,
				);
			}
		} else {
			const start = at;
			while (at < length && text[at] !== separator && text[at] !== '\n' && text[at] !== '\r') at++;
			cell = text.slice(start, at);
		}
		cells.push(cell);
		if (text[at] === separator) {
			at++;
			// The last cell of a file without a line break at its end.
			if (at === length) cells.push('');
			else continue;
		} else if (text[at] === '\r' && text[at + 1] === '\n') at += 2;
		else at++;
		finish();
	}
	return records;
}

const separators = { ',': 'comma', ';': 'semicolon', '\t': 'tab' };

/** `locale` of the content says which code page an old Excel file has. */
export function readCsv(bytes: Uint8Array, locale: string): CsvFile {
	const { text, encoding } = decode(bytes, locale);
	if (!text.trim()) throw new ImportFileError('The file is empty.');
	const widthWith = (separator: string) => {
		try {
			return split(text, separator, 1)[0]!.cells.length;
		} catch {
			return 0;
		}
	};
	const separator = Object.keys(separators).reduce((best, next) =>
		widthWith(next) > widthWith(best) ? next : best,
	);
	const all = split(text, separator);
	const isBlank = ({ cells }: CsvRecord) => cells.every((cell) => !cell.trim());
	const records = all.filter((record) => !isBlank(record));
	const last = all.at(-1)!;
	// A table program writes every cell and ends the line.
	if (!/[\r\n]$/.test(text) && last.cells.length < records[0]!.cells.length) {
		throw new ImportFileError(`The file is cut off in row ${last.row}. Export it again.`);
	}
	return { encoding, separator: separators[separator as keyof typeof separators], records };
}
