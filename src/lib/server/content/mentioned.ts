import { findAssets } from '../assets/assets.ts';
import { assetIdsIn, entryIdsIn, formIdsIn, termIdsIn } from '../blueprints/references-in.ts';
import { type Mentioned } from '../blueprints/field-checks.ts';
import { listCollections } from '../storage/collections.ts';
import { listRefs } from './entry-files.ts';
import { listForms } from '../forms/forms.ts';
import { findTerms } from '../taxonomies/taxonomies.ts';

/** Files, terms, entries and forms that data refers to and that still exist. */
export async function findMentioned(root: string, data: unknown): Promise<Required<Mentioned>> {
	return {
		files: await findAssets(root, assetIdsIn(data)),
		terms: await findTerms(root, termIdsIn(data)),
		entries: await findEntryIds(root, entryIdsIn(data)),
		forms: await findFormIds(root, formIdsIn(data)),
	};
}

async function findFormIds(root: string, ids: ReadonlySet<string>): Promise<Set<string>> {
	if (ids.size === 0) return new Set();
	return new Set((await listForms(root)).map(({ id }) => id).filter((id) => ids.has(id)));
}

async function findEntryIds(root: string, ids: ReadonlySet<string>): Promise<Set<string>> {
	const found = new Set<string>();
	if (ids.size === 0) return found;
	for (const { handle } of await listCollections(root)) {
		if (![...ids].some((id) => id.startsWith(`${handle}/`))) continue;
		for (const { key } of await listRefs(root, handle)) {
			if (ids.has(`${handle}/${key}`)) found.add(`${handle}/${key}`);
		}
	}
	return found;
}
