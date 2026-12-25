/** `none`: nobody was to get a letter. */
export type DeliveryState = 'none' | 'waiting' | 'sent' | 'failed';

export interface SubmissionRow {
	id: string;
	number: number;
	name: string;
	subject: string | undefined;
	/** ISO date. */
	submitted: string;
	erased: boolean;
	/** `failed` when at least one letter was not sent. */
	delivery: DeliveryState;
}

export interface SubmissionList {
	form: { handle: string; title: string; fields: number };
	/** Of the form: it has the Settings tab. */
	mayManage: boolean;
	rows: SubmissionRow[];
	/** Labels of the columns. Undefined when the form has no field for it. */
	columns: { name: string | undefined; subject: string | undefined };
	/** That fit the filters. */
	total: number;
	/** With this status. */
	all: number;
	page: number;
	pages: number;
	size: number;
	mayModerate: boolean;
	mayExport: boolean;
}

export interface SubmissionView extends SubmissionRow {
	form: { handle: string; title: string };
	status: SubmissionStatus;
	locale: string;
	/** Path of the page that it came from. */
	page: string;
	/** Id of the answer that is the subject. */
	about: string | undefined;
	/** Address of the person. */
	email: string | undefined;
	answers: {
		id: string;
		type: string;
		label: string;
		text: string;
		/** The field is no longer in the form. */
		removed: boolean;
	}[];
	letters: {
		sent: number;
		failed: number;
		/** Addresses are only for those who manage the form. */
		sentTo: string[] | undefined;
		failedFor: string[] | undefined;
	};
	mayModerate: boolean;
	mayExport: boolean;
}

/** What Erase personal data would clear. */
export interface ErasePlan {
	/** Undefined: there is no address, so it is only this submission. */
	email: string | undefined;
	total: number;
	forms: string[];
	/** Sent back with the decision: it stops when there are others by then. */
	seen: string;
}

export interface PreparedExport {
	key: string;
	total: number;
}

/** `spam`: held for a check. It is not in the usual list, and nobody gets a letter about it. */
export type SubmissionStatus = 'new' | 'spam';

/** What a shorter period would delete, and what stays. */
export interface Outdated {
	older: number;
	kept: number;
}
