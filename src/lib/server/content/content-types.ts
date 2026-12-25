import type { Tab } from '../../field-types.ts';
import type { Visibility } from '../../indexing.ts';
import type { AssetRow } from '../assets/assets-types.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { MovedAddress } from './collection-changes-types.ts';
import type { EntryData } from './entry-files.ts';
import type { EntryState, SeenVersions } from './entry-types.ts';
import type { AffectedPage } from '../globals/global-impact-types.ts';
import type { PageIssue } from './page-checks-types.ts';
import type { EntryName, PersonName, RelatedChoices } from './related-types.ts';
import type { ReviewView } from './review-types.ts';
import type { PictureView } from '../seo/seo-preview-types.ts';
import type { XCard } from '../seo/seo-settings.ts';
import type { GeneralSeo } from '../seo/seo-types.ts';
import type { LayoutChoices } from '../templates/templates-types.ts';

export interface CollectionRow {
	handle: string;
	title: string;
	blueprint: string;
	route: string | undefined;
	entries: number;
	updated: string | undefined;
}

export interface CollectionList {
	rows: CollectionRow[];
	mayManage: boolean;
	/** Collections whose blueprint can be copied. Empty without the right to create. */
	sources: { handle: string; title: string }[];
}

export interface CreatedCollection {
	handle: string;
	mayOpen: boolean;
	mayEditBlueprint: boolean;
}

export interface LocaleStatus {
	locale: string;
	status: EntryState | undefined;
	/** The origin was published with other values since. Only for people who may see the origin. */
	outdated: boolean;
	/** How many values wait for a translation. Only where the entry itself is shown. */
	missing?: number;
	/** Sent back when the entry is deleted. */
	seen: SeenVersions;
}

export interface EntryRow {
	key: string;
	/** The locale that the title, the status and the dates belong to. */
	locale: string;
	title: string;
	address: string | undefined;
	/** Public path of the live version. */
	liveAddress: string | undefined;
	category: string | undefined;
	date: string | undefined;
	updated: string;
	status: EntryState;
	/** A file of the entry cannot be read, so most of the row is not known. */
	broken: boolean;
	/** Someone has to look at this locale. The live version does not depend on it. */
	inReview: boolean;
	/** Only locales the user may see. Undefined: the translation does not exist. */
	locales: LocaleStatus[];
	/** Name of the person the entry belongs to. */
	author: string | undefined;
	/** Undefined for an account that is gone. */
	authorId: string | undefined;
	/** With all its translations. */
	mayDelete: boolean;
	/** Every translation: the place in the tree is common to them. */
	mayMove: boolean;
	/** Only for pages. */
	place: PagePlace | undefined;
	/** The page behind the address of the site itself. */
	isHome: boolean;
}

/** Counts only pages that the person sees. */
export interface PagePlace {
	parent: string | undefined;
	/** 0 at the top level. */
	depth: number;
	/** Pages right under this one. */
	nested: number;
}

export interface PageRow extends EntryRow {
	place: PagePlace;
	/** False for a page that is shown only because a found page is inside it. */
	found: boolean;
}

export interface PageTree {
	title: string;
	/** The user can change settings of the collection and open its blueprint. */
	mayManage: boolean;
	seesBlueprint: boolean;
	/** Sent back with a move. */
	version: string | undefined;
	createIn: string | undefined;
	publishIn: string[];
	/** In the order of the tree. */
	rows: PageRow[];
	/** All pages that the person sees, also when a search hides some. */
	all: number;
}

export interface EntryList {
	title: string;
	/** The user can change settings of the collection and open its blueprint. */
	mayManage: boolean;
	seesBlueprint: boolean;
	route: string | undefined;
	/**
	 * Undefined when the blueprint has no such field. Without the right to Taxonomies only the terms
	 * of entries that the person sees.
	 */
	categories: { value: string; label: string }[] | undefined;
	hasDate: boolean;
	locales: string[];
	/** Where New entry creates. Undefined without the right to create. */
	createIn: string | undefined;
	/** The user can publish here, so others can ask for a review. */
	mayReview: boolean;
	/** Locales where the user can publish and unpublish. */
	publishIn: string[];
	rows: EntryRow[];
	/** Entries that match the filters, and all entries of the collection. */
	total: number;
	all: number;
	page: number;
	pages: number;
}

/** `GET …/entries/<key>/seo`: what search engines show of a page without texts of its own. */
export interface PageSeo extends GeneralSeo {
	/** Undefined while the page has none. */
	address: string | undefined;
	siteName: string;
	/** Pictures of social networks without those of the entry. Undefined for a term. */
	cards?: { social: PictureView | undefined; x: PictureView | undefined; card: XCard };
	/** What the levels above the entry let it do. Undefined for a term. */
	indexing?: {
		/** `blog/one`: a canonical link to it is the same as none. */
		self: string;
		isLocked: boolean;
		site: Visibility;
		/** With those of the site. */
		collection: Visibility;
	};
}

export interface EntryVersions {
	state: EntryState | undefined;
	live: EntryData | undefined;
	draft: EntryData | undefined;
	seen: SeenVersions;
	/** Public path of the live version. */
	liveAddress: string | undefined;
	/** Files that the versions refer to. One that is not here is gone from the library. */
	files: AssetRow[];
	/** The same for terms. The name is in the locale of the entry. */
	terms: TermName[];
	/** The same for entries and people. */
	entries: EntryName[];
	people: PersonName[];
	/**
	 * For a translation, values of the origin locale: the live ones, or the draft before the first
	 * publishing. An empty field takes them, but they are never saved in the translation.
	 */
	origin: EntryData | undefined;
	/**
	 * Outdated fields with the value of the origin that they were made from. A text of a page has a
	 * path for its name.
	 */
	outdated: Record<string, unknown>;
	/** Paths of texts that came into a separate layout from the origin and wait for a translation. */
	copied: string[];
}

export interface TermName {
	/** `categories/design`. */
	id: string;
	name: string;
}

export interface EntryView extends EntryVersions, RelatedChoices {
	locale: string;
	collection: { title: string; blueprint: string; route: string | undefined };
	fields: Field[];
	tabs: Tab[] | undefined;
	place: PagePlace | undefined;
	originLocale: string;
	/** The person sees the library, so they can choose files. */
	seesLibrary: boolean;
	/** Terms to choose from, by taxonomy. Undefined without the right to Taxonomies. */
	choices: Record<string, TermName[]> | undefined;
	/** The person may create terms. */
	mayCreateTerms: boolean;
	locales: LocaleStatus[];
	/** `design`: the elements of the page. `remove`: the entry with all its translations. */
	may: { edit: boolean; design: boolean; publish: boolean; remove: boolean };
	review: ReviewView | undefined;
	/** Undefined without a page of its own. */
	layouts: LayoutChoices | undefined;
}

/** The check before publishing. Without errors the entry can be published. */
export interface EntryReview {
	current: EntryVersions;
	/** `handle` is the path to open: a field, an element of a page or its property. */
	errors: FieldError[];
	/** They stop nothing. */
	warnings: PageIssue[];
	/** Someone was asked to approve it, and has not approved this version. */
	isUnapproved: boolean;
	/** Pages on the site that publishing moves, this one first. Only where the person sees them. */
	moved: { from: string; to: string }[];
	/** With those that the person does not see. */
	movedTotal: number;
}

/** `GET …/entries/<key>/checks`: the working copy, whether or not it is about to go live. */
export interface PageChecks {
	issues: PageIssue[];
}

/** What comes with the code `review` when a route is changed. */
export interface LookReview {
	/** Only those the person may see. */
	pages: AffectedPage[];
	total: number;
	reviewed: string;
}

export interface RouteReview {
	/** Only in locales that the person may see. */
	moved: MovedAddress[];
	total: number;
	/** Sent back with the save. */
	reviewed: string;
}
