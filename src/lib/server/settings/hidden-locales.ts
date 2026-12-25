import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Languages that people have deleted. Their files stay where they are for 30 days, so this is what
 * keeps them out of sight. By the folder of the site, set by `refreshSites`.
 */
const hidden = new Map<string, ReadonlySet<string>>();
const NONE: ReadonlySet<string> = new Set();
/** For a look at the site as it will be. */
const planned = new AsyncLocalStorage<ReadonlySet<string>>();

export const hiddenLocales = (root: string): ReadonlySet<string> =>
	planned.getStore() ?? hidden.get(root) ?? NONE;
export function hideLocales(root: string, locales: Iterable<string>) {
	hidden.set(root, new Set(locales));
}
export const withHidden = <T>(locales: Iterable<string>, look: () => T): T =>
	planned.run(new Set(locales), look);
