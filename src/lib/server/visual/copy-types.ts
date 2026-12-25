import type { Change } from '../../arrangement.ts';
import type { Values } from '../../merge.ts';
import type { Gaze } from '../../preview/messages.ts';
import type { EntryVersions } from '../content/content-types.ts';
import type { Activity, Look } from './working-copies-types.ts';
import type { SharedText } from '../../shared-text.ts';

/** The whole working copy, as one person may see it. */
export interface CopyState {
	id: string;
	rev: number;
	changed: number | undefined;
	stored: EntryVersions;
	/** Clashes with the edits. Saving waits for a choice. */
	newer: EntryVersions | undefined;
	/** The state of a Yjs document in base64, by handle. */
	texts: Record<string, { kind: SharedText['kind']; state: string }>;
	/** Edited fields that are not texts, `null` for a cleared one. */
	values: Values;
	keep: Values;
	mayEdit: boolean;
}

/** What names files, terms, entries and people that came with an edit. */
type CopyNames = Pick<EntryVersions, 'files' | 'terms' | 'entries' | 'people'>;

export interface CopyEdit {
	rev: number;
	changed: number | undefined;
	texts: { handle: string; update: string }[];
	/** A value of an element has a path for its name, as in `Edits`. */
	values: Values;
	keep: Values;
	names: CopyNames | undefined;
	/** Who has done it. */
	by: { id: string; name: string };
}

export interface CopyPerson extends Look {
	/** Of the account. */
	id: string;
	name: string;
	/** The open form: someone can have two. */
	client: string;
	locale: string;
}

/** Where a form in the list of people looks and points right now. */
export interface CopyGaze extends Gaze {
	client: string;
}

/** What a form tells about itself. */
export interface CopyPresence {
	look: Look;
	gaze: Gaze;
}

export interface ActivityAnswer {
	/** The newest first, only in the languages that the person may see. */
	activity: Activity[];
}

export interface CopySaved {
	/** Who saved the draft. */
	name: string;
}

export interface EditAnswer {
	rev: number;
	/** What the shared copy has in fields that someone else changed first. */
	conflicts: Values;
	/** Edits of elements that are no longer on the page. */
	gone: string[];
	/** Pages of elements as they are now, by the handle of the field, if their structure changed. */
	fields: Values;
	/** By the id of the arrangement, for Undo. */
	changes: Record<string, Change[]>;
	/** By the id of the arrangement: why it did not happen. */
	refused: Record<string, string>;
}

/** What else is lost with an element. */
export interface InsideAnswer {
	/** Only the languages that the person may see. */
	translations: { locale: string; fields: number }[];
}
