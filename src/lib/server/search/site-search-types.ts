import type { LiveEntry } from '../content/live-entries.ts';

/** A part of a text. The site decides how to show the words that were found. */
export interface ExcerptPart {
	text: string;
	isMatch: boolean;
}
export interface SearchResult {
	entry: LiveEntry;
	title: string;
	address: string;
	/** The text around the first word that was found. Empty when the page has only a title. */
	excerpt: ExcerptPart[];
}
export interface SiteSearch {
	/**
	 * `preparing`: the index is being made, so nothing can be said yet. `limited`: too many searches
	 * from this address within a minute.
	 */
	status: 'found' | 'preparing' | 'limited';
	/** What was searched. Empty: nothing was asked. */
	query: string;
	results: SearchResult[];
	/** On all pages. */
	total: number;
	page: number;
	/** At least one. */
	pages: number;
}
export interface SearchQuestion {
	query: string;
	locale: string;
	/** From 1. */
	page?: number;
	/** Results on a page, 10 by default and 100 at most. */
	limit?: number;
}
