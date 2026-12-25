import type { AssetUse } from '../../asset-types.ts';
import type { AssetRow } from '../assets/assets-types.ts';
import type { SchemaView } from './schema-sources-types.ts';
import type { SeoFieldChoice } from './seo-changes-types.ts';
import type { OwnerText } from './seo-changes.ts';
import type { SeoOwner, SeoVariable } from './seo-types.ts';
import type { SchemaMap, SchemaProblem, SchemaSource } from './structured-data-types.ts';
import type { Site } from '../../sites.ts';

export interface SeoOwnerRow extends SeoOwner {
	title: string;
	/** Undefined: there are no pages, so there is nothing to set. */
	route: string | undefined;
	/** The pages have fields for SEO. */
	hasFields: boolean;
	/** Search engines may show its pages. The site can still be closed as a whole. */
	index: boolean;
	/** A template of its own in any locale. */
	hasTitle: boolean;
	/** Names of the sources of descriptions, in their order. */
	sources: string[];
	/** The type of its structured data. */
	schemaType: string | undefined;
	/** What keeps the schema from being used. */
	schemaProblems: SchemaProblem[];
	/** The person may change what all sites share. */
	mayShare: boolean;
	/** The person may change something. */
	mayEdit: boolean;
	/** The person may open the settings with the route. */
	mayRoute: boolean;
}

/** `GET seo/owners`. */
export interface SeoOwnerList {
	rows: SeoOwnerRow[];
	/** Pages without any description get the one of the site. */
	hasFallback: boolean;
}

/** `GET seo/collections/<c>` and `GET seo/taxonomies/<t>`. */
export interface SeoDefaultsView extends SeoOwnerRow {
	/** Sent back with a change. */
	version: string;
	sites: Site[];
	texts: Record<OwnerText, Record<string, string>>;
	/** Outdated translations with the text of the origin that they were made from. */
	outdated: Partial<Record<string, Record<string, string>>>;
	/** What the site has for each text, by locale. */
	behind: Record<OwnerText, Record<string, string>>;
	hasFallback: boolean;
	/** In the order of use. */
	description: string[];
	choices: SeoFieldChoice[];
	/** Fields with pictures, in the order of use. */
	images: string[];
	imageChoices: SeoFieldChoice[];
	social_image: AssetUse[];
	x_image: AssetUse[];
	/** Pictures of the site, for those that have none here. */
	siteImages: { social_image: AssetUse[]; x_image: AssetUse[] };
	files: AssetRow[];
	seesLibrary: boolean;
	/** Sources by property. */
	schemaMap: SchemaMap;
	schemas: SchemaView[];
	schemaSources: SchemaSource[];
	variables: SeoVariable[];
	/** `locales`: whose template the person may change. `shared`: what all sites share. */
	follow: boolean;
	/** `indexing` and `schemas` are rights of their own. */
	may: { locales: string[]; shared: boolean; indexing: boolean; schemas: boolean };
}
