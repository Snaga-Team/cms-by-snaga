import { createCollection } from '../content/collection-changes.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import type { Project } from '../content/entry-types.ts';
import type { Collection } from '../storage/collections.ts';
import { inWriteQueue } from '../storage/files.ts';
import { createTaxonomy } from '../taxonomies/taxonomy-changes.ts';
import { withJournal, type JournalItem } from './journal.ts';
import { Halt } from './work.ts';

export interface NewTaxonomy {
	handle: string;
	title: string;
}
export interface NewCollection {
	collection: Collection;
	/** The file of its blueprint. */
	text: string;
}
/** What has to be on the site before the entries, and is not there yet. */
export interface Structure {
	taxonomies: readonly NewTaxonomy[];
	collections: readonly NewCollection[];
}

/** Taxonomies come first: blueprints refer to them. Without any of it there is no import. */
export async function createStructure(
	project: Project,
	id: string,
	{ taxonomies, collections }: Structure,
	/** Of the journal, from the times before. */
	items: readonly JournalItem[],
	before: () => Promise<void>,
	after: (made: { collection: string } | { taxonomy: string }) => void,
): Promise<void> {
	const { root } = project;
	const make = async (
		item: { collection: string } | { taxonomy: string },
		create: () => Promise<void>,
	) => {
		await before();
		const isNoted = items.some((one) =>
			'collection' in item
				? 'collection' in one && one.collection === item.collection
				: 'taxonomy' in one && one.taxonomy === item.taxonomy,
		);
		try {
			// The server can have stopped between the line and the thing.
			await inWriteQueue(() => (isNoted ? create() : withJournal(root, id, item, create)));
		} catch (error) {
			if (!(error instanceof InvalidFieldsError)) throw error;
			const [name] = Object.values(item) as [string];
			throw new Halt(`“${name}” could not be created. ${error.errors[0]!.message}`);
		}
		after(item);
	};
	for (const { handle, title } of taxonomies) {
		await make({ taxonomy: handle }, () => createTaxonomy(project, { handle, title }));
	}
	for (const { collection, text } of collections) {
		const { handle, title } = collection;
		await make({ collection: handle }, () => createCollection(project, { handle, title }, text));
	}
}
