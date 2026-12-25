export interface GitCommit extends Omit<CommitInfo, 'author' | 'user'> {
	by: string;
}

export interface GitReady {
	problem: undefined;
	branch: string;
	/** The last commit. Sent back with a commit and a push. */
	head: string;
	ahead: number;
	behind: number;
	/** Only files that the person may see. */
	files: FileChange[];
	commits: GitCommit[];
	mayCommit: boolean;
}

export type GitView = GitReady | { problem: GitProblem };

export interface GitRefresh {
	/** The remote answered, so `behind` is up to date. */
	reached: boolean;
	view: GitView;
}

/** What became of a push. The commits stay in any case. */
export type PushResult = 'sent' | 'failed' | 'behind';

export interface GitPush {
	result: PushResult;
	view: GitView;
}

export type GitFile = FileChange & FileDiff;

export type GitProblem =
	'not-set' | 'no-git' | 'no-repository' | 'no-remote' | 'other-branch' | 'no-commits' | 'busy';

export interface FileChange {
	path: string;
	state: 'added' | 'modified' | 'deleted';
	/** Lines. Undefined for a file that is not text. */
	added: number | undefined;
	removed: number | undefined;
	/** Mode and hash of the contents. Sent back with a commit, which takes exactly them. */
	seen: string;
}

export interface DiffLine {
	kind: 'place' | 'same' | 'added' | 'removed';
	text: string;
}

export interface FileDiff {
	/** Undefined for a file that is not text. */
	lines: DiffLine[] | undefined;
	/** Only the beginning is here. */
	cut: boolean;
}

export interface CommitInfo {
	id: string;
	short: string;
	title: string;
	description: string;
	/** Name in Git. For a commit of the CMS it is the CMS. */
	author: string;
	/** Id of the person who committed in the CMS. Their name and email stay out of Git. */
	user: string | undefined;
	at: string;
	/** The remote has it. */
	sent: boolean;
}
