import type { ActionsData } from '../dashboard/dashboard-types.ts';

export type FoundType = 'entries' | 'files' | 'people';

export interface Found {
	id: string;
	kind: 'page' | 'entry' | 'section' | 'file' | 'person';
	title: string;
	/** What tells it from others with the same title. */
	note: string;
	href: string;
}

export interface SearchData {
	/** Only what the person may open. Nothing says that there is anything else. */
	found: Record<FoundType, Found[]>;
	/** A disk did not answer, so some files may be missing. */
	incomplete: boolean;
	actions: Pick<ActionsData, 'create' | 'mayClearCache'>;
}
