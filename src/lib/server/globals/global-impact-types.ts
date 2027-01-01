import type { FieldError } from '../../field-types.ts';

/** A live page that can show the global set or the menu. */
export interface AffectedPage {
	title: string;
	address: string;
	locale: string;
}

export interface Impact {
	/** Locales where the site shows other values after the change. */
	locales: string[];
	/** Only those the person may see. */
	pages: AffectedPage[];
	/** There are also pages that the person does not see. */
	hidden: boolean;
	/** Pages that were never published. They show the new values once they are. */
	drafts: number;
	/** Sent back with the change: it stops when something above is different by then. */
	seen: string;
}

export interface ApplyImpact extends Impact {
	/** What the site shows in this locale now and after the change. */
	changes: SetChange[];
	/** Locales with a live value of their own in a changed field. */
	keeping: string[];
	/** Other locales whose drafts stay drafts. */
	otherDrafts: string[];
	errors: FieldError[];
}

/** One thing that the site shows differently after a change. */
export interface SetChange {
	handle: string;
	label: string;
	before: unknown;
	after: unknown;
}
