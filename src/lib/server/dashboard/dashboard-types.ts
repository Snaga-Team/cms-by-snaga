import type { AllRow } from './all-entries-types.ts';
import type { UpdateView } from '../utilities/updates-types.ts';
import type { Look } from '../visual/working-copies-types.ts';
import type { SetupStep, Widget, WidgetType } from '../../widgets.ts';

export type Tone = 'danger' | 'warning';

/** A number and the list with exactly that many rows. */
export interface CountLink {
	label: string;
	count: number;
	href: string;
	tone?: Tone;
}

export interface StatData {
	total: number;
	note: string;
	/** Of the note. */
	tone?: Tone | undefined;
	/** The number itself is the problem. */
	isProblem: boolean;
	groups: { label: string; rows: CountLink[] }[];
}

export interface CountsData {
	rows: CountLink[];
}

export interface EntriesData {
	rows: AllRow[];
}

export interface LiveData {
	rows: { id: string; name: string; title: string; view: Look['view']; href: string }[];
}

export interface SubmissionsData {
	total: number;
	/** Seven days before these seven. */
	previous: number;
	/** The first ones have a color of their own in the chart, the rest are `others`. */
	forms: { handle: string; title: string; total: number }[];
	/** The oldest first. `counts`: in the order of `forms`. */
	days: { day: string; counts: number[] }[];
}

export type UpdatesData = UpdateView & { version: string };

interface NewIn {
	collection: string;
	title: string;
	locale: string;
	route: string | undefined;
}

export interface ActionsData {
	create: NewIn[];
	mayUpload: boolean;
	mayClearCache: boolean;
}

export interface SetupView {
	steps: { step: SetupStep; done: boolean }[];
	/** Languages of the site. */
	locales: string[];
	/** Where the site opens now. */
	host: string;
}

export interface DashboardView {
	layout: Widget[];
	/** What the library offers to this person. */
	available: WidgetType[];
	collections: { handle: string; title: string }[];
	forms: { handle: string; title: string }[];
	/** Undefined: nothing is left, or it is not for this person. */
	setup: SetupView | undefined;
	/** The person hid the steps or skipped some, and the site is still not set up. */
	canRestoreSetup: boolean;
}
