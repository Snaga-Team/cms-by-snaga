export type LogLevel = 'error' | 'warning' | 'info';

export interface LogRow {
	id: number;
	/** Of the last time, when the same happened several times. */
	time: string;
	level: LogLevel;
	/** A part of the CMS, or the title of a form. */
	area: string;
	message: string;
	count: number;
}
