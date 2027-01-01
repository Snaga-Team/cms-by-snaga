/** An entry that a field refers to or can refer to. */
export interface EntryName {
	/** `blog/first`. */
	id: string;
	/** Undefined for an entry that the person may not see. */
	title: string | undefined;
	/** Title of the collection. */
	collection: string;
}

export interface PersonName {
	id: string;
	/** Undefined when the account is gone. Never an email: a role may not open the list of users. */
	name: string | undefined;
}

export interface FormName {
	id: string;
	title: string;
}

/** `GET entries/choices`: what a field finds by typing or asks about by `id`. */
export interface EntryChoices {
	entries: EntryName[];
	/** There are more than these. */
	more: boolean;
}

export interface CollectionChoice {
	handle: string;
	title: string;
	/** Those that its entries have terms of. Empty without the right to Taxonomies. */
	taxonomies: { handle: string; title: string }[];
}

/** What the fields of a form can refer to. */
export interface RelatedChoices {
	/** The first entries of the collections that the fields choose from, which the person may see. */
	entryChoices: EntryName[];
	/** Undefined without the right to Users: such a person can choose only themselves. */
	peopleChoices: PersonName[] | undefined;
	/** Only for a form with a menu to choose. Empty without the right to Navigation. */
	menuChoices: { handle: string; title: string }[];
	/** Only for a form with a public form to choose. Undefined without the right to Forms. */
	formChoices: FormName[] | undefined;
	/** Collections that a list on a page can show and the person may see. */
	collectionChoices: CollectionChoice[];
	/** Published shared sections, for a form with elements. */
	sectionChoices: SectionChoice[];
}

export interface TermName {
	/** `categories/design`. */
	id: string;
	name: string;
}

/** A published section that a page can have. */
export interface SectionChoice {
	handle: string;
	title: string;
	/** Default first. */
	variants: { handle: string; title: string }[];
	/** Menus that its elements show. */
	menus: string[];
}

/** Published templates and layouts that an entry can choose from. */
export interface LayoutChoices {
	/** Handle of the template of the collection. A page can have another one. */
	own: string | undefined;
	templates: { handle: string; title: string; variants: { handle: string; title: string }[] }[];
}
