import type { ImportRow } from '../../server/import/import-types.ts';
import type { Step } from '../ui/Steps.svelte';

type Source = ImportRow['source'];

/** Both sources go one way: get the content, look at it, move it, publish it. */
const STEPS = {
	wordpress: [
		['export', 'Export'],
		['upload', 'Upload'],
		['review', 'Review'],
		['choose', 'Choose'],
		['check', 'Check'],
		['import', 'Import'],
		['publish', 'Publish'],
	],
	csv: [
		['template', 'Template'],
		['upload', 'Upload'],
		['check', 'Check'],
		['import', 'Import'],
		['publish', 'Publish'],
	],
} as const;

export type ImportStepId = (typeof STEPS)[Source][number][0];
export type StepLinks = Partial<Record<ImportStepId, string | undefined>>;

/** `links`: the steps that can be opened from here. */
export function stepsOf(source: Source, current: ImportStepId, links: StepLinks = {}): Step[] {
	const steps: readonly (readonly [ImportStepId, string])[] = STEPS[source];
	const now = steps.findIndex(([id]) => id === current);
	return steps.map(([id, label], index) => ({
		id,
		label,
		state: index < now ? 'done' : index === now ? 'current' : 'next',
		href: links[id],
	}));
}

/** The first two steps of a table know the collection and the language by their address. */
export const tableLink = (step: 'template' | 'upload', collection?: string, locale?: string) => {
	const query = new URLSearchParams({
		...(collection && { collection }),
		...(locale && { locale }),
	});
	return `/admin/import/csv${step === 'upload' ? '/upload' : ''}${query.size > 0 ? `?${query}` : ''}`;
};
