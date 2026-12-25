import type { AssetRow } from './assets-types.ts';

/** A state of the file. The first one in the list is the current one. */
export interface VersionRow extends AssetRow {
	/** Undefined for the current one. */
	version: string | undefined;
	made: string;
	by: string;
	/** False when its original stayed on another server. */
	available: boolean;
}

export interface DuplicateRow extends AssetRow {
	/** Only those the person may see. */
	uses: number;
	/** Nothing uses it, also nothing that the person does not see. */
	unused: boolean;
}
