import type { SnagaConfig } from '../../index.ts';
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

export type EntryData = {
	title?: string | undefined;
	slug?: string | undefined;
	[field: string]: unknown;
};

export interface EntryRef {
	collection: string;
	/** File stem. Permanent: it does not follow later slug changes. */
	key: string;
	locale: string;
	/** The files are in `content/.deleted`. */
	deleted?: boolean;
}

export interface Entry extends EntryRef, Versions {}

export interface Project {
	root: string;
	config: SnagaConfig;
}
