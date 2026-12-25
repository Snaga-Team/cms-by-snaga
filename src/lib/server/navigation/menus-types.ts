import type { Field } from '../blueprints/blueprint-schema.ts';
import type { GlobalView, SetList, SetRow } from '../globals/globals-types.ts';

export interface MenuRowDetails {
	/** Of the draft, if there is one. */
	items: number;
	maxDepth: number;
}

type MenuRow = SetRow & MenuRowDetails;

export type MenuList = SetList<MenuRow>;

/** Which items have texts in a locale. */
export interface MenuTexts {
	locale: string;
	filled: string[];
	outdated: string[];
}

export interface MenuDetails {
	maxDepth: number;
	/** Fields of one item: the label first, then those of the blueprint. */
	itemFields: Field[];
	/**
	 * What the items of this menu lead to. Only what the person may see: the rest, and what is gone,
	 * is not here.
	 */
	targets: MenuTarget[];
	/** There is a term that an item can lead to. */
	hasTerms: boolean;
	/** Collections that can fill a group. */
	sources: MenuSource[];
	texts: MenuTexts[];
}

export type MenuView = GlobalView & MenuDetails;

/** `GET navigation/<handle>/targets`. */
export interface TargetChoices {
	targets: MenuTarget[];
	more: boolean;
}

/** Something that an item can lead to. */
export interface MenuTarget {
	/** `pages/about` or `categories/design`. */
	id: string;
	kind: 'page' | 'entry' | 'term';
	/** Title of the collection or of the taxonomy. */
	group: string;
	title: string;
	/** On the site, or where it would be after publishing. */
	address: string | undefined;
	/** Visitors of this locale can open it. Otherwise the site leaves the item out. */
	isLive: boolean;
}

export interface MenuSource {
	handle: string;
	title: string;
}
