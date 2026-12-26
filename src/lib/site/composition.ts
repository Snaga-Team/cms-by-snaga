import type { ExcerptPart } from '../server/search/site-search-types.ts';

/** An element of the page with everything that its component needs. */
export interface SiteNode {
	id: string;
	/** Handle of the component. */
	component: string;
	/** Name of the component, for messages in a preview. */
	label: string;
	/** Undefined for a component that is gone. */
	props: Record<string, unknown> | undefined;
	slots: Record<string, SiteNode[]>;
	/**
	 * Only for a Collection List: its elements for each entry, by the key of the entry. Undefined in
	 * the editor while no collection is chosen.
	 */
	cards?: { key: string; nodes: SiteNode[] }[];
	/** Only for a Collection List of search results: what it says while it has no cards. */
	message?: string;
	/** Only in the editor, for the same list. */
	isSearch?: boolean;
	/** Texts with the words that a visitor has searched for, by the name of the property. */
	excerpts?: Record<string, ExcerptPart[]>;
	/** Only for a Collection List with more than one page. */
	pages?: SitePages;
	/** Classes of its parts, by the name of the part. */
	styles?: Record<string, string>;
	/**
	 * Only in the editor, for elements that are edited there: the name of the field. They are marked
	 * with it, and what is broken says so.
	 */
	mark?: string | undefined;
	/** Only in the form of a global set: the handle of the shared section that stands here. */
	section?: string;
}

/** Links to the pages of a list. */
export interface SitePages {
	/** `Page`: with a number it is the name of a link. */
	name: string;
	previous?: { href: string; label: string };
	next?: { href: string; label: string };
	/** Undefined: numbers are left out here. */
	numbers: ({ number: number; href: string; isCurrent: boolean } | undefined)[];
}

export interface SiteComposition {
	nodes: SiteNode[];
	/** Styles that people gave to the elements. The CMS has checked every value. */
	css?: string;
	/** Only in the editor: the name of the field that holds the page. */
	mark?: string;
	/** Only in the section Components: nothing else of the page is shown. */
	isDemo?: boolean;
}

/** Variables of the theme as CSS. The CMS has checked every value. */
export interface SiteTheme {
	css: string;
}
