import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { open, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import sharp from 'sharp';
import { z } from 'zod';
import { isImage, type AssetType } from '../../asset-types.ts';
import {
	heightFor,
	siteSize,
	type Crop,
	imageFormats,
	LONGEST_EDGE,
	QUALITY,
	SOCIAL_SIZE,
	type ImageEdit,
	type ImageFormat,
	type Size,
} from '../../image-edit.ts';
import { listFiles, writeFileAtomic } from '../storage/files.ts';

/** The preset Web, and what the library shows. Neither enlarges a small picture. */
const presets = {
	web: { edge: LONGEST_EDGE, quality: QUALITY },
	thumb: { edge: 480, quality: 70 },
} as const;
type Preset = keyof typeof presets;
/** `w800` is as wide as its name says, for `srcset`. */
export type Variant = Preset | `w${number}` | SocialVariant;
/** A part for social networks: `social-<x>-<y>-<width>-<height>`, in pixels of the full size. */
export type SocialVariant = `social-${number}-${number}-${number}-${number}`;
export const socialVariant = ({ x, y, width, height }: Crop): SocialVariant =>
	`social-${x}-${y}-${width}-${height}`;
/** Not every social network takes WebP. Nothing else is made in JPEG. */
export type VariantFormat = ImageFormat | 'jpeg';
export const isPreset = (name: string): name is Preset => Object.hasOwn(presets, name);

const publicWidths = [480, 800, 1200, 1600];

/** Versions that the site can ask for, by width. The last one is the picture in its full size. */
export function publicVariants({ width }: Size): Map<number, Variant> {
	const smaller = publicWidths.filter((step) => step < width);
	return new Map<number, Variant>([
		...smaller.map((step) => [step, `w${step}`] as const),
		[width, 'web'],
	]);
}

const pixels = z.number().int().positive();
const percent = z.number().int().min(0).max(100);
/** Whether it fits a certain original, `editProblem` tells. */
export const editSchema = z.strictObject({
	crop: z.strictObject({
		x: z.number().int().nonnegative(),
		y: z.number().int().nonnegative(),
		width: pixels,
		height: pixels,
	}),
	width: pixels,
	format: z.enum(Object.keys(imageFormats) as [ImageFormat]),
	quality: percent.min(1),
	focus: z.strictObject({ x: percent, y: percent }),
});

/**
 * Names what people see: the original and what was done to it. Without an edit it is the hash of the
 * original. The focus changes no pixel, so it is not a part of it.
 */
export function lookOf({ hash, edit }: { hash: string; edit?: ImageEdit | undefined }): string {
	if (!edit) return hash;
	const { crop, width, format, quality } = edit;
	const parts = [hash, crop.x, crop.y, crop.width, crop.height, width, format, quality];
	return createHash('sha256').update(parts.join(' ')).digest('hex');
}

export const hashPattern = /^[0-9a-f]{64}$/;

/** The file is not what it looks like: cut off, damaged or too large to decode. */
export class DamagedFileError extends Error {}

/** The format by contents. The name and the type sent by the browser prove nothing. */
export async function detectType(path: string): Promise<AssetType | undefined> {
	await using file = await open(path);
	const { buffer, bytesRead } = await file.read(Buffer.alloc(32), 0, 32, 0);
	const head = buffer.toString('latin1', 0, bytesRead);
	if (head.startsWith('\xff\xd8\xff')) return 'jpeg';
	if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'png';
	if (/^GIF8[79]a/.test(head)) return 'gif';
	if (/^RIFF[^]{4}WEBP/.test(head)) return 'webp';
	if (/^[^]{4}ftypavi[fs]/.test(head)) return 'avif';
	if (head.startsWith('%PDF-')) return 'pdf';
	if (head.startsWith('wOF2')) return 'woff2';
	return undefined;
}

/** Can be made again from the original at any time, so it stays out of Git. */
const variantPath = (root: string, look: string, variant: Variant, format: VariantFormat) =>
	join(root, 'data/images', look, `${variant}.${format}`);

/** An original that came from another disk. It goes with the versions made from it. */
export const originalCopy = (root: string, hash: string) =>
	join(root, 'data/images', hash, 'original');

export async function hashOfFile(path: string): Promise<string> {
	const hash = createHash('sha256');
	await pipeline(createReadStream(path), hash);
	return hash.digest('hex');
}

let lastJob: Promise<unknown> = Promise.resolve();
/** One picture at a time: a large one takes hundreds of megabytes while it is decoded. */
function inImageQueue<T>(job: () => Promise<T>): Promise<T> {
	const result = lastJob.then(job);
	lastJob = result.catch(() => undefined);
	return result;
}

/** Undefined for a file that is not a picture. Throws `DamagedFileError` if it cannot be read. */
export async function readDimensions(
	path: string,
	type: AssetType,
): Promise<{ width: number; height: number } | undefined> {
	if (!isImage(type)) return undefined;
	try {
		// As people see it: cameras store a turned picture and a note how to turn it back.
		const { autoOrient } = await sharp(path).metadata();
		return { width: autoOrient.width, height: autoOrient.height };
	} catch (error) {
		throw new DamagedFileError('Not a readable picture', { cause: error });
	}
}

export const isAnimated = async (path: string) => ((await sharp(path).metadata()).pages ?? 1) > 1;

/** The default of 4 takes about eight times longer and gives files of the same size. */
const AVIF_EFFORT = 3;

/** From the original too, so a cut picture is not compressed twice. */
async function makeSocial(
	source: string,
	edit: ImageEdit | undefined,
	variant: SocialVariant,
): Promise<Buffer<ArrayBuffer>> {
	const [x, y, width, height] = variant.split('-').slice(1).map(Number) as [
		number,
		number,
		number,
		number,
	];
	const image = sharp(source, { autoOrient: true });
	const { autoOrient } = await image.metadata();
	const whole = edit?.crop ?? { x: 0, y: 0, width: autoOrient.width, height: autoOrient.height };
	const size = siteSize(whole, edit);
	const scaleX = whole.width / size.width;
	const scaleY = whole.height / size.height;
	const left = Math.min(Math.round(x * scaleX), whole.width - 1);
	const top = Math.min(Math.round(y * scaleY), whole.height - 1);
	const result = Math.min(width, SOCIAL_SIZE.width);
	const made = image
		.extract({
			left: whole.x + left,
			top: whole.y + top,
			width: Math.min(Math.max(1, Math.round(width * scaleX)), whole.width - left),
			height: Math.min(Math.max(1, Math.round(height * scaleY)), whole.height - top),
		})
		.resize({ width: result, height: heightFor({ width, height }, result), fit: 'fill' })
		// JPEG has no transparency.
		.flatten({ background: 'white' })
		.jpeg({ quality: edit?.quality ?? QUALITY });
	return (await made.toBuffer()) as Buffer<ArrayBuffer>;
}
const isSocial = (variant: Variant): variant is SocialVariant => variant.startsWith('social-');

async function makeVariant(
	source: string,
	edit: ImageEdit | undefined,
	variant: Variant,
	format: VariantFormat,
): Promise<Buffer<ArrayBuffer>> {
	if (isSocial(variant)) {
		return makeSocial(source, edit, variant).catch((error: unknown) => {
			throw new DamagedFileError('Not a readable picture', { cause: error });
		});
	}
	const { edge, quality } = isPreset(variant)
		? presets[variant]
		: { edge: undefined, quality: presets.web.quality };
	// AVIF holds one frame only.
	const animated = variant !== 'thumb' && format === 'webp';
	try {
		// Location and other camera data stay in the original only.
		const image = sharp(source, { animated, autoOrient: true });
		if (edit) {
			const { x: left, y: top, width, height } = edit.crop;
			image.extract({ left, top, width, height });
		}
		if (edit && variant === 'web') {
			image.resize({
				width: edit.width,
				height: heightFor(edit.crop, edit.width),
				fit: 'fill',
			});
		} else {
			image.resize({
				width: edge ?? Number(variant.slice(1)),
				height: edge,
				fit: 'inside',
				withoutEnlargement: true,
			});
		}
		const options = { quality: variant === 'thumb' ? quality : (edit?.quality ?? quality) };
		const made =
			format === 'avif' ? image.avif({ ...options, effort: AVIF_EFFORT }) : image.webp(options);
		return (await made.toBuffer()) as Buffer<ArrayBuffer>;
	} catch (error) {
		throw new DamagedFileError('Not a readable picture', { cause: error });
	}
}

/** What an edit would give, in full size. Undefined when nobody waits for it any more. */
export const renderEdit = (
	source: string,
	edit: ImageEdit,
	signal: AbortSignal,
): Promise<Buffer<ArrayBuffer> | undefined> =>
	inImageQueue(async () =>
		signal.aborted ? undefined : makeVariant(source, edit, 'web', edit.format),
	);

export interface Contents {
	hash: string;
	edit?: ImageEdit | undefined;
}

/** Makes what is missing. Also proves that the whole picture can be decoded. */
export function prepareVariants(
	root: string,
	source: string,
	contents: Contents,
	wanted: { variant: Variant; format: VariantFormat }[] = [
		{ variant: 'web', format: 'webp' },
		{ variant: 'thumb', format: 'webp' },
	],
): Promise<void> {
	const look = lookOf(contents);
	return inImageQueue(async () => {
		for (const { variant, format } of wanted) {
			if (await readVariant(root, look, variant, format)) continue;
			const image = await makeVariant(source, contents.edit, variant, format);
			await writeFileAtomic(variantPath(root, look, variant, format), image);
		}
	});
}

export async function readVariant(
	root: string,
	look: string,
	variant: Variant,
	format: VariantFormat,
): Promise<Buffer<ArrayBuffer> | undefined> {
	try {
		return await readFile(variantPath(root, look, variant, format));
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
		throw error;
	}
}

/** Everything in `data/images` that can be made again from an original that the library has. */
async function listVariants(root: string): Promise<string[]> {
	const folder = join(root, 'data/images');
	const paths: string[] = [];
	for (const look of await listFiles(folder)) {
		for (const name of await listFiles(join(folder, look))) {
			// A copy from another disk: without it, pictures would need that disk to answer.
			if (name !== 'original') paths.push(join(folder, look, name));
		}
	}
	return paths;
}
export async function measureVariants(root: string): Promise<{ count: number; bytes: number }> {
	let [count, bytes] = [0, 0];
	for (const path of await listVariants(root)) {
		// It can be gone since the folder was listed.
		const size = await stat(path).then(
			(file) => file.size,
			() => undefined,
		);
		if (size === undefined) continue;
		count++;
		bytes += size;
	}
	return { count, bytes };
}
/** In the queue, so that a picture is not removed while it is being made. */
export const clearVariants = (root: string): Promise<void> =>
	inImageQueue(async () => {
		for (const path of await listVariants(root)) await rm(path, { force: true });
	});

/** When no file looks like this any more. */
export const removeVariants = (root: string, look: string) =>
	rm(join(root, 'data/images', look), { recursive: true, force: true });
