import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { ADMIN } from './access.ts';
import type { Account, AccountChange } from './access-types.ts';
import type { Invitation } from './invitations.ts';
import type { NewPasskey } from './sign-in-methods.ts';
import { SSO_PROVIDER } from './sso.ts';
import type { Stores } from '../stores.ts';
import { transactionOn } from '../storage/transaction.ts';

export const MIN_PASSWORD_LENGTH = 12;

export const accountSchema = z.strictObject({
	name: z.string().trim().min(1, 'Name is required').max(100, 'Name is too long'),
	email: z
		.string()
		.trim()
		.toLowerCase()
		.pipe(z.email({ error: 'Enter an email address' })),
	password: z
		.string()
		.min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`)
		.max(128, 'Use at most 128 characters'),
});

export const setupSchema = accountSchema.extend({
	code: z.string('Enter the setup code').trim().min(1, 'Enter the setup code'),
});

export type Accounts = ReturnType<typeof createAccounts>;

/** Users, their passwords and roles. The tables of Better Auth have to exist already. */
export function createAccounts(
	database: DatabaseSync,
	{ invitations, groups, signInMethods }: Stores,
	hashPassword: (password: string) => Promise<string>,
	sendReset?: (email: string, token: string) => void,
) {
	const transaction = transactionOn(database);
	const loggedIn = database.prepare('UPDATE user SET lastLogin = ? WHERE id = ?');
	const anyUser = database.prepare('SELECT 1 FROM user LIMIT 1');
	const userRoles = database.prepare('SELECT role FROM snaga_user_role WHERE userId = ?');
	const columns = 'id, name, email, lastLogin, disabled';
	const allUsers = database.prepare(`SELECT ${columns} FROM user ORDER BY name, email`);
	const userById = database.prepare(`SELECT ${columns} FROM user WHERE id = ?`);
	const otherAdmin = database.prepare(`
		SELECT 1 FROM snaga_user_role JOIN user ON user.id = userId
		WHERE role = '${ADMIN}' AND user.id <> ? AND disabled IS NOT 1 LIMIT 1
	`);
	const openSessions = database.prepare(
		'SELECT count(*) AS count FROM session WHERE userId = ? AND expiresAt > ?',
	);
	const endSessions = database.prepare('DELETE FROM session WHERE userId = ?');
	const userByEmail = database.prepare('SELECT 1 FROM user WHERE email = ?');
	const linked = database.prepare(
		`SELECT 1 FROM account WHERE providerId = '${SSO_PROVIDER}' AND accountId = ?`,
	);
	/** The values that are an id: resets, sign-ins that wait for a code and trusted devices. */
	const endResets = database.prepare('DELETE FROM verification WHERE value = ?');
	const lastReset = new Map<string, number>();

	/** Not more than one email a minute, whoever asks. A closed account gets none. */
	function requestReset(id: string, token: string): void {
		const found = account(id);
		if (!found || found.disabled || Date.now() - (lastReset.get(id) ?? 0) < 60_000) return;
		lastReset.set(id, Date.now());
		sendReset?.(found.email, token);
	}
	const needsSetup = () => anyUser.get() === undefined;
	const hasUser = (email: string) => userByEmail.get(email) !== undefined;
	const rolesOf = (id: string) => userRoles.all(id).map(({ role }) => String(role));

	const toAccount = (row: Record<string, unknown>): Account => ({
		id: String(row.id),
		name: String(row.name),
		email: String(row.email),
		roles: rolesOf(String(row.id)),
		disabled: row.disabled === 1,
		lastLogin: row.lastLogin ? String(row.lastLogin) : undefined,
	});
	const users = () => allUsers.all().map(toAccount);
	function account(id: string): Account | undefined {
		const row = userById.get(id);
		return row && toAccount(row);
	}
	const isLastAdmin = ({ id, roles, disabled }: Account) =>
		roles.includes(ADMIN) && !disabled && otherAdmin.get(id) === undefined;

	/** Nothing runs between the check and the change, so two requests cannot remove both admins. */
	function changeAccount(
		id: string,
		removesAdmin: boolean,
		change: (found: Account) => void,
	): AccountChange {
		return transaction(() => {
			const found = account(id);
			if (!found) return 'missing';
			if (removesAdmin && isLastAdmin(found)) return 'last-admin';
			change(found);
			return 'done';
		});
	}

	function giveRole(id: string, role: string): void {
		database.prepare('DELETE FROM snaga_user_role WHERE userId = ?').run(id);
		database.prepare('INSERT INTO snaga_user_role (userId, role) VALUES (?, ?)').run(id, role);
	}

	function addPassword(userId: string, hash: string): void {
		const now = new Date().toISOString();
		database
			.prepare(
				`INSERT INTO account (id, accountId, providerId, userId, password, createdAt, updatedAt)
				VALUES (?, ?, 'credential', ?, ?, ?, ?)`,
			)
			.run(randomUUID(), userId, userId, hash, now, now);
	}

	function addUser(
		user: { name: string; email: string; role: string } & (
			{ hash: string } | { passkey: NewPasskey } | { sso: true }
		),
	): string {
		const id = randomUUID();
		const now = new Date().toISOString();
		database
			.prepare(
				'INSERT INTO user (id, name, email, emailVerified, createdAt, updatedAt) VALUES (?, ?, ?, 0, ?, ?)',
			)
			.run(id, user.name, user.email, now, now);
		if ('hash' in user) addPassword(id, user.hash);
		else if ('passkey' in user) signInMethods.addPasskey(id, user.passkey);
		giveRole(id, user.role);
		return id;
	}

	function isLinked(accountId: string): boolean {
		return linked.get(accountId) !== undefined;
	}

	/** Makes the account. False when the invitation was used or revoked in the meantime. */
	function accept(
		find: () => Invitation | undefined,
		person: { name: string } & ({ hash: string } | { passkey: NewPasskey } | { sso: true }),
	): boolean {
		return transaction(() => {
			const invitation = find();
			if (!invitation || hasUser(invitation.email)) return false;
			const { id, email, role } = invitation;
			groups.moveTo(addUser({ ...person, email, role }), id);
			invitations.remove(id);
			return true;
		});
	}

	return {
		/** Returns false when somebody already has an account. */
		async createFirstAdmin({ name, email, password }: z.infer<typeof accountSchema>) {
			if (!needsSetup()) return false;
			const hash = await hashPassword(password);
			// Nothing runs between the check and the inserts: the transaction is synchronous.
			return transaction(() => {
				if (!needsSetup()) return false;
				addUser({ name, email, hash, role: ADMIN });
				return true;
			});
		},

		/** For an account that has only passkeys. False when it has a password. */
		async setFirstPassword(userId: string, password: string): Promise<boolean> {
			const hash = await hashPassword(password);
			if (signInMethods.of(userId).password) return false;
			addPassword(userId, hash);
			return true;
		},

		users,
		account,
		hasUser,
		needsSetup,
		isLinked,
		accept,
		requestReset,
		recordLogin: (id: string) => void loggedIn.run(new Date().toISOString(), id),
		endResets: (id: string) => void endResets.run(id),
		rolesOf,

		openSessions: (id: string) => Number(openSessions.get(id, new Date().toISOString())!.count),
		endSessions: (id: string) => void endSessions.run(id),

		/** The new role replaces all roles the person has. */
		updateAccount: (id: string, { name, role }: { name?: string; role?: string }) =>
			changeAccount(id, role !== undefined && role !== ADMIN, () => {
				if (name !== undefined) {
					database
						.prepare('UPDATE user SET name = ?, updatedAt = ? WHERE id = ?')
						.run(name, new Date().toISOString(), id);
				}
				if (role !== undefined) giveRole(id, role);
			}),

		setDisabled: (id: string, disabled: boolean) =>
			changeAccount(id, disabled, () => {
				database.prepare('UPDATE user SET disabled = ? WHERE id = ?').run(disabled ? 1 : 0, id);
				endSessions.run(id);
			}),

		/** Only a disabled account. The password, the sessions and the roles go with it. */
		deleteAccount: (id: string) =>
			database.prepare('DELETE FROM user WHERE id = ? AND disabled = 1').run(id).changes > 0,

		/** Everyone who has the role, and everyone who gets it after accepting an invitation. */
		assignedTo: (role: string) => [
			...users()
				.filter(({ roles }) => roles.includes(role))
				.map(({ id, name, email }) => ({ id, name, email, invited: false })),
			...invitations
				.list()
				.filter((invitation) => invitation.role === role)
				.map(({ id, email }) => ({ id, name: '', email, invited: true })),
		],

		/**
		 * Makes the account. `guard` runs last checks and then calls `assign`. False when the link was
		 * used or revoked in the meantime.
		 */
		async acceptInvitation(
			{
				token,
				name,
				...method
			}: { token: string; name: string } & ({ password: string } | { passkey: NewPasskey }),
			guard: (assign: () => boolean) => Promise<boolean>,
		): Promise<boolean> {
			const credential =
				'passkey' in method
					? { passkey: method.passkey }
					: { hash: await hashPassword(method.password) };
			return guard(() => accept(() => invitations.find(token), { name, ...credential }));
		},
	};
}
