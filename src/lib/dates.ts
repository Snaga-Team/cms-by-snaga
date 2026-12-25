/** How dates look across the CMS and in its emails. Shared by the server and the admin. */
export const dateFormats = [
	'dd MMM yyyy',
	'MMM d, yyyy',
	'dd.MM.yyyy',
	'dd/MM/yyyy',
	'MM/dd/yyyy',
	'yyyy-MM-dd',
] as const;
export type DateFormat = (typeof dateFormats)[number];
export interface DateSettings {
	/** A name of IANA, such as `Europe/Zagreb`. */
	timeZone: string;
	format: DateFormat;
}
/** Until people choose. The time of the server or of a browser would differ from place to place. */
export const DEFAULT_DATES: DateSettings = { timeZone: 'UTC', format: 'dd MMM yyyy' };

export function isTimeZone(name: string): boolean {
	try {
		new Intl.DateTimeFormat('en', { timeZone: name });
		return true;
	} catch {
		return false;
	}
}

type Part = 'day' | 'month' | 'year' | 'hour' | 'minute';
const partsIn = (timeZone: string, month: 'short' | '2-digit') => {
	const formatter = new Intl.DateTimeFormat('en-US', {
		day: '2-digit',
		month,
		year: 'numeric',
		hour: '2-digit',
		minute: '2-digit',
		hourCycle: 'h23',
		timeZone,
	});
	return (time: number) =>
		Object.fromEntries(
			formatter.formatToParts(time).map(({ type, value }) => [type, value]),
		) as Record<Part, string>;
};

/** `2026-12-18`, also at the start of a time without a zone: the same day for everyone. */
const plainDay = /^(\d{4}-\d{2}-\d{2})(T[\d:.]+)?$/;

/** A value that is not a date is shown as it is. */
export function dateWriter({ timeZone, format }: DateSettings) {
	const month = format.includes('MMM') ? 'short' : '2-digit';
	// A browser can be older than the list of zones on the server.
	const local = partsIn(isTimeZone(timeZone) ? timeZone : 'UTC', month);
	const utc = partsIn('UTC', month);
	const write = ({ day, month, year }: Record<Part, string>) =>
		format.replace(/yyyy|MMM?|dd?/g, (part) =>
			part === 'yyyy' ? year : part.startsWith('M') ? month : part === 'd' ? `${+day}` : day,
		);
	const read = (value: string | number, show: (time: number) => string) => {
		const time = typeof value === 'number' ? value : Date.parse(value);
		return Number.isNaN(time) ? String(value) : show(time);
	};
	const clock = ({ hour, minute }: Record<Part, string>) => `${hour}:${minute}`;
	return {
		date(value: string | number): string {
			const day = typeof value === 'string' ? plainDay.exec(value)?.[1] : undefined;
			if (day) return read(day, (time) => write(utc(time)));
			return read(value, (time) => write(local(time)));
		},
		moment: (value: string | number) =>
			read(value, (time) => `${write(local(time))}, ${clock(local(time))}`),
		time: (value: string | number) => read(value, (time) => clock(local(time))),
	};
}
