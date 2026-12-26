import Mail from '@lucide/svelte/icons/mail';
import SquareCheck from '@lucide/svelte/icons/square-check';
import { iconOf } from '../blueprints/field-icons.ts';

export const formIconOf = (type: string) =>
	type === 'email' ? Mail : type === 'consent' ? SquareCheck : iconOf(type);
