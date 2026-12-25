import type { Field } from '../../server/blueprints/blueprint-schema.ts';
import type { BlueprintCheck } from '../../server/blueprints/blueprint-types.ts';
import { isValues } from '../../structure.ts';
import type { Values } from '../../merge.ts';

const WORDS = 'A practical guide to building things that last';
const samples: Record<string, unknown> = {
	email: 'name@example.com',
	url: 'https://example.com',
	phone: '+44 20 7946 0000',
};
const clamp = (number: number, min: unknown, max: unknown) =>
	Math.min(
		Math.max(number, typeof min === 'number' ? min : -Infinity),
		typeof max === 'number' ? max : Infinity,
	);
const cut = (text: string, max: number | undefined) => text.slice(0, max ?? text.length).trim();

function sampleOf(field: Field, check: BlueprintCheck): unknown {
	const { choices, entryChoices, peopleChoices, formChoices } = check;
	switch (field.type) {
		case 'text':
			if (field.handle === 'title') return cut('Designing for the long term', field.max_length);
			if (field.handle === 'slug') return 'designing-for-the-long-term';
			return field.format ? samples[field.format] : cut(WORDS, field.max_length);
		case 'textarea':
			return cut(`${WORDS}. Written as a sample for the preview.`, field.max_length);
		case 'rich_text':
			return {
				type: 'doc',
				content: [{ type: 'paragraph', content: [{ type: 'text', text: `${WORDS}.` }] }],
			};
		case 'number':
			return clamp(5, field.min, field.max);
		case 'toggle':
			return true;
		case 'select':
			return field.multiple
				? field.options.slice(0, clamp(2, field.min, field.max)).map(({ value }) => value)
				: field.options[0]?.value;
		case 'radio':
			return field.options[0]?.value;
		case 'checkboxes':
			return field.options.slice(0, clamp(2, field.min, field.max)).map(({ value }) => value);
		case 'date':
			return field.min ?? field.max ?? '2026-12-18';
		case 'time':
			return field.min ?? field.max ?? '09:30';
		case 'datetime':
			return field.min ?? field.max ?? '2026-12-18T09:30';
		case 'link':
			return [{ url: 'https://example.com', label: 'Read more' }];
		case 'color':
			return field.palette?.[0]?.value ?? '#336699';
		case 'code':
			return 'const answer = 42;';
		case 'json':
			return '{ "answer": 42 }';
		case 'taxonomy':
			return choices?.[field.taxonomy]
				?.slice(0, clamp(2, field.min, field.max))
				.map(({ id }) => ({ term: id }));
		case 'entries': {
			const fitting = entryChoices.filter(({ id }) =>
				field.collections.includes(id.split('/')[0]!),
			);
			return fitting.slice(0, clamp(1, field.min, field.max)).map(({ id }) => ({ entry: id }));
		}
		case 'users':
			return peopleChoices
				?.slice(0, clamp(1, field.min, field.max))
				.map(({ id }) => ({ user: id }));
		case 'forms':
			return formChoices
				?.filter(({ id }) => field.forms?.includes(id) ?? true)
				.slice(0, clamp(1, field.min, field.max))
				.map(({ id }) => ({ form: id }));
		case 'repeater': {
			const row = samplesOf(field.fields, check);
			return Array.from({ length: clamp(2, field.min, field.max) }, () => ({ ...row }));
		}
		case 'visual_editor':
			return [{ id: 'sample', component: 'heading', props: { text: WORDS } }];
		// A file of the library would say that it is used here.
		default:
			return undefined;
	}
}

/** Plausible values for the preview of a form. Defaults of the blueprint win. */
export const sampleValues = (check: BlueprintCheck): Values =>
	samplesOf(check.fields ?? [], check, check.defaults);

function samplesOf(fields: Field[], check: BlueprintCheck, defaults: Values = {}): Values {
	const values = fields.map((field) => {
		const own = defaults[field.handle];
		return [
			field.handle,
			field.type === 'group'
				? samplesOf(field.fields, check, isValues(own) ? own : {})
				: (own ?? field.default ?? sampleOf(field, check)),
		];
	});
	return Object.fromEntries(values.filter(([, value]) => value !== undefined));
}
