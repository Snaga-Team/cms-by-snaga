import type { FieldError } from '../blueprints/blueprint-types.ts';
import type { EntryData } from '../content/entry-files.ts';
import type { AffectedPage } from '../globals/global-impact-types.ts';
import type { SectionPage } from './section-impact-types.ts';

/** What publishing a variant changes. */
export interface VariantImpact {
	/** Titles of the collections that use the template. */
	collections: string[];
	/** Live pages that look different after it. Only those the person may see. */
	pages: (AffectedPage & { source?: string })[];
	/** Only of a shared section: drafts that have it. They stay drafts. */
	drafts?: SectionPage[];
	/** There are also pages that the person does not see. */
	hidden: boolean;
	/** Live pages of the template that stay as they are. */
	keeping: number;
	/** No variant of this name was published before. */
	isNew: boolean;
	before: EntryData | undefined;
	after: EntryData;
	errors: FieldError[];
	/** Sent back with the change: it stops when something above is different by then. */
	seen: string;
}
