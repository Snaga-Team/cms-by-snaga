import type { LogRow } from '../log-types.ts';
import type { OpenSession } from './sessions-types.ts';

export interface UtilitiesView {
	version: string;
	/** Of Node.js. */
	node: string;
	environment: 'production' | 'staging' | 'development';
	pictures: { count: number; bytes: number };
	files: { count: number };
	/** Days of the log start and end in it. */
	timeZone: string;
	/** May clear a cache. */
	mayManage: boolean;
	/** May see who is signed in. */
	seesSessions: boolean;
}

export interface LogPage {
	/** The newest first. */
	rows: LogRow[];
	more: boolean;
}

export interface SessionRow extends Pick<OpenSession, 'id' | 'userName' | 'userAgent' | 'seen'> {
	/** The one that asks. */
	isCurrent: boolean;
	mayEnd: boolean;
}
