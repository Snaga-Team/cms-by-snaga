import type { UserStatus } from './users-types.ts';

export interface GroupRow {
	handle: string;
	name: string;
	description: string;
	users: number;
	/** Titles of the roles its members have. */
	roles: string[];
	updated: string;
}

export interface GroupList {
	rows: GroupRow[];
	/** `roles`: the person may also see the list of roles. */
	may: { create: boolean; remove: boolean; roles: boolean };
}

export interface GroupPerson {
	id: string;
	/** Empty for an invited person. */
	name: string;
	/** Undefined for someone who may only view the list of users. */
	email: string | undefined;
	roles: string[];
	status: UserStatus;
}

export interface GroupView extends GroupRow {
	/** Goes back with every change. */
	seen: string;
	/** Undefined without the right to view users. */
	members: GroupPerson[] | undefined;
	/** Everybody who can be a member. Undefined without the right to manage members. */
	people: GroupPerson[] | undefined;
	may: { create: boolean; remove: boolean; edit: boolean };
}
