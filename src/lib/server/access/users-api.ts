import type { ApiContext } from '../api-context.ts';
import { json } from '@sveltejs/kit';
import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { z } from 'zod';
import { teamActions } from '../../role.ts';
import { ADMIN, canTeam, givesMoreThan } from './access.ts';
import type { Access, Account, AccountChange } from './access-types.ts';
import { accountSchema } from './accounts.ts';
import type { Auth } from './auth.ts';
import { countEntriesBy, reassignEntries } from '../content/entry-files.ts';
import type { Project } from '../content/entry-types.ts';
import { inWriteQueue } from '../storage/files.ts';
import { findBranding } from '../settings/branding.ts';
import { invitationMail } from './mail.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { adminRole, change, nameRoles, readRole, readRoles } from './roles-api.ts';
import type {
	AccountRights,
	GroupName,
	InvitationLink,
	ProfileView,
	UserEntries,
	UserList,
	UserRow,
	UserStatus,
	UserView,
} from './users-types.ts';
import { managesMembers } from './access.ts';

/** An account or a pending invitation. */
interface Person {
	id: string;
	/** Empty until the person accepts the invitation. */
	name: string;
	email: string;
	status: UserStatus;
	/** Handles. */
	roles: string[];
	account?: Account;
}

export function listPeople(auth: Pick<Auth, 'users' | 'invitations'>): Person[] {
	const now = new Date().toISOString();
	return [
		...auth.users().map((account): Person => {
			const { id, name, email, roles, disabled } = account;
			return { id, name, email, roles, status: disabled ? 'disabled' : 'active', account };
		}),
		...auth.invitations.list().map(({ id, email, role, expires }): Person => {
			const status = expires > now ? 'invited' : 'expired';
			return { id, name: '', email, roles: [role], status };
		}),
	];
}

/** Someone who may only view the list of users learns no addresses. */
export const seesPrivate = (access: Access) =>
	teamActions.users.some((action) => action !== 'view' && canTeam(access, 'users', action));

const inviteSchema = z.strictObject({
	email: accountSchema.shape.email,
	role: z.string(),
	groups: z.array(z.string()).optional(),
});
const nameSchema = accountSchema.pick({ name: true });
const updateSchema = z.strictObject({
	name: accountSchema.shape.name.optional(),
	role: z.string().optional(),
	/** Only the differences: someone else can change other groups of the person meanwhile. */
	joins: z.array(z.string()).default([]),
	leaves: z.array(z.string()).default([]),
});
const deleteSchema = z.strictObject({ newAuthor: z.string().optional() });
const tokenSchema = z.strictObject({ token: z.string() });
const acceptSchema = accountSchema.omit({ email: true }).extend({ token: z.string() });
const passkeyStartSchema = acceptSchema.omit({ password: true });
const passkeyAcceptSchema = passkeyStartSchema.extend({
	passkey: z.looseObject({ id: z.string(), response: z.looseObject({}) }),
});

/** Answers `/admin/api/users…`. The session is already checked, the rights are not. */
export async function handleUsersApi({
	project: { root, config },
	auth,
	access,
	request,
	path,
	session: { user: inviter },
	mailer,
}: Pick<
	ApiContext,
	'project' | 'auth' | 'access' | 'request' | 'path' | 'session' | 'mailer'
>): Promise<Response> {
	const [, first, second, ...rest] = path.split('/');
	const { method } = request;
	if (rest.length > 0 || !canTeam(access, 'users', 'view')) return notFound();

	const locales = config.sites.map(({ locale }) => locale);
	// An invitation makes a user and gives a role, so it needs both rights.
	const mayInvite = canTeam(access, 'users', 'create') && canTeam(access, 'users', 'assign-roles');

	const showPrivate = seesPrivate(access);
	const mayGroup = managesMembers(access);
	const allGroups = () => auth.groups.list().map(nameGroup);
	const groupsOf = (id: string) =>
		canTeam(access, 'groups', 'view') ? auth.groups.groupsOf(id).map(nameGroup) : undefined;
	/** Undefined when this person may put someone into these groups. */
	function refuseGroups(handles: string[]): Response | undefined {
		if (handles.length > 0 && !mayGroup) return forbidden();
		return handles.every((handle) => auth.groups.get(handle))
			? undefined
			: invalidAnswer('groups', 'This group does not exist');
	}
	/** Otherwise any of these rights could be used to push an administrator out. */
	const isProtected = ({ roles }: Account) => roles.includes(ADMIN) && !access.admin;
	const rightsOver = (account: Account): AccountRights => {
		const may = (action: (typeof teamActions.users)[number]) =>
			!isProtected(account) && canTeam(access, 'users', action);
		return {
			edit: may('edit'),
			assignRole: may('assign-roles'),
			endSessions: may('end-sessions'),
			disable: may('disable'),
			remove: may('delete'),
		};
	};

	/** Names of all roles, and those this person may give. */
	async function describeRoles() {
		const roles = await readRoles(root);
		const named = nameRoles(roles);
		const given = roles.filter(({ data }) => !givesMoreThan(access, data, undefined, locales));
		return {
			named,
			choices: [...(access.admin ? [ADMIN] : []), ...given.map((r) => r.handle)].map(named),
		};
	}

	/** Undefined when this person may give the role. */
	async function refuseRole(role: string): Promise<Response | undefined> {
		if (role === ADMIN) return access.admin ? undefined : tooMuch();
		const file = await readRole(root, role);
		if (!file) return invalidAnswer('role', 'This role does not exist');
		return givesMoreThan(access, file.data, undefined, locales) ? tooMuch() : undefined;
	}

	async function list(): Promise<Response> {
		const { named, choices } = await describeRoles();
		const rows = listPeople(auth).map(({ account, roles, ...person }): UserRow => ({
			...person,
			roles: roles.map(named),
			groups: groupsOf(person.id),
			lastLogin: account?.lastLogin,
			may: account && rightsOver(account),
		}));
		return json({
			rows: showPrivate ? rows : rows.map((row) => ({ ...row, email: undefined })),
			invite: mayInvite
				? {
						roles: choices,
						groups: mayGroup ? allGroups() : undefined,
						sendsEmail: mailer !== undefined,
					}
				: undefined,
		} satisfies UserList);
	}

	/** `find` runs in the write queue, so that the role cannot be deleted in between. */
	async function invite(
		find: () => { email: string; role: string; groups?: string[] } | undefined,
	): Promise<Response> {
		const made = await inWriteQueue(async () => {
			const target = find();
			if (!target) return { refused: notFound() };
			const { email, role, groups } = target;
			const refused = (await refuseRole(role)) ?? refuseGroups(groups ?? []);
			if (refused) return { refused };
			if (auth.hasUser(email)) {
				return { refused: invalidAnswer('email', 'This person already has an account') };
			}
			const { title } = (await describeRoles()).named(role);
			const invitation = auth.invitations.create(email, role);
			// A second invitation to the same address replaces the first one, its groups included.
			if (groups) {
				const { id } = auth.invitations.list().find((made) => made.email === email)!;
				const leaves = auth.groups.groupsOf(id).filter(({ handle }) => !groups.includes(handle));
				auth.groups.change(
					id,
					groups,
					leaves.map(({ handle }) => handle),
				);
			}
			return { email, title, ...invitation };
		});
		if (made.refused) return made.refused;
		const { email, title, token, expires } = made;
		// The browser keeps the part after `#` to itself, so the token stays out of access logs.
		const link = `${new URL(request.url).origin}/admin/invite#${token}`;
		// After the queue: a slow mail server must not hold up everyone who saves.
		const { name: site, dates } = await findBranding({ root, config });
		const mail = invitationMail({ site, inviter: inviter.name, role: title }, link, expires, dates);
		const sent = mailer && (await mailer.send(email, mail));
		return json(
			{
				link,
				expires,
				email: sent === undefined ? 'off' : sent ? 'sent' : 'failed',
			} satisfies InvitationLink,
			{ status: 201 },
		);
	}

	async function view(id: string): Promise<Response> {
		const account = auth.account(id);
		if (!account) return notFound();
		const { named, choices } = await describeRoles();
		const { name, email, lastLogin, disabled } = account;
		const roles = account.roles.map(named);
		const may = rightsOver(account);
		const others = roles.filter((role) => !choices.some(({ handle }) => handle === role.handle));
		return json({
			id,
			name,
			status: disabled ? 'disabled' : 'active',
			roles,
			private: showPrivate ? { email, lastLogin, sessions: auth.openSessions(id) } : undefined,
			choices: may.assignRole ? [...others, ...choices] : undefined,
			groups: groupsOf(id),
			groupChoices: mayGroup ? allGroups() : undefined,
			may,
		} satisfies UserView);
	}

	async function update(id: string, { name, role, joins, leaves }: z.infer<typeof updateSchema>) {
		const account = auth.account(id);
		if (!account) return notFound();
		const may = rightsOver(account);
		const renamed = name !== undefined && name !== account.name;
		const moved = role !== undefined && (account.roles.length !== 1 || account.roles[0] !== role);
		if ((renamed && !may.edit) || (moved && !may.assignRole)) return refuseAccount(account);
		if (leaves.length > 0 && !mayGroup) return forbidden();
		const refused = (moved ? await refuseRole(role) : undefined) ?? refuseGroups(joins);
		if (refused) return refused;
		const result = auth.updateAccount(id, {
			name: renamed ? name : undefined,
			role: moved ? role : undefined,
		});
		if (result !== 'done') return failed(result);
		auth.groups.change(id, joins, leaves);
		return view(id);
	}

	async function enable(account: Account): Promise<Response> {
		// The role could be widened or deleted while the account was closed.
		if (account.roles.length === 0) return invalidAnswer('role', 'Choose a role first');
		for (const role of account.roles) {
			const refused = await refuseRole(role);
			if (refused) return refused;
		}
		const result = auth.setDisabled(account.id, false);
		return result === 'done' ? view(account.id) : failed(result);
	}

	const authorsBesides = (id: string) =>
		auth.users().filter((account) => account.id !== id && !account.disabled);

	async function remove(id: string, newAuthor: string | undefined): Promise<Response> {
		const account = auth.account(id);
		if (!account) return notFound();
		if (!account.disabled) return apiError(409, 'active', 'Disable the account before deleting it');
		if ((await countEntriesBy(root, id)) > 0) {
			if (!newAuthor || !authorsBesides(id).some((author) => author.id === newAuthor)) {
				return invalidAnswer('newAuthor', 'Choose who gets the entries');
			}
			// Before the account: if a file cannot be written, nothing is lost and it can be repeated.
			await reassignEntries(root, id, newAuthor);
		}
		return auth.deleteAccount(id) ? json({ deleted: true }) : notFound();
	}

	const refuseAccount = (account: Account) =>
		isProtected(account)
			? forbidden('Only an administrator can manage an administrator')
			: forbidden();

	async function handleAccount(id: string, action: string | undefined): Promise<Response> {
		const account = auth.account(id);
		if (!account) return notFound();
		const may = rightsOver(account);
		if (action === undefined) {
			if (method === 'GET') return view(id);
			if (method === 'PUT') {
				if (!may.edit && !may.assignRole && !mayGroup) return refuseAccount(account);
				const body = await readBody(request, updateSchema);
				return body.response ?? change(() => update(id, body.data));
			}
			if (method === 'DELETE') {
				if (!may.remove) return refuseAccount(account);
				const body = await readBody(request, deleteSchema);
				return body.response ?? change(() => remove(id, body.data.newAuthor));
			}
			return notFound();
		}
		if (action === 'entries' && method === 'GET') {
			if (!may.remove) return refuseAccount(account);
			const authors = authorsBesides(id);
			return json({
				entries: await countEntriesBy(root, id),
				authors: authors.map(({ id, name, email }) => ({
					id,
					// Two people can have one name, and a wrong choice cannot be undone.
					label: authors.filter((a) => a.name === name).length > 1 ? `${name} · ${email}` : name,
				})),
			} satisfies UserEntries);
		}
		if (method !== 'POST') return notFound();
		if (action === 'end-sessions') {
			if (!may.endSessions) return refuseAccount(account);
			auth.endSessions(id);
			return view(id);
		}
		if (action === 'disable') {
			if (!may.disable) return refuseAccount(account);
			const result = auth.setDisabled(id, true);
			return result === 'done' ? view(id) : failed(result);
		}
		if (action === 'enable') {
			if (!may.disable) return refuseAccount(account);
			return change(async () => {
				const current = auth.account(id);
				return current ? enable(current) : notFound();
			});
		}
		return notFound();
	}

	if (first === undefined) return method === 'GET' ? list() : notFound();
	if (first !== 'invitations') return handleAccount(first, second);
	const id = second;
	if (!mayInvite) return forbidden();
	if (id === undefined) {
		if (method !== 'POST') return notFound();
		const body = await readBody(request, inviteSchema);
		return body.response ?? invite(() => body.data);
	}
	if (method === 'POST') {
		return invite(() => auth.invitations.get(id));
	}
	if (method === 'DELETE') {
		return auth.invitations.remove(id) ? json({ revoked: true }) : notFound();
	}
	return notFound();
}

/** Answers `/admin/api/profile`: the own account, open to everyone who is signed in. */
export async function handleProfileApi({
	project: { root, config },
	auth,
	session: { user },
	request,
}: Pick<ApiContext, 'project' | 'session' | 'request'> & {
	auth: Pick<Auth, 'updateAccount' | 'groups' | 'signInMethods'>;
}): Promise<Response> {
	if (request.method === 'GET') {
		const files = [];
		for (const handle of user.roles) {
			const file = await readRole(root, handle);
			if (file) files.push(file.data);
		}
		const roles = [...(user.roles.includes(ADMIN) ? [adminRole] : []), ...files];
		return json({
			name: user.name,
			email: user.email,
			roles: roles.map(({ title }) => title),
			groups: auth.groups.groupsOf(user.id).map(({ name }) => name),
			allowedSites: roles.some(({ sites }) => sites === 'all')
				? 'all'
				: [...new Set(roles.flatMap(({ sites }) => sites))],
			sites: config.sites,
			signIn: auth.signInMethods.of(user.id),
		} satisfies ProfileView);
	}
	if (request.method !== 'PUT') return notFound();
	const body = await readBody(request, nameSchema);
	if (body.response) return body.response;
	const result = auth.updateAccount(user.id, { name: body.data.name });
	return result === 'done' ? json({ name: body.data.name }) : failed(result);
}

/** In the queue, so that the role cannot be deleted between the check and the assignment. */
export const withRole = (root: string, role: string, assign: () => boolean): Promise<boolean> =>
	inWriteQueue(
		async () => (role === ADMIN || (await readRole(root, role)) !== undefined) && assign(),
	);

/**
 * Answers `/admin/api/invite…`, the only calls besides sign-in that work without a session. Every
 * unusable link gets the same answer.
 */
export async function handleInviteApi(
	{ root }: Project,
	auth: Pick<Auth, 'invitations' | 'acceptInvitation' | 'signInMethods' | 'startSession'>,
	request: Request,
	path: string,
): Promise<Response> {
	const find = async (token: string) => {
		const found = auth.invitations.find(token);
		if (!found) return undefined;
		// The file could be removed by hand after the invitation was made.
		return found.role === ADMIN || (await readRole(root, found.role)) ? found : undefined;
	};
	const accept = (person: Parameters<Auth['acceptInvitation']>[0]) =>
		auth.acceptInvitation(person, (assign) =>
			// In the queue, so that the role cannot be deleted between the check and the assignment.
			inWriteQueue(async () => (await find(person.token)) !== undefined && assign()),
		);
	if (request.method !== 'POST') return notFound();
	if (path === 'invite') {
		const body = await readBody(request, tokenSchema);
		if (body.response) return body.response;
		const found = await find(body.data.token);
		return found ? json({ email: found.email }) : unusable();
	}
	// The name comes first: a passkey for a refused form would stay on the device.
	if (path === 'invite/passkey') {
		const body = await readBody(request, passkeyStartSchema);
		if (body.response) return body.response;
		const found = await find(body.data.token);
		return found ? json(await auth.signInMethods.invite(found)) : unusable();
	}
	if (path === 'invite/passkey/accept') {
		const body = await readBody(request, passkeyAcceptSchema);
		if (body.response) return body.response;
		const { token, name } = body.data;
		const found = await find(token);
		if (!found) return unusable();
		const passkey = await auth.signInMethods.verifyInvited(
			found.id,
			// The library checks the answer of the browser itself.
			body.data.passkey as unknown as RegistrationResponseJSON,
			new URL(request.url).origin,
		);
		if (!passkey) return apiError(400, 'passkey', 'The passkey was not accepted. Try again.');
		if (!(await accept({ token, name, passkey }))) return unusable();
		const response = json({ accepted: true }, { status: 201 });
		for (const cookie of await auth.startSession(found.email, request.headers)) {
			response.headers.append('set-cookie', cookie);
		}
		return response;
	}
	if (path !== 'invite/accept') return notFound();
	const body = await readBody(request, acceptSchema);
	if (body.response) return body.response;
	const { token, name, password } = body.data;
	// Before the slow hash of the password: anyone can send this request.
	if (!(await find(token))) return unusable();
	return (await accept({ token, name, password }))
		? json({ accepted: true }, { status: 201 })
		: unusable();
}

const nameGroup = ({ handle, name }: GroupName): GroupName => ({ handle, name });
const failed = (result: Exclude<AccountChange, 'done'>) =>
	result === 'missing'
		? notFound()
		: apiError(
				409,
				'last-admin',
				'This is the last administrator. Give someone else the Admin role first.',
			);
const unusable = () => apiError(404, 'invitation', 'This invitation link does not work');
const tooMuch = () => forbidden('You can only give roles with permissions that you have yourself');
const invalidAnswer = (handle: string, message: string) =>
	apiError(422, 'invalid', message, { errors: [{ handle, message }] });
