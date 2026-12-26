import type { DateFormat } from '../../dates.ts';
import type { CustomScript, Integration } from '../../scripts.ts';
import type { AssetRow } from '../assets/assets-types.ts';
import type { PageChoice } from '../seo/seo-types.ts';
import type { Site } from '../../sites.ts';

/** The settings of the project, those of all tabs together. */
export interface SettingsValues {
	name: string;
	time_zone: string;
	date_format: DateFormat;
	logo: { asset: string }[];
	/** Null: the accent of Snaga. */
	accent: string | null;
	/** The origin first. A new list deletes languages that are not in it. */
	sites: Site[];
	integrations: Integration[];
	/** Handles of the collections that visitors search, those that the person may see. */
	search: string[];
	/** Empty for who may not see them. */
	scripts: CustomScript[];
}

export interface DeletedSite extends Site {
	expires: string;
}

export interface SettingsView {
	/** Undefined while there is no file. Sent back with a change. */
	version: string | undefined;
	/** Of the file of the scripts, for who may see them. */
	scriptsVersion: string | undefined;
	values: SettingsValues;
	/** The chosen logo, if it is still in the library. */
	files: AssetRow[];
	/** Time zones to choose from. */
	zones: string[];
	/** Where the CMS and the origin site are: `https://studionorth.design`. */
	primary: string;
	/** They come back with their translations when they are added again. */
	deleted: DeletedSite[];
	mayEdit: boolean;
	mayIntegrate: boolean;
	mayScript: boolean;
	/** What asks visitors for consent, from `snaga.config.ts`. */
	consent: string | undefined;
	environment: 'production' | 'staging';
	/** Where a script can stand, and the names of the pages that are chosen. */
	collections: { handle: string; title: string }[];
	pages: PageChoice[];
	/** Collections with pages that the person may see. */
	searchable: { handle: string; title: string }[];
	seesLibrary: boolean;
}
