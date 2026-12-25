import type { EntryData } from './entry-files.ts';
import type { StoredFile } from '../storage/files-types.ts';

export type EntryState = 'draft' | 'published' | 'unpublished-changes';

/** What is on the site and what is being edited. */
export interface Versions {
	state: EntryState;
	live?: StoredFile<EntryData>;
	draft?: StoredFile<EntryData>;
	/** Only in lists: a file of the entry cannot be read, and what it holds is not here. */
	broken?: true;
}

/** File versions the client had open. A missing one means the client saw no such file. */
export interface SeenVersions {
	live?: string;
	draft?: string;
}
