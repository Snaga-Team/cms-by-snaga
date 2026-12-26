import type { Tab } from '../../field-types.ts';
import type { Field } from '../blueprints/blueprint-schema.ts';
import type { EntryVersions, TermName } from '../content/content-types.ts';
import type { Versions } from '../content/entry-types.ts';
import type { RelatedChoices } from '../content/related-types.ts';
import type { VariantImpact } from './template-impact-types.ts';

/** One variant of a template or of a shared section. */
interface VariantRow {
	handle: string;
	title: string;
	state: Versions['state'];
	/** Those that have chosen it and that the person may see. */
	entries: number;
	updated: string;
}

export interface TemplateRow {
	handle: string;
	title: string;
	/** Titles of the collections that use it. For a shared section: of the pages and templates. */
	collections: string[];
	entries: number;
	updated: string;
	/** Default first. */
	variants: VariantRow[];
}

export interface TemplateList {
	rows: TemplateRow[];
	mayManage: boolean;
	/** Those that a new template can be made for. None for shared sections. */
	collections: { handle: string; title: string }[];
}

/** An entry to look at the template with. */
export interface Sample {
	collection: string;
	key: string;
	title: string;
	locales: string[];
}

/** `GET templates/<handle>/samples`, the same for sections. */
export interface TemplateSamples {
	samples: Sample[];
	/** There are more than these. */
	more: boolean;
}

export interface TemplateView extends EntryVersions, RelatedChoices {
	handle: string;
	title: string;
	variant: string;
	variants: VariantRow[];
	/** Entries that have it and that the person may see. */
	used: number;
	/** With all of their fields, because the elements can take values from them. */
	collections: { handle: string; title: string; fields: Field[] }[];
	/** No collection uses the template yet, so `collections` has the one it was made for. */
	isUnused: boolean;
	/** The first ones. The rest are found by typing. */
	samples: Sample[];
	locale: string;
	originLocale: string;
	fields: Field[];
	tabs: Tab[] | undefined;
	seesLibrary: boolean;
	choices: Record<string, TermName[]> | undefined;
	mayCreateTerms: boolean;
	may: { edit: boolean };
}

/** `POST …/lease`: who edits the template or the section now. */
export interface LeaseView {
	/** Undefined: nobody, and the person may not either. */
	editor: { id: string; name: string } | undefined;
	isMine: boolean;
	/** The person has asked for it. */
	isWaiting: boolean;
	/** Only for the editor: those who ask for it. */
	requests: { id: string; name: string }[];
	/** An administrator can take it without asking. */
	mayTake: boolean;
}

export interface VariantReview extends VariantImpact {
	current: EntryVersions;
}

/** `POST …/preview`: where the site shows the sample in what the person edits now. */
export interface TemplatePreview {
	href: string | undefined;
	/** Values of the sample as the site shows them. Undefined: it is closed or gone. */
	data: Record<string, unknown> | undefined;
}

/** A global set whose values elements can take. */
export interface SourceSet {
	handle: string;
	title: string;
	fields: Field[];
	/** What the site shows now. */
	values: Record<string, unknown>;
}

/** A collection whose entries a Collection List can show. */
export interface SourceList {
	handle: string;
	title: string;
	fields: Field[];
	/** Its entries have an address. */
	hasPages: boolean;
}
/** Where properties of elements can take values from. Only what the person may see. */
export interface SourcesView {
	globals: SourceSet[];
	collections: SourceList[];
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
