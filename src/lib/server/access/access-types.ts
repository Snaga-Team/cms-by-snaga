import type { Role } from '../../role.ts';

export interface User {
	id: string;
	name: string;
	email: string;
	roles: string[];
}

export interface Session {
	id: string;
	user: User;
	/** Set when the session was prolonged: the browser needs the new expiry date. */
	setCookie: string[];
}

export interface Account extends User {
	disabled: boolean;
	lastLogin: string | undefined;
}

/** `last-admin`: refused, because nobody could manage the project afterwards. */
export type AccountChange = 'done' | 'missing' | 'last-admin';

/** Who a page or a list names. */
export interface AccountSource {
	account: (id: string) => Account | undefined;
}

export interface Access {
	/** The built-in role: everything is allowed and no file can take that away. */
	admin: boolean;
	roles: Role[];
}
