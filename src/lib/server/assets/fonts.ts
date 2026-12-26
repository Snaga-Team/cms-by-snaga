import { open, readFile, stat } from 'node:fs/promises';
import { promisify } from 'node:util';
import { brotliDecompress } from 'node:zlib';
import type { FontFacts } from '../../asset-types.ts';
import { DamagedFileError } from './images.ts';

const unpack = promisify(brotliDecompress);

/** The largest fonts, for Chinese, take about half of it. A small file can claim to hold anything. */
const MAX_UNPACKED = 64 * 1024 * 1024;
const HEADER = 48;
/** More than any real font has. */
const MAX_TABLES = 256;

/** Names that WOFF2 writes as a number. The rest are only skipped, so they need no name. */
const knownTables = new Map([
	[1, 'head'],
	[5, 'name'],
	[6, 'OS/2'],
	[10, 'glyf'],
	[11, 'loca'],
	[47, 'fvar'],
]);
const OWN_NAME = 63;

/** Other formats of the same thing. People have them, so the answer says what to do. */
export async function isOtherFont(path: string): Promise<boolean> {
	await using file = await open(path);
	const { buffer, bytesRead } = await file.read(Buffer.alloc(4), 0, 4, 0);
	const head = buffer.toString('latin1', 0, bytesRead);
	return ['wOFF', 'OTTO', 'true', 'ttcf', '\0\x01\0\0'].includes(head);
}

/** What the font says about itself. Throws `DamagedFileError` if it cannot be read. */
export async function readFont(path: string): Promise<FontFacts> {
	try {
		if ((await stat(path)).size > MAX_UNPACKED) throw new Error('Too large');
		return describe(await tablesOf(await readFile(path)));
	} catch (error) {
		throw new DamagedFileError('Not a readable font', { cause: error });
	}
}

/** The tables that describe the font. WOFF2 packs them all as one stream, in the order of its list. */
async function tablesOf(file: Buffer): Promise<Map<string, Buffer>> {
	if (file.toString('latin1', 4, 8) === 'ttcf') throw new Error('A collection of fonts');
	if (file.readUInt32BE(8) !== file.length) throw new Error('Cut off');
	const count = file.readUInt16BE(12);
	const packed = file.readUInt32BE(20);
	if (count === 0 || count > MAX_TABLES) throw new Error('Wrong number of tables');

	let at = HEADER;
	/** Seven bits in each byte, the highest one says that there is more. */
	const readLength = () => {
		let value = 0;
		for (let index = 0; index < 5; index++) {
			const byte = file.readUInt8(at++);
			value = value * 128 + (byte & 127);
			if (byte < 128) return value;
		}
		throw new Error('Wrong length');
	};
	const places = new Map<string, { start: number; end: number }>();
	let total = 0;
	for (let index = 0; index < count; index++) {
		const flags = file.readUInt8(at++);
		const known = flags & 63;
		let name = knownTables.get(known) ?? '';
		if (known === OWN_NAME) {
			name = file.toString('latin1', at, at + 4);
			at += 4;
		}
		// Outlines are the other way round: 3 means that they are as they were.
		const isChanged = flags >> 6 !== (name === 'glyf' || name === 'loca' ? 3 : 0);
		const original = readLength();
		const length = isChanged ? readLength() : original;
		if (name && !isChanged) places.set(name, { start: total, end: total + length });
		total += length;
		if (total > MAX_UNPACKED) throw new Error('Too large when unpacked');
	}
	if (at + packed > file.length) throw new Error('Cut off');
	const data = await unpack(file.subarray(at, at + packed), { maxOutputLength: total });
	if (data.length !== total) throw new Error('Unpacked to another size');
	return new Map([...places].map(([name, { start, end }]) => [name, data.subarray(start, end)]));
}

const clampWeight = (value: number) => Math.min(1000, Math.max(1, Math.round(value)));

function describe(tables: Map<string, Buffer>): FontFacts {
	const about = tables.get('OS/2');
	const head = tables.get('head');
	if (!about || !head) throw new Error('A table is missing');
	const weight = clampWeight(about.readUInt16BE(4));
	// Italic or oblique. Some old fonts say it only in `head`.
	const isItalic = (about.readUInt16BE(62) & 0x201) !== 0 || (head.readUInt16BE(44) & 2) !== 0;
	const range = weightAxis(tables.get('fvar'));
	const family = familyName(tables.get('name'));
	return {
		...(family && { family }),
		minWeight: range?.min ?? weight,
		maxWeight: range?.max ?? weight,
		style: isItalic ? 'italic' : 'normal',
	};
}

/** Of a variable font. */
function weightAxis(table: Buffer | undefined): { min: number; max: number } | undefined {
	if (!table) return undefined;
	const start = table.readUInt16BE(4);
	const count = table.readUInt16BE(8);
	const size = table.readUInt16BE(10);
	for (let index = 0; index < count; index++) {
		const at = start + index * size;
		if (table.toString('latin1', at, at + 4) !== 'wght') continue;
		const min = clampWeight(table.readInt32BE(at + 4) / 65536);
		const max = clampWeight(table.readInt32BE(at + 12) / 65536);
		if (min > max) throw new Error('Wrong range of weights');
		return { min, max };
	}
	return undefined;
}

const ENGLISH = 0x409;
const MAX_FAMILY = 100;

/** Undefined when the names were removed to make the file smaller. */
function familyName(table: Buffer | undefined): string | undefined {
	if (!table) return undefined;
	const count = table.readUInt16BE(2);
	const texts = table.readUInt16BE(4);
	let best: { rank: number; name: string } | undefined;
	for (let index = 0; index < count; index++) {
		const at = 6 + index * 12;
		const [platform, , language, kind, length, offset] = [0, 2, 4, 6, 8, 10].map((step) =>
			table.readUInt16BE(at + step),
		) as [number, number, number, number, number, number];
		// 16 is the whole family. 1 can have the weight in it: “Urbanist Light”.
		if (kind !== 16 && kind !== 1) continue;
		const bytes = table.subarray(texts + offset, texts + offset + length);
		const text =
			platform === 1
				? bytes.toString('latin1')
				: Buffer.from(bytes.subarray(0, bytes.length & ~1))
						.swap16()
						.toString('utf16le');
		const name = [...text.replace(/\p{C}/gu, '').trim()].slice(0, MAX_FAMILY).join('');
		const rank =
			(kind === 16 ? 4 : 0) +
			(platform === 3 && language === ENGLISH ? 2 : 0) +
			(platform === 1 ? 0 : 1);
		if (name && (!best || rank > best.rank)) best = { rank, name };
	}
	return best?.name;
}
