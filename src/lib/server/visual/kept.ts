/** Together they must fit in the memory of a small server, however large each one is. */
const MOST = 1000;
const MOST_CHARACTERS = 32 * 1024 * 1024;

/**
 * Values that people try out, for the page that shows them a moment later. Only in memory. When there
 * are too many the oldest go, but never the newest.
 */
export function createKept<T>(most = MOST, mostCharacters = MOST_CHARACTERS) {
	const kept = new Map<string, { value: T; size: number }>();
	let total = 0;
	const remove = (key: string) => {
		total -= kept.get(key)?.size ?? 0;
		kept.delete(key);
	};
	return {
		get: (key: string): T | undefined => kept.get(key)?.value,
		keep(key: string, value: T) {
			remove(key);
			const size = key.length + JSON.stringify(value).length;
			kept.set(key, { value, size });
			total += size;
			for (const oldest of kept.keys()) {
				if (oldest === key || (kept.size <= most && total <= mostCharacters)) break;
				remove(oldest);
			}
		},
	};
}
