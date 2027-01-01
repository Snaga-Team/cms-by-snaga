import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import {
	assetTypes,
	assetUses,
	defaultAlt,
	isFont,
	isImage,
	type AssetUse,
	type FontFacts,
} from '../../asset-types.ts';
import { findAssets, openVariant, localOriginal } from './assets.ts';
import type { Asset } from './asset-schemas.ts';
import { isComposition } from '../../composition.ts';
import {
	imagesIn,
	isRichText,
	richTextToHtml,
	type RichText,
	type RichTextImage,
	type ShowImage,
} from '../../rich-text.ts';
import { valueAt } from '../../structure.ts';
import type { LiveValues } from '../content/live-entries.ts';
import type { Project } from '../content/entry-types.ts';
import { heightFor, shownSize, socialCrop, SOCIAL_SIZE, type PlaceCrop } from '../../image-edit.ts';
import { isPreview, remoteIn, withPreview } from '../visual/preview-request.ts';
import { importImageSrc, previewImage } from '../import/preview-image.ts';
import {
	DamagedFileError,
	lookOf,
	publicVariants,
	socialVariant,
	type SocialVariant,
} from './images.ts';
import { findReferences, isAssetLive, toAsset } from './references.ts';
import { DiskError } from './s3.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Assets');

/** Attributes of `<img>`. The site adds `sizes`, because only it knows the layout. */
export interface SiteImage {
	src: string;
	srcset: string;
	width: number;
	height: number;
	/** Empty when nobody described the picture. */
	alt: string;
	/** Keeps the focus of the picture visible where the design cuts it with `object-fit: cover`. */
	style?: string;
}

export interface SiteFile {
	href: string;
	name: string;
	/** In bytes. */
	size: number;
}

const PREFIX = '/_assets/';
export const isPublicAsset = (pathname: string) => pathname.startsWith(PREFIX);

/** Another look gets another address, so an answer can be kept forever. */
const addressOf = (asset: Asset, file: string) =>
	withPreview(`${PREFIX}${asset.id}/${lookOf(asset).slice(0, 12)}/${file}`);

const sizeOf = (file: Asset) => (isImage(file.type) ? shownSize(file) : undefined);

async function usesIn({ root }: Project, entry: LiveValues, field: string) {
	const uses = assetUses(valueAt(entry.data, field));
	const files = await findAssets(root, new Set(uses.map(({ asset }) => asset)), {
		stale: true,
	});
	return uses.map(({ asset, alt }) => ({ asset, alt, file: files.get(asset) }));
}

/**
 * A picture of an old site that an import entry has and that is not brought yet. Only its preview
 * shows it, from an address of the CMS: the browser never goes to the old site.
 */
async function remoteShown(asset: string, alt: string | undefined): Promise<SiteImage | undefined> {
	const url = remoteIn()?.get(asset);
	if (!url) return undefined;
	try {
		const { width, height } = await previewImage(url);
		const src = withPreview(importImageSrc(asset));
		return { src, srcset: `${src} ${width}w`, width, height, alt: alt ?? '' };
	} catch {
		// Not shown: the import says why the picture is not brought.
		return undefined;
	}
}

function fileShown(
	file: Asset,
	alt: string | undefined,
	entry: LiveValues,
	origin: string,
	isInherited: boolean,
): SiteImage | undefined {
	const size = sizeOf(file);
	if (!size) return undefined;
	const { format, focus } = file.edit ?? { format: 'webp', focus: undefined };
	const isCentered = !focus || (focus.x === 50 && focus.y === 50);
	const srcset = [...publicVariants(size).keys()].map(
		(width) => `${addressOf(file, `${width}.${format}`)} ${width}w`,
	);
	return {
		src: addressOf(file, `${size.width}.${format}`),
		srcset: srcset.join(', '),
		...size,
		// A text of the origin entry is in another language, so the file's own translation is better.
		alt: (isInherited && file.alt?.[entry.locale]) || alt || defaultAlt(file, entry.locale, origin),
		...(!isCentered && { style: `object-position: ${focus.x}% ${focus.y}%` }),
	};
}

export async function findImages(
	project: Project,
	entry: LiveValues,
	field: string,
): Promise<SiteImage[]> {
	const origin = project.config.sites[0]!.locale;
	const isInherited = entry.inherited.includes(field.split('.')[0]!);
	const shown = await Promise.all(
		(await usesIn(project, entry, field)).map(({ asset, alt, file }) =>
			file ? fileShown(file, alt, entry, origin, isInherited) : remoteShown(asset, alt),
		),
	);
	return shown.filter((image): image is SiteImage => image !== undefined);
}

/** Reads what the pictures of a formatted text need, so that the HTML can be made at once. */
async function readPictures(
	project: Project,
	{ locale }: LiveValues,
	text: unknown,
	isInherited: boolean,
): Promise<ShowImage> {
	const found = new Map<string, SiteImage>();
	const nameOf = ({ asset, alt = '' }: RichTextImage) => `${asset} ${alt}`;
	for (const image of imagesIn(text)) {
		if (found.has(nameOf(image))) continue;
		const { asset, alt } = image;
		const data = { image: [{ asset, ...(alt && { alt }) }] };
		const values = { locale, data, inherited: isInherited ? ['image'] : [] };
		const [shown] = await findImages(project, values, 'image');
		if (shown) found.set(nameOf(image), shown);
	}
	return (image) => found.get(nameOf(image));
}

/** The HTML of a formatted text with its pictures. */
export async function findRichText(project: Project, entry: LiveValues, field: string) {
	const value = valueAt(entry.data, field);
	const isInherited = entry.inherited.includes(field.split('.')[0]!);
	const show = await readPictures(project, entry, value, isInherited);
	return richTextToHtml(value, show, { showStubs: isPreview() });
}

/** By the text itself, so a site can copy the data around it. */
const pictures = new WeakMap<object, ShowImage>();

/** Copies the texts with pictures, in groups and rows too. A composition is shown in its own way. */
async function copyTexts(
	value: unknown,
	read: (text: RichText) => Promise<ShowImage>,
): Promise<unknown> {
	if (typeof value !== 'object' || value === null || isComposition(value)) return value;
	if (isRichText(value)) {
		if (imagesIn(value).length === 0) return value;
		const copy = { ...value };
		pictures.set(copy, await read(value));
		return copy;
	}
	if (Array.isArray(value)) return Promise.all(value.map((item) => copyTexts(item, read)));
	const entries = Object.entries(value).map(
		async ([key, inside]) => [key, await copyTexts(inside, read)] as const,
	);
	return Object.fromEntries(await Promise.all(entries));
}

/**
 * The values for a site, which can ask for the HTML of a text without waiting. The texts are copies:
 * the same content can be shown to somebody else in another language or in a preview.
 */
export async function withPictures<T extends LiveValues>(project: Project, values: T): Promise<T> {
	const fields = Object.entries(values.data).map(async ([field, value]) => {
		const isInherited = values.inherited.includes(field);
		const read = (text: RichText) => readPictures(project, values, text, isInherited);
		return [field, await copyTexts(value, read)] as const;
	});
	return { ...values, data: Object.fromEntries(await Promise.all(fields)) as T['data'] };
}

export function richTextOf({ data }: LiveValues, field: string): string {
	const value = valueAt(data, field);
	const show = isRichText(value) ? pictures.get(value) : undefined;
	return richTextToHtml(value, show, { showStubs: isPreview() });
}

export async function findFiles(
	project: Project,
	entry: LiveValues,
	field: string,
): Promise<SiteFile[]> {
	return (await usesIn(project, entry, field)).flatMap(({ file }) => {
		// A file that is not in the library is not shown.
		if (!file || isImage(file.type)) return [];
		return {
			href: addressOf(file, `file.${assetTypes[file.type].extension}`),
			name: file.name,
			size: file.size,
		};
	});
}

/** Addresses of fonts by id. A file that is gone, or is no font, has none. */
export async function findFontAddresses(
	root: string,
	ids: ReadonlySet<string>,
): Promise<Map<string, { href: string; font: FontFacts | undefined }>> {
	const files = await findAssets(root, ids, { stale: true });
	return new Map(
		[...files].flatMap(([id, file]) =>
			isFont(file.type)
				? [
						[
							id,
							{
								href: addressOf(file, `file.${assetTypes[file.type].extension}`),
								font: file.font,
							},
						] as const,
					]
				: [],
		),
	);
}

/** The address of any file, for a link to it. */
export async function addressOfFile(
	{ root }: Project,
	id: string,
): Promise<{ href: string; title: string; isImage: boolean } | undefined> {
	const file = (await findAssets(root, new Set([id]), { stale: true })).get(id);
	if (!file) return undefined;
	const size = sizeOf(file);
	if (isImage(file.type) && !size) return undefined;
	const name = size
		? `${size.width}.${file.edit?.format ?? 'webp'}`
		: `file.${assetTypes[file.type].extension}`;
	return { href: addressOf(file, name), title: file.name, isImage: isImage(file.type) };
}

/** Icons of browsers and of home screens are at most this wide. */
const ICON = 180;
/** The smallest picture that is wide enough, for an icon unless said otherwise. Undefined when the file is gone. */
export async function findIcon(
	{ root }: Pick<Project, 'root'>,
	id: string,
	wanted = ICON,
): Promise<string | undefined> {
	const file = (await findAssets(root, new Set([id]), { stale: true })).get(id);
	const size = file && sizeOf(file);
	if (!size) return undefined;
	const width = [...publicVariants(size).keys()].find((width) => width >= wanted) ?? size.width;
	return addressOf(file, `${width}.${file.edit?.format ?? 'webp'}`);
}

/** The part of the picture that social networks get. Undefined for a file that is no picture. */
function socialPart(file: Asset, place: PlaceCrop | undefined) {
	const size = sizeOf(file);
	return size && socialCrop(size, file.edit?.focus, place);
}
/** A picture for social networks. */
export interface SiteSocialImage {
	src: string;
	width: number;
	height: number;
	alt: string;
}
/** The first of the pictures that is still in the library. */
export async function findSocialImage(
	{ root, config }: Project,
	uses: readonly AssetUse[],
	locale: string,
): Promise<{ file: Asset; use: AssetUse; image: SiteSocialImage } | undefined> {
	if (uses.length === 0) return undefined;
	const files = await findAssets(root, new Set(uses.map(({ asset }) => asset)), { stale: true });
	for (const use of uses) {
		const file = files.get(use.asset);
		const part = file && socialPart(file, use.crop);
		if (!part) continue;
		const width = Math.min(part.width, SOCIAL_SIZE.width);
		const image = {
			src: addressOf(file, `${socialVariant(part)}.jpg`),
			width,
			height: heightFor(part, width),
			alt: use.alt || defaultAlt(file, locale, config.sites[0]!.locale),
		};
		return { file, use, image };
	}
	return undefined;
}
/**
 * Only the parts that some live version asks for: anyone could make the server cut a picture in
 * endless ways otherwise.
 */
async function isSocialPart(root: string, file: Asset, variant: string): Promise<boolean> {
	const isWanted = (place: PlaceCrop | undefined) => {
		const part = socialPart(file, place);
		return part !== undefined && socialVariant(part) === variant;
	};
	if (isWanted(undefined)) return true;
	for await (const { version, value } of findReferences(root, toAsset(file.id), { onSite: true })) {
		if (version !== 'live') continue;
		if (assetUses(value).some(({ asset, crop }) => asset === file.id && isWanted(crop)))
			return true;
	}
	return false;
}

/** The same for everything that cannot be shown, so an address tells nothing about the library. */
const notFound = () =>
	new Response('Not found', { status: 404, headers: { 'cache-control': 'no-store' } });

/** Not kept by browsers, so the file is back as soon as its disk is. */
const isLost = (error: unknown) => error instanceof DamagedFileError || error instanceof DiskError;

/**
 * Answers `/_assets/<id>/<look>/<file>` for files that a live version refers to, or that
 * `isPreviewed` allows this person to see.
 */
export async function servePublicAsset(
	root: string,
	request: Request,
	pathname: string,
	isPreviewed: (id: string) => Promise<boolean> = async () => false,
): Promise<Response> {
	const [id = '', look, name = '', ...rest] = pathname.slice(PREFIX.length).split('/');
	if (rest.length > 0 || !['GET', 'HEAD'].includes(request.method)) return notFound();
	const file = (await findAssets(root, new Set([id]), { stale: true })).get(id);
	if (!file || lookOf(file).slice(0, 12) !== look) return notFound();
	const isLive = await isAssetLive(root, id);
	if (!isLive && !(await isPreviewed(id))) return notFound();

	const headers = {
		'cache-control': isLive ? 'public, max-age=31536000, immutable' : 'private, no-store',
		'x-content-type-options': 'nosniff',
	};
	const imageSize = sizeOf(file);
	if (imageSize) {
		const [, social] = /^(social(?:-\d+){4})\.jpg$/.exec(name) ?? [];
		if (social && !(await isSocialPart(root, file, social))) return notFound();
		const [, width, extension] = /^([1-9]\d*)\.(webp|avif)$/.exec(name) ?? [];
		const variant = social
			? (social as SocialVariant)
			: publicVariants(imageSize).get(Number(width));
		const wanted = social ? 'jpeg' : (file.edit?.format ?? 'webp');
		if (!variant || (!social && extension !== wanted)) return notFound();
		// An old browser gets WebP at the same address.
		const accepted = request.headers.get('accept')?.includes('image/avif');
		const format = wanted === 'avif' && !accepted ? 'webp' : wanted;
		try {
			const image = await openVariant(root, lookOf(file), variant, format);
			if (!image) return notFound();
			return new Response(request.method === 'HEAD' ? null : image, {
				headers: {
					...headers,
					'content-type': `image/${format}`,
					'content-length': `${image.length}`,
					...(wanted === 'avif' && { vary: 'accept' }),
				},
			});
		} catch (error) {
			if (!isLost(error)) throw error;
			logError(error);
			return notFound();
		}
	}

	const { extension, mime } = assetTypes[file.type];
	// Originals of pictures stay private: they can tell where a photo was taken.
	if (isImage(file.type) || name !== `file.${extension}`) return notFound();
	const path = await localOriginal(root, file).catch((error: unknown) => {
		if (!isLost(error)) throw error;
		logError(error);
		return undefined;
	});
	if (!path) return notFound();
	const { size } = await stat(path);
	const body = request.method === 'HEAD' ? null : Readable.toWeb(createReadStream(path));
	return new Response(body as ReadableStream | null, {
		headers: {
			...headers,
			'content-type': mime,
			'content-length': `${size}`,
			'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`,
		},
	});
}
