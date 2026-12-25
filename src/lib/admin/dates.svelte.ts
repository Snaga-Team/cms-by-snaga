import { dateWriter, DEFAULT_DATES, type DateSettings } from '../dates.ts';

let settings = $state.raw(DEFAULT_DATES);
const writer = $derived(dateWriter(settings));

/** In the time zone and the format from Settings. What shows a date changes with them. */
export const shownDates = () => writer;
export function setDates(next: DateSettings) {
	settings = next;
}
