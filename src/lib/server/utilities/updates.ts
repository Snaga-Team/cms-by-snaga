import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import manifest from '../../../../package.json' with { type: 'json' };
import { writeFileAtomic } from '../storage/files.ts';
import type { UpdateView } from './updates-types.ts';

interface Package {
	version: string;
	/** The copy where the CMS is developed. A release goes out without this mark. */
	private?: boolean;
}

const REPOSITORY = 'Snaga-Team/cms-by-snaga';

export const cmsVersion = manifest.version;

const FRESH = 24 * 60 * 60 * 1000;
const PATIENCE = 60_000;
// It becomes a part of a command and an address, so nothing else may get in.
const versionSchema = z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/);
const storedSchema = z.object({
	/** Missing when there was no release yet. */
	latest: versionSchema.optional(),
	checked: z.iso.datetime(),
});
const releaseSchema = z.object({ tag_name: z.string().startsWith('v') });

export function isNewer(one: string, other: string): boolean {
	const [a, b] = [one, other].map((version) => version.split(/[.+-]/, 3).map(Number));
	const at = a!.findIndex((part, index) => part !== b![index]);
	return at >= 0 && a![at]! > b![at]!;
}

export type Updates = ReturnType<typeof createUpdates>;

/**
 * Asks GitHub for the newest release, not more than once a day. The answer stays in `data/`, so
 * without a connection there is still something to show. Drafts and pre-releases do not count.
 */
export function createUpdates(
	root: string,
	{ version, private: isPrivate = false }: Package = manifest,
	ask: typeof fetch = fetch,
) {
	const file = join(root, 'data/updates.json');
	let failed: number | undefined;
	let asking: Promise<void> | undefined;

	const read = async () => {
		const text = await readFile(file, 'utf8').catch(() => '');
		try {
			return storedSchema.parse(JSON.parse(text));
		} catch {
			return undefined;
		}
	};
	async function check(now: number): Promise<void> {
		try {
			const response = await ask(`https://api.github.com/repos/${REPOSITORY}/releases/latest`, {
				// GitHub refuses requests that do not say what they come from.
				headers: { accept: 'application/vnd.github+json', 'user-agent': 'snaga-cms' },
				signal: AbortSignal.timeout(5000),
			});
			let latest: string | undefined;
			// Nothing is released yet. After a known release it is a mistake of GitHub or a closed
			// repository, and what is known stays.
			const isEmpty = response.status === 404 && !(await read())?.latest;
			if (!isEmpty) {
				if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
				const { tag_name: tag } = releaseSchema.parse(await response.json());
				latest = versionSchema.parse(tag.slice(1));
			}
			const stored = { latest, checked: new Date(now).toISOString() };
			await writeFileAtomic(file, JSON.stringify(stored));
			failed = undefined;
		} catch {
			// No connection is an ordinary state of a closed network, so it is not an error of the log.
			failed = now;
		}
	}

	/** `again`: the person has asked for it, so the last answer is not enough. */
	return async (again = false, now = Date.now()): Promise<UpdateView> => {
		if (isPrivate) return { state: 'unreleased', isNewer: false, isOld: false };
		const before = await read();
		const isFresh = before && now - Date.parse(before.checked) < FRESH;
		const isWaiting = failed !== undefined && now - failed < PATIENCE;
		if (again || !(isFresh || isWaiting)) {
			await (asking ??= check(now).finally(() => (asking = undefined)));
		}
		const stored = await read();
		const isOld = failed !== undefined;
		if (!stored) return { state: 'unknown', isNewer: false, isOld };
		const { latest, checked } = stored;
		if (!latest) return { state: 'unreleased', isNewer: false, isOld };
		const newer = isNewer(latest, version);
		return {
			state: 'known',
			latest,
			checked,
			isNewer: newer,
			...(newer && {
				command: `pnpm add github:${REPOSITORY}#v${latest}`,
				release: `https://github.com/${REPOSITORY}/releases/tag/v${latest}`,
			}),
			isOld,
		};
	};
}
