import type { EntryData } from './entry-files.ts';
import type { ReviewStatus } from './reviews-types.ts';

export interface ReviewView {
	id: string;
	status: ReviewStatus;
	/** Compare with `seen.draft`: another draft is not what was reviewed. */
	version: string;
	data: EntryData;
	reviewer: string;
	/** False when the reviewer lost the account or the right to publish here. */
	reviewerCanDecide: boolean;
	requester: string | undefined;
	note: string;
	feedback: string;
	requested: string;
	may: { decide: boolean; withdraw: boolean };
}

export interface Reviewer {
	id: string;
	label: string;
}
