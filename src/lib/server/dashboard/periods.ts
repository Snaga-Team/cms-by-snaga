import { fromDate, toCalendarDate, today, type CalendarDate } from '@internationalized/date';

/** The last `amount` days in the zone, the oldest first. Today is the last one. */
export function lastDays(amount: number, timeZone: string): CalendarDate[] {
	const now = today(timeZone);
	return Array.from({ length: amount }, (_, index) => now.subtract({ days: amount - 1 - index }));
}

/** When the first of the last `amount` days began, as an ISO date. */
export const startOfPeriod = (amount: number, timeZone: string): string =>
	lastDays(amount, timeZone)[0]!.toDate(timeZone).toISOString();

/** The day of a moment in the zone: `2026-12-18`. */
export const dayOf = (iso: string, timeZone: string): string =>
	toCalendarDate(fromDate(new Date(iso), timeZone)).toString();
