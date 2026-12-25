import { shownDates } from './dates.svelte.ts';

/** `2026-12-18` becomes `18 Dec 2026`. A value that is not a date is shown as it is. */
export const formatDate = (value: string) => shownDates().date(value);

const units = [
	['y', 365 * 24 * 60],
	['mo', 30 * 24 * 60],
	['w', 7 * 24 * 60],
	['d', 24 * 60],
	['h', 60],
	['min', 1],
] as const;

export function formatAgo(iso: string, now = Date.now()): string {
	const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
	const unit = units.find(([, size]) => minutes >= size);
	return unit ? `${Math.floor(minutes / unit[1])} ${unit[0]} ago` : 'Just now';
}

/** `1 role`, `2 roles`. */
export const count = (amount: number, noun: string, plural = `${noun}s`) =>
	`${amount} ${amount === 1 ? noun : plural}`;

/** Whole days left, the last one counts. */
export const daysUntil = (iso: string) =>
	Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / (24 * 60 * 60 * 1000)));

/** `18 Dec 2026, 14:32`. */
export const formatMoment = (value: string | number) => shownDates().moment(value);

/** `14:32`. */
export const formatTime = (value: string | number) => shownDates().time(value);

/** An address with the letters of any language instead of `%C3%BC`. */
export function showAddress(address: string): string {
	try {
		return decodeURI(address);
	} catch {
		// Not every address of another site can be decoded.
		return address;
	}
}
