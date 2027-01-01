import type { PageRef, Redirect } from './redirect-schemas.ts';

/** Something with a page of its own on the site now. */
export interface LivePage {
	ref: PageRef;
	address: string;
	title: string;
}

export interface RedirectView {
	redirect: Redirect;
	/** `waiting`: it starts to work when the imported entry is published. */
	state: 'active' | 'disabled' | 'missing' | 'waiting' | 'occupied';
	/** Where a visitor ends up. Undefined without a destination or while it is missing. */
	to: string | undefined;
	/** The page that it follows. Undefined for an address, and while the page is not on the site. */
	page: LivePage | undefined;
}
