import type { Components } from '../../composition.ts';
import type { EntryVersions, TermName } from '../content/content-types.ts';
import type { RelatedChoices } from '../content/related-types.ts';

/** `GET components`. */
export interface ComponentList {
	components: {
		handle: string;
		label: string;
		group: string;
		/** Code of SVG. Undefined: the icon of the CMS. */
		icon: string | undefined;
		description: string | undefined;
	}[];
}

/** `GET components/<handle>`. */
export interface ComponentView extends RelatedChoices {
	handle: string;
	/** All of them: its slots take others. */
	components: Components;
	locale: string;
	choices: Record<string, TermName[]> | undefined;
	seesLibrary: boolean;
}

/** `POST components/<handle>/preview`: where the site shows it, and names of what the values refer to. */
export interface DemoPreview extends Pick<EntryVersions, 'files' | 'terms' | 'entries' | 'people'> {
	href: string;
}
