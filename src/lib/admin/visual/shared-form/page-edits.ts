import type { Operation } from '../../../arrangement.ts';
import { partsOf, writePath, type CompositionNode } from '../../../composition.ts';
import type { Values } from '../../../merge.ts';
import { arrangePage, type PageOutcome } from '../../../translated-page.ts';
import type { DraftForm } from '../../content/draft-form.svelte.ts';

export function componentsOf(form: DraftForm, handle: string) {
	const field = form.fields.find((one) => one.handle === handle);
	return field?.type === 'visual_editor' ? field.components : {};
}
/** `values` with one more edit, whose name may be a path to a value of an element. */
export function withEdit(form: DraftForm, values: Values, path: string, value: unknown): Values {
	if (!form.has(path, values)) return values;
	return { ...values, [partsOf(path).field]: writePath(values, path, value) };
}
export function arrangeIn(
	form: DraftForm,
	values: Values,
	field: string,
	operations: readonly Operation[],
	isLocked?: (node: CompositionNode) => boolean,
): PageOutcome {
	return arrangePage(
		componentsOf(form, field),
		values[field],
		form.isTranslation ? { page: form.origin?.[field] } : undefined,
		operations,
		isLocked,
	);
}
