import { AsyncLocalStorage } from 'node:async_hooks';
import type { FieldError } from '../blueprints/blueprint-types.ts';

/** How the form on the page of this request looks after it was sent without JavaScript. */
export interface FormState {
	/** Id of the form. */
	form: string;
	/** By the handle of the field. */
	values: Record<string, unknown>;
	errors: FieldError[];
	/** About the whole form. */
	message: string | undefined;
	sent: boolean;
}
const states = new AsyncLocalStorage<FormState>();

export const withFormState = <T>(state: FormState, answer: () => T): T => states.run(state, answer);

export function formStateOf(form: string): FormState | undefined {
	const state = states.getStore();
	return state?.form === form ? state : undefined;
}
