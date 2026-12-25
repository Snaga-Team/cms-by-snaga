import { untrack } from 'svelte';

/**
 * What a prop, or something that follows one, says when the component starts. It is read once, on
 * purpose: later values are not taken. Without this the compiler warns about such a read
 * (`state_referenced_locally`), and here the warning would hide one that is a mistake.
 */
export const initially = <T>(read: () => T): T => untrack(read);
