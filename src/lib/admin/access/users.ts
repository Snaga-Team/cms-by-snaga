import type { UserStatus } from '../../server/access/users-types.ts';

export const statuses: Record<UserStatus, string> = {
	active: 'Active',
	disabled: 'Disabled',
	invited: 'Invited',
	expired: 'Invitation expired',
};

/** `AK` for Anna Maria Kovač. */
export const initialsOf = (name: string) =>
	name
		.split(/\s+/)
		.filter(Boolean)
		.map((word) => [...word][0])
		.filter((_, index, all) => index === 0 || index === all.length - 1)
		.join('')
		.toUpperCase();
