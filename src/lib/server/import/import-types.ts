/** `skipped`: the row stays out because the site already has such an entry. */
export type ProblemLevel = 'error' | 'skipped' | 'warning';

export interface ImportProblem {
	/** As the table program numbers them: the names of the columns are row 1. */
	row: number;
	/** Of the entry, when a number says nothing to people. */
	title?: string | undefined;
	column: string;
	level: ProblemLevel;
	message: string;
	/** What to do about it. */
	fix?: string | undefined;
}

export interface ImportColumn {
	/** As it stands in the first row of the file. */
	name: string;
	label: string;
	required: boolean;
	/** How to write a value. */
	format: string;
	/** What the column accepts, when that is a list. Can be cut, see `more`. */
	values: string[];
	/** How many accepted values are not in `values`. */
	more: number;
	example: string;
}

/** A field that the file cannot fill in. */
export interface LeftOutField {
	label: string;
	required: boolean;
	reason: string;
}

export interface ImportTemplate {
	columns: ImportColumn[];
	leftOut: LeftOutField[];
}

export interface ImportCounts {
	/** Rows with an entry in them. */
	rows: number;
	/** Those that can be imported. */
	ready: number;
	errors: number;
	skipped: number;
	/** Ready, but with something to look at. */
	warnings: number;
}

/** The same problem of several entries. */
export interface ImportIssue extends Pick<ImportProblem, 'column' | 'level' | 'message' | 'fix'> {
	entries: number;
	/** Titles of the first ones. */
	examples: string[];
}
/** What the import is going to create in one place. */
export interface ImportPlan {
	place: string;
	amount: number;
	thing: 'entry' | 'term' | 'file' | 'menu' | 'redirect';
	/** The collection or the taxonomy is created too. */
	isNew?: true;
}

/** All but `entries` are there only when the source has them. */
export interface ImportStep {
	/** `structure`: new collections and taxonomies. */
	name: 'structure' | 'terms' | 'files' | 'entries' | 'redirects';
	done: number;
	failed: number;
	total: number;
}

export interface ImportFailure {
	row: number;
	title?: string | undefined;
	column: string;
	message: string;
	/** Of a file that could not be brought. The entry is there without it. */
	url?: string | undefined;
	/** Alternative text of that file, for another try. */
	alt?: string | undefined;
	/** Such as `blog/first`, when there is one. */
	entry?: string | undefined;
}

export type LogStep = 'start' | ImportStep['name'] | 'finish' | 'publish' | 'undo';
export type LogType = 'info' | 'warning' | 'error';
/** It says what happened to which row, never what is in the entry. */
export interface LogRow {
	time: string;
	step: LogStep;
	type: LogType;
	message: string;
}

/** What the server does with this import now. `files`: another try for those that failed. */
export interface ImportWork {
	kind: 'import' | 'files' | 'publish' | 'review' | 'undo';
	done: number;
	total: number;
}

/** How the last publishing or request for review ended. */
export interface ImportOutcome {
	kind: 'publish' | 'review';
	done: number;
	total: number;
	/** Why it stopped before the end. */
	reason?: string | undefined;
	failed: { entry: string; message: string }[];
}

/**
 * `review`: it waits for a decision. `attention`: something keeps it from going live. `held`: it
 * was not open on the old site, so somebody publishes it by hand.
 */
export type ReportState = 'ready' | 'held' | 'attention' | 'review' | 'published';

export interface ReportIssue {
	/** The same for the same problem of other entries. */
	id: string;
	message: string;
	/** Field or column. */
	column: string;
	url?: string | undefined;
}
export interface ReportRow {
	/** Such as `blog/first`. */
	entry: string;
	title: string;
	address: string | undefined;
	state: ReportState;
	/** A draft of the old site, or one that was private or had a password. */
	held?: 'draft' | 'closed' | undefined;
	issues: ReportIssue[];
}
export interface ReportGroup extends Omit<ReportIssue, 'url'> {
	entries: number;
	/** False for something that does not keep the entry from going live. */
	blocks: boolean;
	isFile: boolean;
	/** A placeholder of a block that did not move. */
	isStub: boolean;
	/** The page waits for the one above it. */
	isParent: boolean;
}
/** The state of the entries now, not at the end of the import. */
export interface ImportReport {
	total: number;
	states: Record<ReportState, number>;
	/** Entries of the import that are not on the site any more. */
	deleted: number;
	issues: ReportGroup[];
	/** Files that are missing in entries nobody has edited. */
	missingFiles: number;
	assets: number;
	/** Collections and taxonomies that the import created. */
	structure: number;
	terms: number;
	redirects: number;
	/** Handles of the menus that the import made. */
	menus: string[];
	/** Entries of the source that did not become entries. */
	leftOut: number;
	/** With titles, and without those that are live by now. */
	outcome?: (Omit<ImportOutcome, 'failed'> & { failed: ReportFailure[] }) | undefined;
	may: { publish: boolean; review: boolean; retry: boolean; stubs: boolean };
	/** The text for an AI agent, after a move from WordPress. */
	agent?: string | undefined;
}
/** Stubs that are the same: the same block in the same form. */
export interface StubGroup {
	/** What removes them. */
	key: string;
	name: string;
	source: string;
	/** Stubs in all entries. */
	stubs: number;
	entries: number;
}
export interface StubRemoval {
	/** Entries that were changed. */
	removed: number;
	failed: { entry: string; reason: string }[];
}
export interface ReportFailure {
	entry: string;
	title: string;
	message: string;
}

export interface ReportPage<Row> {
	rows: Row[];
	total: number;
	all: number;
	page: number;
	pages: number;
	size: number;
}
export type ReportEntries = ReportPage<ReportRow> & {
	issues: Pick<ReportGroup, 'id' | 'message' | 'column'>[];
};
/** All lines that the filters leave, newest first. */
export interface ReportLog {
	rows: LogRow[];
}

/** One line of the table in the dialog. `title`: of the taxonomy or the collection. */
export interface UndoGroup {
	/** `collection` and `taxonomy`: one that the import created. It always stays. */
	kind: 'entries' | 'files' | 'terms' | 'menus' | 'collection' | 'taxonomy';
	title?: string;
	/** Moved to Deleted. */
	go: number;
	stay: number;
}
export interface UndoPlan {
	groups: UndoGroup[];
	redirects: { go: number; stay: number };
	/** Goes back with the answer: another plan is not what the person agreed to. */
	seen: string;
}
export interface UndoReview {
	/** Drafts that people have changed. They go only when the person wants it. */
	edited: number;
	untouched: UndoPlan;
	/** With the edited drafts. */
	all: UndoPlan;
}
export interface ImportUndo {
	/** ISO date of its end. */
	at: string;
	moved: Record<'entries' | 'files' | 'terms' | 'menus' | 'redirects', number>;
	/** How it was at the end: people go on working with the rest. */
	stay: {
		entries: { handle: string; title: string; published: number; edited: number }[];
		groups: { kind: UndoGroup['kind']; title?: string; amount: number }[];
		redirects: number;
	};
	/** Entries that should have gone. */
	failed: { entry: string; message: string }[];
	/** Why it did not come to its end. */
	reason?: string | undefined;
}
export interface UndoResult extends Omit<ImportUndo, 'failed'> {
	failed: ReportFailure[];
	/** The last day in Deleted. */
	until: string;
}

/** The transfer into drafts. */
export interface ImportRun {
	state: 'running' | 'stopped' | 'done' | 'undone';
	started: string;
	ended?: string | undefined;
	/** Why it stopped. Undefined when a person stopped it. */
	reason?: string | undefined;
	steps: ImportStep[];
}

/** A line of the list. */
export interface ImportRow {
	id: string;
	/** Name of the file on the computer of the person. */
	file: string;
	source: 'csv' | 'wordpress';
	collections: { handle: string; title: string }[];
	locale: string;
	counts: ImportCounts;
	/** Name of the person. Undefined when the account is gone. */
	by: string | undefined;
	checked: string;
	state: 'checked' | ImportRun['state'];
	/** When the file and the result are deleted, and after the import its report. */
	expires: string;
}

export interface ImportTarget {
	handle: string;
	title: string;
	locales: string[];
}

export interface ImportList {
	rows: ImportRow[];
	mayManage: boolean;
	/** Where the person may create entries. */
	targets: ImportTarget[];
}

export interface ImportView extends ImportRow {
	mayManage: boolean;
	/** The person may take it back, and there is something to take. */
	mayUndo: boolean;
	/** Also of an undo that did not come to its end. */
	undo?: UndoResult | undefined;
	/** A stopped import can go on until then: its file is deleted after that. */
	continueUntil?: string | undefined;
	encoding: string;
	separator: string;
	/** First titles, to see that the letters are right. */
	titles: string[];
	/** The first ones. The file with problems has them all. */
	problems: ImportProblem[];
	totalProblems: number;
	/** The same problems, those of many entries first. */
	issues: ImportIssue[];
	plan: ImportPlan[];
	/** The export that it was chosen from. It is deleted earlier than the report. */
	from: string | undefined;
	/** Undefined until somebody starts it. */
	run: ImportRun | undefined;
	work: ImportWork | undefined;
	/** The first ones. */
	failures: ImportFailure[];
	totalFailures: number;
}

/** `GET import/<id>/preview`: the entries that the import would write. */
export interface PreviewList {
	entries: PreviewEntry[];
}
/** A line of the list of a preview. `key` is what the source calls the entry. */
export interface PreviewEntry {
	key: string;
	title: string;
	/** Title of the collection. */
	collection: string;
	/** A draft of the old site, or an entry that was private or had a password. */
	held?: 'draft' | 'closed' | undefined;
}
/** One field of an entry: the value in the source, the value in the draft, and why they differ. */
export interface PreviewField {
	handle: string;
	label: string;
	/** How the source calls it. Undefined when nothing fills the field. */
	source: string | undefined;
	/** Empty when the source has nothing for it. */
	from: string;
	draft: string;
	/** What a text has besides its words, such as `2 pictures, 1 placeholder`. */
	parts: string | undefined;
	note: string | undefined;
}
/**
 * Where the Page of an entry is: the address on the site with its preview, or why there is none. The
 * preview is shown only to the one who prepares the import.
 */
export type PreviewPage =
	| { href: string }
	| {
			reason: string;
			/** Safe HTML of the texts, to have something to look at. Empty without texts. */
			html: string;
	  };
/** `GET import/<id>/preview?entry=<key>`. */
export interface PreviewView extends PreviewEntry {
	fields: PreviewField[];
	/** What the check says about the whole entry. */
	notes: string[];
	page: PreviewPage;
	/** Where the entries come from: a WordPress export has an old site, a CSV file has none. */
	source: 'csv' | 'wordpress';
	/** The page of this entry on the old site, when the export has its address. */
	oldPage: string | undefined;
}
