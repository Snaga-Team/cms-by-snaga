import type { FontValue } from '../../theme.ts';
import { count } from '../format.ts';

/** `2 files, serif`. The family is only a name inside the CSS, so nobody needs to see it. */
export const describeFontValue = ({ files, fallback }: FontValue): string =>
	`${count(files.length, 'file')}, ${fallback}`;
