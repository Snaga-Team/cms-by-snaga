import type { PlaceCrop } from './image-edit.ts';

/** Formats the library accepts. Not SVG, which can carry scripts, and not video, see decisions.md. */
export const assetTypes = {
	jpeg: { label: 'JPEG', extension: 'jpg', mime: 'image/jpeg' },
	png: { label: 'PNG', extension: 'png', mime: 'image/png' },
	webp: { label: 'WebP', extension: 'webp', mime: 'image/webp' },
	avif: { label: 'AVIF', extension: 'avif', mime: 'image/avif' },
	gif: { label: 'GIF', extension: 'gif', mime: 'image/gif' },
	pdf: { label: 'PDF', extension: 'pdf', mime: 'application/pdf' },
} as const;
export type AssetType = keyof typeof assetTypes;
export const assetTypeNames = Object.keys(assetTypes) as [AssetType, ...AssetType[]];

export const isImage = (type: AssetType) => type !== 'pdf';

/** The id stays when the file is renamed or moved. */
export const assetIdPattern = /^[0-9a-f]{12}$/;

/** A file in a field of type `assets`. */
export interface AssetUse {
	asset: string;
	/** Only for this place. Without it the text of the file is used. */
	alt?: string;
	/** For social networks, only in this place. Without it the focus of the file decides. */
	crop?: PlaceCrop;
}

const isShare = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 100;
const isCrop = (crop: PlaceCrop) =>
	isShare(crop?.x) && isShare(crop?.y) && isShare(crop?.width) && crop.width > 0;

/** Reads what it can: an entry file may be edited by hand. */
export function assetUses(value: unknown): AssetUse[] {
	if (!Array.isArray(value)) return [];
	return value.filter(
		(item): item is AssetUse =>
			typeof item?.asset === 'string' &&
			assetIdPattern.test(item.asset) &&
			(item.alt === undefined || typeof item.alt === 'string') &&
			(item.crop === undefined || isCrop(item.crop)),
	);
}

/** A field that takes files of all containers. Only a component can have one. */
export const ANY_CONTAINER = '*';

interface AssetPlace {
	container: string;
	folder: string;
	type: AssetType;
}

/** Why the field does not take the file. Undefined when it does. */
export function assetProblem(
	field: { container: string; folder: string; types?: readonly AssetType[] },
	asset: AssetPlace,
): string | undefined {
	if (field.container !== ANY_CONTAINER && asset.container !== field.container)
		return `must be in the container “${field.container}”`;
	if (field.folder && !`${asset.folder}/`.startsWith(`${field.folder}/`)) {
		return `must be in the folder “${field.folder}”`;
	}
	if (field.types && !field.types.includes(asset.type)) return `must be ${listTypes(field.types)}`;
	return undefined;
}

/** Text of the file itself. An empty translation takes the text of the origin locale. */
export const defaultAlt = (
	{ alt }: { alt?: Record<string, string> },
	locale: string,
	origin: string,
): string => alt?.[locale] || alt?.[origin] || '';

/** A picture that nobody described in the origin locale. Only a hint: it stops nothing. */
export const lacksAlt = (
	{ type, alt }: { type: AssetType; alt?: Record<string, string> },
	origin: string,
): boolean => isImage(type) && !alt?.[origin]?.trim();

/** `JPEG, PNG or WebP`. */
export function listTypes(types: readonly AssetType[]): string {
	const labels = types.map((type) => assetTypes[type].label);
	const last = labels.pop();
	return labels.length > 0 ? `${labels.join(', ')} or ${last}` : (last ?? '');
}

const units = ['B', 'KB', 'MB', 'GB'];

/** `4.2 MB`. The limits of containers use the same units. */
export function formatSize(bytes: number): string {
	let value = bytes;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit++;
	}
	return `${value >= 10 || unit === 0 ? Math.round(value) : Math.round(value * 10) / 10} ${units[unit]}`;
}
