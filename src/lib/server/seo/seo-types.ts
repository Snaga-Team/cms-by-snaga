import type { AssetUse } from '../../asset-types.ts';
import type { SeoHandle, SocialText } from '../../field-types.ts';
import type { Visibility } from '../../indexing.ts';
import type { SiteSchemaName } from '../../schema-names.ts';
import type { AssetRow } from '../assets/assets-types.ts';
import type { RedirectView } from './redirects-types.ts';
import type { RedirectStatus } from './redirect-schemas.ts';
import type { SchemaView } from './schema-sources-types.ts';
import type { SeoText, XCard } from './seo-options.ts';
import type { SchemaMap, SchemaSource } from './structured-data-types.ts';
import type { Site } from '../../sites.ts';

export interface RedirectRow {
	from: string;
	/** Where a visitor ends up. Undefined without a destination or while it is missing. */
	to: string | undefined;
	/** Title of the page that it follows. Undefined for an address. */
	page: string | undefined;
	/** What was typed. Undefined for a page. */
	url: string | undefined;
	status: RedirectStatus;
	source: 'manual' | 'automatic' | 'import';
	state: RedirectView['state'];
	/** Sent back with a change. */
	seen: string;
}

export interface RedirectList {
	rows: RedirectRow[];
	mayManage: boolean;
}

/** A page that a redirect can lead to. */
export interface PageChoice {
	/** `pages/contact`, where the question is about entries. */
	entry?: string;
	address: string;
	title: string;
}

export interface PageChoices {
	pages: PageChoice[];
	/** There are others that match. */
	more: boolean;
}

/** `locales`: whose texts the person may change. `shared`: what all sites share. */
export interface SeoRights {
	locales: string[];
	shared: boolean;
}

/** The tab Indexing. */
export interface IndexingView extends Visibility {
	/** The environment closes the site. Nothing here opens it. */
	isLocked: boolean;
	siteUrl: string;
	hreflang: boolean;
	/** A locale or `none`. */
	default_locale: string;
	hreflang_exclude: string[];
	sitemap: boolean;
	sitemap_exclude: string[];
	/** What the sitemap can have, by id such as `collections/blog`. Without a route there are no pages. */
	owners: { id: string; title: string; hasRoute: boolean }[];
	/** Rules of people. */
	robots: string;
	file: RobotsView;
}

/** `POST seo/settings/robots`: the file with settings that nobody has saved yet. */
export interface RobotsView {
	text: string;
	conflicts: string[];
}

/** The settings of SEO that all pages share. */
export interface SeoSettingsView {
	/** Undefined while there is no file. Sent back with a change. */
	version: string | undefined;
	sites: Site[];
	/** By text and locale. */
	texts: Record<SeoText, Record<string, string>>;
	/** Outdated translations with the text of the origin that they were made from. */
	outdated: Partial<Record<string, Record<string, string>>>;
	/** What stands behind an empty text, by locale. Texts for social networks follow the others. */
	behind: Record<'site_name' | 'title' | 'description', Record<string, string>>;
	/** The name of the site comes from Globals, not from the config. */
	isNameInGlobals: boolean;
	description_fallback: boolean;
	favicon: { asset: string }[];
	verification: { name: string; content: string }[];
	social_image: AssetUse[];
	x_image: AssetUse[];
	x_card: XCard;
	x_account: string;
	files: AssetRow[];
	indexing: IndexingView;
	organization: SchemaMap;
	website: SchemaMap;
	schemas: Record<SiteSchemaName, SchemaView>;
	sources: SchemaSource[];
	variables: SeoVariable[];
	/** `social` is a right of its own: for social networks. */
	may: SeoRights & { social: SeoRights; indexing: boolean; schemas: boolean };
	seesLibrary: boolean;
	/** The file, for people who want to read it. */
	yaml: string;
}

/** Whose pages have settings of their own, between those of the page and those of the site. */
export interface SeoOwner {
	kind: 'collections' | 'taxonomies';
	handle: string;
}

export interface SeoVariable {
	/** Between the braces: `category.title`. */
	name: string;
	label: string;
	group: 'System' | 'Entry fields' | 'Globals';
}

export type TextHandle = SeoHandle | SocialText;

/** What the page would have without a text of its own. */
export type GeneralTexts = Record<TextHandle, string>;

/** The level that a text comes from. */
export type SeoSource = 'owner' | 'site';

export interface GeneralSeo {
	general: GeneralTexts;
	sources: Record<TextHandle, SeoSource>;
}
