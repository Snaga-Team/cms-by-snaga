import type { BlueprintArea } from '../../blueprint-draft.ts';
import type { Collection } from '../storage/collections.ts';

/** What a blueprint belongs to. */
export interface Owner {
	area: BlueprintArea;
	handle: string;
	title: string;
	/** Path from the folder of the site. */
	path: string;
	collection?: Collection;
}
