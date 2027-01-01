import { isBlankText, isRichText } from './rich-text.ts';
import { isValues } from './structure.ts';

export const isEmpty = (value: unknown): boolean =>
	value === undefined ||
	value === null ||
	value === '' ||
	(Array.isArray(value) && value.length === 0) ||
	(isRichText(value)
		? isBlankText(value)
		: // The same as on the server: a group with nothing in it.
			isValues(value) && Object.values(value).every(isEmpty));
