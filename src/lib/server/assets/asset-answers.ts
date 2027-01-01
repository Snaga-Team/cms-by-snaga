import { listTypes, type AssetType } from '../../asset-types.ts';
import type { Access } from '../access/access-types.ts';
import { ContainerGoneError, UploadError } from './assets.ts';
import type { Asset } from './asset-schemas.ts';
import { DamagedFileError, lookOf } from './images.ts';
import { apiError, diskError, notFound } from '../responses.ts';
import type { AssetRow } from './assets-types.ts';
import {
	AssetNotFoundError,
	IdTakenError,
	ImpossibleEditError,
	VersionGoneError,
} from './asset-changes.ts';
import { toAsset } from './references.ts';
import { reviewUses, usesError } from './uses.ts';

export const toRow = ({ author: _, changed: __, changedBy: ___, ...row }: Asset): AssetRow => ({
	...row,
	look: lookOf(row),
});

/** Why a sent file was not taken. */
export function uploadError(
	error: unknown,
	types: readonly AssetType[],
	request: Request,
): Response {
	if (error instanceof DamagedFileError) {
		return apiError(422, 'damaged', 'The file is damaged or too large to open');
	}
	if (error instanceof UploadError) {
		if (error.code === 'font') return apiError(422, error.code, error.message);
		return error.code === 'unsupported'
			? apiError(422, error.code, `Unsupported format. Use ${listTypes(types)}.`)
			: apiError(error.code === 'too-large' ? 413 : 422, error.code, `${error.message}.`);
	}
	// The browser stopped the upload: nobody reads this answer.
	if (request.signal.aborted) return apiError(499, 'stopped', 'The upload was stopped');
	return diskError(error);
}

/** A change of the file changes the live pages with it, so it takes the right to publish them. */
export const review = (root: string, access: Access, { id, hash, edit }: Asset) =>
	reviewUses(root, access, toAsset(id), `${hash}\n${JSON.stringify(edit ?? null)}`);

export function changeError(error: unknown): Response | undefined {
	if (error instanceof AssetNotFoundError) return notFound();
	if (error instanceof IdTakenError) {
		return apiError(
			409,
			'id-taken',
			'Another copy of this file with the same id is in the way. Delete one of the two first.',
		);
	}
	if (error instanceof ContainerGoneError) {
		return apiError(409, 'no-container', 'The container of this file no longer exists');
	}
	if (error instanceof ImpossibleEditError) {
		return apiError(422, 'impossible-edit', `${error.message}.`);
	}
	if (error instanceof VersionGoneError) {
		return apiError(409, 'version-gone', 'The file of this version is not on this server');
	}
	return usesError(error, {
		thing: 'file',
		half: 'Some references have the new file and some do not. Both files are in the library. Look at the list and repeat.',
	});
}
