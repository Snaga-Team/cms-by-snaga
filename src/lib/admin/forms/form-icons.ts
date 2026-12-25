import { Mail, SquareCheck } from '@lucide/svelte';
import { iconOf } from '../blueprints/field-icons.ts';

export const formIconOf = (type: string) =>
	type === 'email' ? Mail : type === 'consent' ? SquareCheck : iconOf(type);
