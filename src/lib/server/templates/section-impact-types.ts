/** A page that shows a shared section, in its own elements or through its template. */
export interface SectionPage {
	title: string;
	/** Undefined for an entry without a page of its own. A draft has the one it would get. */
	address: string | undefined;
	locale: string;
	/** `draft`: the section is only in what is not published yet. */
	state: 'live' | 'draft';
	/** Title of the collection, or of the template that brings the section. */
	source: string;
}
