import { createHash } from 'node:crypto';
import { SEO, SETTINGS, THEME } from '../../admin-path.ts';
import { can, canSection, canSeo } from '../access/access.ts';
import type { Access } from '../access/access-types.ts';
import { readBlueprint } from '../blueprints/blueprint-read.ts';
import { listCollections } from '../storage/collections.ts';
import { NotAllowedError } from '../content/deleted-api.ts';
import { dataOf, listVersions } from '../globals/globals.ts';
import {
	DoesNotFitError,
	findReferences,
	kindOf,
	type Reference,
	type RefersTo,
} from './references.ts';
import { HalfChangedError } from '../storage/files.ts';
import { apiError, forbidden } from '../responses.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Content');

/** A place that uses a file or a term. */
export interface UseRow {
	collection: string;
	key: string;
	locale: string;
	version: Reference['version'];
	/** Handle of the field, and what people call it. */
	field: string;
	label: string;
	title: string;
}

export interface Uses {
	/** Only those the person may see. */
	uses: UseRow[];
	/**
	 * Why the person cannot change the thing: something they do not see uses it, or something they
	 * may not edit or publish.
	 */
	restricted: 'hidden' | 'rights' | undefined;
	/** Sent back with a change: it stops when something else uses the thing by then. */
	seen: string;
}

export class UsesChangedError extends Error {
	override name = 'UsesChangedError';
}

export async function collect<T>(items: AsyncIterable<T>): Promise<T[]> {
	const list: T[] = [];
	for await (const item of items) list.push(item);
	return list;
}

/** The settings of SEO have rights of their own, by key. What stands there is the same on all sites. */
function mayUse(access: Access, action: 'view' | 'edit' | 'publish', place: Reference): boolean {
	const { collection, key, locale } = place;
	if (collection === SETTINGS) {
		return canSection(access, 'settings', action === 'view' ? 'view' : 'manage');
	}
	if (collection === THEME) {
		return canSection(access, 'templates', action === 'view' ? 'view' : 'manage');
	}
	if (collection !== SEO) return can(access, action, collection, locale);
	const isView = action === 'view';
	const [area, handle] = key.split('/');
	if (!handle)
		return canSeo(access, isView ? 'view' : area === 'social' ? 'social' : 'metadata', '');
	const seesOwner =
		area === 'taxonomies'
			? canSection(access, 'taxonomies', 'view')
			: can(access, 'view', handle, locale);
	return seesOwner && canSeo(access, isView ? 'view' : 'collections', '');
}

/**
 * A change of the thing changes the live pages with it, so it takes the right to publish them.
 * `stamp` names the state of the thing itself.
 */
export async function reviewUses(root: string, access: Access, refersTo: RefersTo, stamp: string) {
	const references = await collect(findReferences(root, refersTo));
	const visible = references.filter((place) => mayUse(access, 'view', place));
	const allowed = visible.every((place) =>
		mayUse(access, place.version === 'live' ? 'publish' : 'edit', place),
	);
	const names = visible.map(({ collection, key, locale, version, field }) =>
		JSON.stringify([collection, key, locale, version, field]),
	);
	return {
		references: visible,
		restricted:
			visible.length < references.length ? 'hidden' : allowed ? undefined : ('rights' as const),
		seen: createHash('sha256')
			.update([stamp, ...names.sort()].join('\n'))
			.digest('hex'),
	} as const;
}
type Review = Awaited<ReturnType<typeof reviewUses>>;

/** Throws when the person may not change the thing, or saw another list of its uses. */
export function requireUses(now: Review, seen: string, thing: string): void {
	if (now.restricted) {
		throw new NotAllowedError(
			`Your role does not cover everything that uses this ${thing}. Ask a site administrator.`,
		);
	}
	if (now.seen !== seen) throw new UsesChangedError(`Something else uses the ${thing} now`);
}

export async function describeUses(
	root: string,
	{ references, restricted, seen }: Review,
): Promise<Uses> {
	const labels = new Map([
		[`${SEO}/favicon`, 'Favicon'],
		[`${SEO}/social_image`, 'Social image'],
		[`${SEO}/x_image`, 'X image'],
		[`${SETTINGS}/logo`, 'Logo'],
		[`${THEME}/font`, 'Font'],
	]);
	for (const collection of await listCollections(root)) {
		if (!references.some((use) => use.collection === collection.handle)) continue;
		for (const { handle, label } of (await readBlueprint(root, collection)).fields) {
			labels.set(`${collection.handle}/${handle}`, label);
		}
	}
	// Each set has fields of its own.
	for (const { collection, key } of references) {
		const kind = kindOf(collection);
		if (!kind || labels.has(`${collection}/${key}`)) continue;
		labels.set(`${collection}/${key}`, key);
		const data = dataOf(await listVersions(root, kind, key));
		for (const { handle, label } of (await kind.readBlueprint(root, key, data)).fields) {
			labels.set(`${collection}/${key}/${handle}`, label);
		}
	}
	const nameOf = ({ collection, key, field }: Reference) =>
		kindOf(collection) ? `${collection}/${key}/${field}` : `${collection}/${field}`;
	const uses = references.map((reference): UseRow => {
		const { value: _, ...use } = reference;
		return { ...use, label: labels.get(nameOf(reference)) ?? use.field };
	});
	return { uses, restricted, seen };
}

/** `half` says what is left after a change that could not be finished or undone. */
export function usesError(
	error: unknown,
	{ thing, half }: { thing: string; half: string },
): Response | undefined {
	if (error instanceof NotAllowedError) return forbidden(error.message);
	if (error instanceof UsesChangedError) {
		return apiError(409, 'uses-changed', `The ${thing} or the list of its uses changed`);
	}
	if (error instanceof DoesNotFitError) {
		return apiError(422, 'does-not-fit', `This ${thing} does not fit every place`, {
			problems: error.problems,
		});
	}
	if (error instanceof HalfChangedError) {
		logError(error);
		return apiError(500, 'half-changed', half);
	}
	return undefined;
}
