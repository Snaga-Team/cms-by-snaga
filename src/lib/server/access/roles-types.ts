import type { Role } from '../../role.ts';
import type { Site } from '../../sites.ts';

export interface RoleRow {
	handle: string;
	title: string;
	description: string;
	builtIn: boolean;
	/** With the invited ones. Undefined without the right to view assigned users. */
	users: number | undefined;
	updated: string | undefined;
}

export interface RoleRights {
	create: boolean;
	/** A copy is a new role with permissions, so it needs both rights. */
	copy: boolean;
	remove: boolean;
	viewUsers: boolean;
}

export interface RoleList {
	rows: RoleRow[];
	/** `groups`: the person may also see the list of groups. */
	may: RoleRights & { groups: boolean };
}

export interface RoleView {
	handle: string;
	builtIn: boolean;
	role: Role;
	/** Version of the file. Goes back with every change. */
	seen: string;
	users: number | undefined;
	sites: Site[];
	collections: { handle: string; title: string }[];
	may: RoleRights & { edit: boolean; permissions: boolean };
}

export interface RoleUser {
	id: string;
	/** Empty for an invited person. */
	name: string;
	email: string;
	invited: boolean;
}
