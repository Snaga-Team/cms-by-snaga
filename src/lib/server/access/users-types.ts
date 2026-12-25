import type { Role } from '../../role.ts';
import type { SignInMethods } from './sign-in-methods-types.ts';

export type UserStatus = 'active' | 'disabled' | 'invited' | 'expired';

interface RoleName {
	handle: string;
	title: string;
}

export interface GroupName {
	handle: string;
	name: string;
}

/** What the signed-in person may do with one account. */
export interface AccountRights {
	edit: boolean;
	assignRole: boolean;
	endSessions: boolean;
	/** Also enabling. */
	disable: boolean;
	remove: boolean;
}

export interface UserRow {
	id: string;
	/** Empty until the person accepts the invitation. */
	name: string;
	/** Undefined for someone who may only view the list. */
	email: string | undefined;
	status: UserStatus;
	roles: RoleName[];
	/** Undefined without the right to view groups. */
	groups: GroupName[] | undefined;
	lastLogin: string | undefined;
	/** Undefined for an invitation. */
	may: AccountRights | undefined;
}

export interface UserList {
	rows: UserRow[];
	/** Undefined without the right to invite. */
	invite:
		| {
				/** What this person may give. */
				roles: RoleName[];
				groups: GroupName[] | undefined;
				/** False: no mail server is set, so the link has to be sent by hand. */
				sendsEmail: boolean;
		  }
		| undefined;
}

export interface UserView {
	id: string;
	name: string;
	status: 'active' | 'disabled';
	roles: RoleName[];
	/** Undefined for someone who may only view the list. */
	private: { email: string; lastLogin: string | undefined; sessions: number } | undefined;
	/** Roles to choose from. Undefined without the right to change the role. */
	choices: RoleName[] | undefined;
	/** Undefined without the right to view groups. */
	groups: GroupName[] | undefined;
	/** Undefined without the right to manage members. */
	groupChoices: GroupName[] | undefined;
	may: AccountRights;
}

/** What to know before a user is deleted. */
export interface UserEntries {
	entries: number;
	/** Who can take them over. */
	authors: { id: string; label: string }[];
}

export interface ProfileView {
	name: string;
	email: string;
	roles: string[];
	groups: string[];
	allowedSites: Role['sites'];
	sites: { locale: string }[];
	signIn: SignInMethods;
}

export interface InvitationLink {
	/** Shown once: the server keeps only a hash of it. */
	link: string;
	expires: string;
	/** `off`: the site sends no email. After `failed` the link still works. */
	email: 'sent' | 'failed' | 'off';
}
