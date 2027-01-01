import { goto, refreshAll } from '$app/navigation';
import { page } from '$app/state';

/** The page is there, not an error in its place. */
export const isFine = () => page.error === null;

/** Shows the newest working copy. `ondone`: when there is nothing newer to show. */
export function refresher(ondone: (ok: boolean) => void): (href: string) => Promise<void> {
	let wanted: string | undefined;
	let running = false;
	/** Edits that come during a refresh are shown together by the next one. */
	return async (href) => {
		wanted = href;
		if (running) return;
		running = true;
		let ok = true;
		while (wanted !== undefined) {
			const url: URL = new URL(wanted, location.origin);
			wanted = undefined;
			const isHere = url.pathname === location.pathname && url.search === location.search;
			try {
				// Without a reload, so the scroll and what the site has opened stay.
				await (isHere
					? refreshAll()
					: goto(url, { replace: true, reset: false, refreshAll: true }));
				ok = isFine();
			} catch {
				ok = false;
			}
		}
		running = false;
		ondone(ok);
	};
}
