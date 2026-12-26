import { AsyncLocalStorage } from 'node:async_hooks';

const visits = new AsyncLocalStorage<Map<unknown, unknown>>();

/**
 * Everything on the page of one visit sees the same live entries and the same styles. Only for a
 * visit of the site, which changes nothing: after a change they would be the old ones.
 */
export const inVisit = <T>(answer: () => T): T => visits.run(new Map(), answer);

/** What `read` gave the first time in this visit. Outside of a visit it reads each time. */
export function oncePerVisit<T>(key: string, read: () => Promise<T>): Promise<T> {
	const visit = visits.getStore();
	if (!visit) return read();
	const known = visit.get(key) as Promise<T> | undefined;
	if (known) return known;
	const result = read();
	visit.set(key, result);
	return result;
}
