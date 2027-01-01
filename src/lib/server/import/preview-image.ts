import sharp, { type Metadata } from 'sharp';
import { createDownload, DownloadError, type Download } from './download.ts';

/** Where the site asks for a picture of an old site that is not brought yet. Only a preview gets it. */
export const IMAGE_PATH = '/_import-images/';
export const isImportImage = (pathname: string): boolean => pathname.startsWith(IMAGE_PATH);
/** The stand-in name of a picture, as the text of the import has it. */
export const importImageSrc = (standIn: string): string => `${IMAGE_PATH}${standIn}`;
export const standInOf = (pathname: string): string | undefined => {
	const name = pathname.slice(IMAGE_PATH.length);
	return /^[0-9a-f]{12}$/.test(name) ? name : undefined;
};

/** Bytes. A picture of a page is not bigger than this. */
export const MOST_BYTES = 10 * 1024 * 1024;
/** What the site can show. SVG is left out: it can carry scripts. */
const FORMATS = new Set(['jpeg', 'png', 'webp', 'gif']);

export interface PreviewImage {
	bytes: Buffer;
	format: string;
	width: number;
	height: number;
}

let fetcher: Download | undefined;

/** The page asks for the size of a picture, and the browser for the picture right after that. */
const KEPT_FOR = 60_000;
const MOST_KEPT = 30;
const kept = new Map<string, Promise<PreviewImage>>();

/** The same picture once for a short while. Only in memory, and a failure is not kept. */
export function previewImage(url: string): Promise<PreviewImage> {
	const known = kept.get(url);
	if (known) return known;
	const image = fetchPreviewImage(url);
	kept.set(url, image);
	const forget = () => kept.get(url) === image && kept.delete(url);
	image.catch(forget);
	setTimeout(forget, KEPT_FOR).unref();
	if (kept.size > MOST_KEPT) kept.delete(kept.keys().next().value!);
	return image;
}

/**
 * Reads one picture of an old site for a preview, through the same checks as the transfer: https
 * only, no internal networks, a limit on redirects and on size. Nothing is saved. Throws `DownloadError`.
 */
export async function fetchPreviewImage(
	url: string,
	download: Download = (fetcher ??= createDownload()),
): Promise<PreviewImage> {
	const stop = new AbortController();
	const stream = await download(url, stop.signal);
	const reader = stream.getReader();
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			size += value.length;
			if (size > MOST_BYTES) {
				throw new DownloadError('The picture is bigger than the limit');
			}
			chunks.push(value);
		}
	} catch (error) {
		stop.abort();
		await reader.cancel().catch(() => undefined);
		throw error;
	}
	const bytes = Buffer.concat(chunks);
	let meta: Metadata;
	try {
		meta = await sharp(bytes).metadata();
	} catch {
		throw new DownloadError('The file is not a picture');
	}
	const { format, width, height } = meta;
	if (!format || !FORMATS.has(format) || !width || !height) {
		throw new DownloadError('The file is not a picture that the site can show');
	}
	return { bytes, format, width, height };
}

/** The answer with the picture. Never kept: a failure is a missing picture, and the page goes on. */
export async function serveImportImage(url: string, download?: Download): Promise<Response> {
	try {
		const { bytes, format } = await (download
			? fetchPreviewImage(url, download)
			: previewImage(url));
		return new Response(new Uint8Array(bytes), {
			headers: {
				'content-type': `image/${format}`,
				'content-length': `${bytes.length}`,
				'cache-control': 'private, no-store',
				'x-content-type-options': 'nosniff',
			},
		});
	} catch {
		return new Response('Not found', { status: 404 });
	}
}
