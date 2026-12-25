/** How the site gets a picture. The original never changes: every result is made from it. */
export interface ImageEdit {
	/** Part of the original, in its pixels, as people see it. */
	crop: Crop;
	/** Of the result, in pixels. The height follows from the crop. */
	width: number;
	format: ImageFormat;
	quality: number;
	/** What stays visible when a place cuts the picture. Percent of the crop. */
	focus: { x: number; y: number };
}
export interface Crop {
	x: number;
	y: number;
	width: number;
	height: number;
}
export interface Size {
	width: number;
	height: number;
}
export const imageFormats = { webp: 'WebP', avif: 'AVIF' } as const;
export type ImageFormat = keyof typeof imageFormats;

/** The preset Web: nothing larger gets to the site. */
export const LONGEST_EDGE = 2400;
export const QUALITY = 80;

/** Fits into the preset Web. A small picture stays as it is. */
export function fitSize({ width, height }: Size): Size {
	const scale = Math.min(1, LONGEST_EDGE / Math.max(width, height));
	return {
		width: Math.max(1, Math.round(width * scale)),
		height: Math.max(1, Math.round(height * scale)),
	};
}

export const heightFor = (crop: Size, width: number) =>
	Math.max(1, Math.round((width * crop.height) / crop.width));

/** The size on the site. */
export const siteSize = (original: Size, edit: ImageEdit | undefined): Size =>
	edit
		? { width: edit.width, height: heightFor(edit.crop, edit.width) }
		: fitSize({ width: original.width, height: original.height });

/** The same as no edit at all. */
export const plainEdit = ({ width, height }: Size): ImageEdit => ({
	crop: { x: 0, y: 0, width, height },
	width: fitSize({ width, height }).width,
	format: 'webp',
	quality: QUALITY,
	focus: { x: 50, y: 50 },
});

export function sameEdit(a: ImageEdit, b: ImageEdit): boolean {
	const list = ({ crop, width, format, quality, focus }: ImageEdit) =>
		[crop.x, crop.y, crop.width, crop.height, width, format, quality, focus.x, focus.y].join();
	return list(a) === list(b);
}

/** Why the edit is impossible for this original. */
export function editProblem({ crop, width }: ImageEdit, original: Size): string | undefined {
	if (crop.x + crop.width > original.width || crop.y + crop.height > original.height) {
		return 'The crop is outside the picture';
	}
	if (width > fitSize(crop).width) return 'The result is larger than the crop';
	return undefined;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

/** Another crop. A result that was as large as possible stays so. */
export function withCrop(edit: ImageEdit, crop: Crop): ImageEdit {
	const largest = fitSize(crop).width;
	const wasLargest = edit.width === fitSize(edit.crop).width;
	return { ...edit, crop, width: wasLargest ? largest : Math.min(edit.width, largest) };
}

/** The largest part with these proportions around the middle of the crop. */
export function fitRatio(crop: Crop, ratio: number, original: Size): Crop {
	const width = Math.max(1, Math.round(Math.min(original.width, original.height * ratio)));
	const height = clamp(Math.round(width / ratio), 1, original.height);
	return moveTo(
		{ width, height, x: 0, y: 0 },
		crop.x + (crop.width - width) / 2,
		crop.y + (crop.height - height) / 2,
		original,
	);
}

/** The same size at another place, never outside the picture. */
export function moveTo(crop: Crop, x: number, y: number, original: Size): Crop {
	return {
		...crop,
		x: clamp(Math.round(x), 0, original.width - crop.width),
		y: clamp(Math.round(y), 0, original.height - crop.height),
	};
}

/** `[left or right, top or bottom]`, 0 or 1. */
export type Corner = readonly [0 | 1, 0 | 1];
const SMALLEST = 16;

/** Moves one corner by some pixels of the original. The opposite one stays. */
export function resizeCrop(
	{ x, y, width, height }: Crop,
	[right, bottom]: Corner,
	dx: number,
	dy: number,
	ratio: number | undefined,
	original: Size,
): Crop {
	const roomX = right ? original.width - x : x + width;
	const roomY = bottom ? original.height - y : y + height;
	let nextWidth = clamp(width + (right ? dx : -dx), Math.min(SMALLEST, roomX), roomX);
	let nextHeight = clamp(height + (bottom ? dy : -dy), Math.min(SMALLEST, roomY), roomY);
	if (ratio) {
		// The direction in which the person moved further decides.
		const byWidth = Math.abs(nextWidth - width) >= Math.abs(nextHeight - height) * ratio;
		nextWidth = Math.min(byWidth ? nextWidth : nextHeight * ratio, roomX, roomY * ratio);
		nextHeight = nextWidth / ratio;
	}
	const size = {
		width: clamp(Math.round(nextWidth), 1, roomX),
		height: clamp(Math.round(nextHeight), 1, roomY),
	};
	return {
		x: right ? x : x + width - size.width,
		y: bottom ? y : y + height - size.height,
		...size,
	};
}

/** The size of a file of the library as the site has it. Undefined for one that is no picture. */
export const shownSize = (file: {
	width?: number | undefined;
	height?: number | undefined;
	edit?: ImageEdit | undefined;
}): Size | undefined =>
	file.width && file.height
		? siteSize({ width: file.width, height: file.height }, file.edit)
		: undefined;

/** What social networks show next to a link. */
export const SOCIAL_SIZE = { width: 1200, height: 630 } as const;
export const SOCIAL_RATIO = SOCIAL_SIZE.width / SOCIAL_SIZE.height;

/**
 * The part of a picture that one place shows, in percent of the picture as the site has it. The height
 * follows from the proportions. Percent still make sense when the file gets another version.
 */
export interface PlaceCrop {
	x: number;
	y: number;
	width: number;
}

/**
 * The part for social networks, in pixels of the picture as the site has it. Without a crop of the
 * place it is the largest one, where `object-fit: cover` would put it with this focus.
 */
export function socialCrop(
	size: Size,
	focus: { x: number; y: number } = { x: 50, y: 50 },
	place?: PlaceCrop,
): Crop {
	const largest = fitRatio({ x: 0, y: 0, ...size }, SOCIAL_RATIO, size);
	if (!place) {
		const x = ((size.width - largest.width) * focus.x) / 100;
		return moveTo(largest, x, ((size.height - largest.height) * focus.y) / 100, size);
	}
	const width = clamp(Math.round((size.width * place.width) / 100), 1, largest.width);
	const height = clamp(Math.round(width / SOCIAL_RATIO), 1, size.height);
	const at = { x: (size.width * place.x) / 100, y: (size.height * place.y) / 100 };
	return moveTo({ x: 0, y: 0, width, height }, at.x, at.y, size);
}

/** Fine enough to find the same pixels again. */
const share = (part: number, whole: number) => Math.round((part / whole) * 1e4) / 100;
export const placeCrop = ({ x, y, width }: Crop, size: Size): PlaceCrop => ({
	x: share(x, size.width),
	y: share(y, size.height),
	width: share(width, size.width),
});
