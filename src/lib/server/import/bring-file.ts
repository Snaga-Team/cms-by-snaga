import {
	ANY_CONTAINER,
	assetProblem,
	assetTypes,
	isImage,
	type AssetType,
} from '../../asset-types.ts';
import { listContainers, UploadError, uploadAsset } from '../assets/assets.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import { DownloadError, type Download } from './download.ts';
import { isText } from './to-rich-text.ts';
import { isDiskFailure } from './work.ts';

export type AssetsField = Extract<Field, { type: 'assets' }>;

const imageTypes = (Object.keys(assetTypes) as AssetType[]).filter(isImage);

/** Where the files of a field go. Pictures of a text can be anywhere in the library. */
export function filesFieldOf(fields: readonly Field[], handle: string): AssetsField | undefined {
	const field = fields.find((one) => one.handle === handle);
	if (field?.type === 'assets') return field;
	if (!field || !isText(field.type)) return undefined;
	const { label, required, localizable } = field;
	return {
		...{ handle, label, required, localizable },
		type: 'assets',
		container: ANY_CONTAINER,
		folder: '',
		types: imageTypes,
	};
}

interface Source {
	root: string;
	/** Language of the import, for the texts of a new file. */
	locale: string;
	userId: string;
	download: Download;
	stop: AbortSignal;
	onError: (error: unknown) => void;
}
interface Result {
	/** Also of a file that is in the library now, but does not fit the field. */
	asset?: { id: string; isNew: boolean };
	problem?: string | undefined;
}

function decodeName(path: string): string {
	const name = path.split('/').at(-1) || 'file';
	try {
		return decodeURIComponent(name);
	} catch {
		return name;
	}
}

/**
 * Downloads a file into the container of the field, or finds the same one in the library. Throws
 * only when the work cannot go on: it was stopped, or the disk is full.
 */
export async function bringFile(
	{ root, locale, userId, download, stop, onError }: Source,
	field: AssetsField,
	url: string,
	/** What the old library says for those who do not see the picture. */
	alt?: string,
): Promise<Result> {
	/** Undefined when the library has the file already, but where the field does not take it. */
	const bring = async (copy: boolean): Promise<Result | undefined> => {
		const isAnywhere = field.container === ANY_CONTAINER;
		const container = (await listContainers(root)).find(({ handle, types }) =>
			isAnywhere ? types.some(isImage) : handle === field.container,
		);
		if (!container) {
			return {
				problem: isAnywhere
					? 'Assets has no container for images'
					: `There is no container “${field.container}”`,
			};
		}
		const name = decodeName(new URL(url).pathname);
		const body = await download(url, stop);
		const { folder } = field;
		const result = await uploadAsset(root, {
			...{ container, folder, name, author: userId, copy, body },
			alt: alt ? { [locale]: alt } : undefined,
		});
		if ('problem' in result) return { problem: `Assets has no folder “${folder}”` };
		const isNew = 'asset' in result;
		const asset = isNew ? result.asset : result.existing;
		const problem = assetProblem(field, asset);
		if (problem && !isNew) return undefined;
		return { asset: { id: asset.id, isNew }, problem: problem && `The file ${problem}` };
	};
	try {
		return (await bring(false)) ?? (await bring(true))!;
	} catch (error) {
		if (stop.aborted || isDiskFailure(error)) throw error;
		const isKnown = error instanceof DownloadError || error instanceof UploadError;
		if (!isKnown) onError(error);
		return { problem: isKnown ? error.message : 'The file could not be brought' };
	}
}
