import type { EntryRow } from '../content/content-types.ts';

export interface AllRow extends EntryRow {
	collection: string;
	collectionTitle: string;
}
