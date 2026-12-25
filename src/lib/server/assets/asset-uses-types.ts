import type { AssetRow } from './assets-types.ts';

export interface DeletedAssetRow extends AssetRow {
	/** Title of the container it was in, or its handle when the container is gone. */
	place: string;
	by: string;
	deleted: string;
	expires: string;
}

export interface DeletedAssetList {
	rows: DeletedAssetRow[];
	mayManage: boolean;
}
