import type { Tab } from '../../field-types.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { EntryVersions, LocaleStatus, TermName } from '../content/content-types.ts';
import type { ApplyImpact } from './global-impact-types.ts';
import type { RelatedChoices } from '../content/related-types.ts';

export interface SetRow {
	handle: string;
	title: string;
	updated: string;
}

export interface SetList<Row extends SetRow> {
	rows: Row[];
	mayManage: boolean;
}

interface GlobalRow extends SetRow {
	standard: boolean;
	fields: number;
	/** Undefined: every field is the same in all locales. */
	locales: LocaleStatus[] | undefined;
}

export type GlobalList = SetList<GlobalRow>;

export interface GlobalView extends EntryVersions, RelatedChoices {
	handle: string;
	title: string;
	/** Title and file of the blueprint. */
	blueprint: { title: string; path: string };
	locale: string;
	originLocale: string;
	fields: Field[];
	tabs: Tab[] | undefined;
	/** Only the origin when no field is localizable. */
	locales: LocaleStatus[];
	/** Live pages of this locale: the site can show the set on any of them. */
	livePages: number;
	seesLibrary: boolean;
	choices: Record<string, TermName[]> | undefined;
	mayCreateTerms: boolean;
	/** Pages to look at the values on. Only of a global set. */
	preview: SetSamples;
	may: { edit: boolean };
}

export interface SetSample {
	/** `pages/about`. */
	id: string;
	title: string;
	isLive: boolean;
}

export interface SampleChoices {
	/** The first that match: those on the site go first. */
	samples: SetSample[];
	more: boolean;
	/** Of all that can be chosen, whatever is typed. */
	live: number;
	drafts: number;
	/** The asked one, if it is among those that can be chosen. */
	selected?: SetSample | undefined;
}

/** Where a global set can be seen. */
export interface SetSamples extends SampleChoices {
	/** Sections that are on some of these pages. */
	sections: { handle: string; title: string }[];
	/** The one that `samples` are of: it takes values from the set. Empty: all pages. */
	section: string;
}

/** The check before applying. Without errors the draft can go live. */
export interface GlobalReview extends ApplyImpact {
	current: EntryVersions;
}

/** `POST …/preview`: the name of the edit, for addresses of previews. */
export interface SetPreview {
	edit: string;
}

/** One thing that the site shows differently after a change. */
export interface SetChange {
	handle: string;
	label: string;
	before: unknown;
	after: unknown;
}
