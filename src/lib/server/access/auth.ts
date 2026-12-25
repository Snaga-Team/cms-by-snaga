import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { chmod, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getMigrations } from 'better-auth/db/migration';
import { createAccounts, type Accounts } from './accounts.ts';
import { AUTH_PATH, createBetterAuth, withAddress } from './auth-settings.ts';
import { unconfirmed } from '../responses.ts';
import { SSO_PROVIDER } from './sso.ts';
import { createSsoSignIn, type SsoSignInSettings } from './sso-sign-in.ts';
import { createStores } from '../stores.ts';

const CONFIRMATION_LIFETIME = 5 * 60 * 1000;

/** Everything else Better Auth offers, sign-up included, is closed until a screen needs it. */
const OPEN_PATHS = new Set(
	[
		'sign-in/email',
		'sign-out',
		'change-password',
		'request-password-reset',
		'reset-password',
		// All three ask for the password.
		'two-factor/enable',
		'two-factor/disable',
		'two-factor/generate-backup-codes',
		'two-factor/verify-totp',
		'two-factor/verify-backup-code',
		'passkey/generate-authenticate-options',
		'passkey/verify-authentication',
		'passkey/generate-register-options',
		'passkey/verify-registration',
	].map((path) => `${AUTH_PATH}/${path}`),
);

const SSO_CALLBACK = `${AUTH_PATH}/callback/${SSO_PROVIDER}`;

const LOGIN_PATHS = new Set([
	'/sign-in/email',
	'/two-factor/verify-totp',
	'/two-factor/verify-backup-code',
	'/passkey/verify-authentication',
]);
/** `respond` has rules of its own for these. */
const SESSION_PATHS = new Set(['/two-factor/disable', '/passkey/generate-register-options']);

const digest = (text: string) => createHash('sha256').update(text).digest();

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

export type Auth = Awaited<ReturnType<typeof createAuth>>;

/**
 * Opens `data/snaga.db`, creating it on the first start. Without `sendReset` a forgotten password
 * cannot be reset. It gets a token that works once within an hour. `sso.withRole` calls `assign`
 * only while the role exists.
 */
export async function createAuth(
	file: string,
	secret: string,
	origin?: string,
	sendReset?: (email: string, token: string) => void,
	sso?: SsoSignInSettings,
) {
	await mkdir(dirname(file), { recursive: true, mode: 0o700 });
	const database = new DatabaseSync(file);
	await chmod(file, 0o600);

	const auth = createBetterAuth({
		database,
		secret,
		origin,
		sso,
		// The accounts and SSO are made below: they need the tables that the migrations create.
		events: {
			isDisabled: (id) => Boolean(accounts.account(id)?.disabled),
			recordLogin: (id) => accounts.recordLogin(id),
			endResets: (id) => accounts.endResets(id),
			requestReset: sendReset && ((id, token) => accounts.requestReset(id, token)),
			isLinked: (accountId) => accounts.isLinked(accountId),
			welcome: (email, name) => ssoSignIn.welcome(email, name),
		},
	});
	await (await getMigrations(auth.options)).runMigrations();
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_user_role (
			userId TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
			role TEXT NOT NULL,
			PRIMARY KEY (userId, role)
		) STRICT
	`);

	const stores = createStores(database, origin);
	const hashPassword = async (password: string) => (await auth.$context).password.hash(password);
	const accounts: Accounts = createAccounts(database, stores, hashPassword, sendReset);
	const ssoSignIn = createSsoSignIn(auth, accounts, stores.invitations, sso, origin);

	const endSession = database.prepare('DELETE FROM session WHERE id = ?');
	/** Sessions whose person has just proved who they are, and until when that counts. */
	const confirmed = new Map<string, number>();
	const isConfirmed = (sessionId: string) => (confirmed.get(sessionId) ?? 0) > Date.now();
	/** Proves that the first administrator can read the output of the server. */
	const setupCode = randomBytes(10).toString('hex');

	/** `extend: false` for a check that no person has made: it does not make the session longer. */
	async function getSession(
		requestHeaders: Headers,
		{ extend = true } = {},
	): Promise<Session | undefined> {
		const { headers, response } = await auth.api.getSession({
			headers: requestHeaders,
			query: { disableRefresh: !extend },
			returnHeaders: true,
		});
		if (!response) return undefined;
		const { id, name, email } = response.user;
		// Disabling deletes the sessions, but a sign-in could be under way at that moment.
		if (accounts.account(id)?.disabled) return undefined;
		if (extend) stores.sessions.touch(response.session.id);
		return {
			id: response.session.id,
			user: { id, name, email, roles: accounts.rolesOf(id) },
			setCookie: headers.getSetCookie(),
		};
	}

	return {
		needsSetup: accounts.needsSetup,
		setupCode,
		isSetupCode: (code: string) => timingSafeEqual(digest(code), digest(setupCode)),
		createFirstAdmin: accounts.createFirstAdmin,

		/** Answers sign-in, sign-out and changes of a password, a passkey or the second step. */
		async respond(request: Request, pathname: string, clientAddress: string | undefined) {
			if (!OPEN_PATHS.has(pathname) && !(sso && pathname === SSO_CALLBACK)) return undefined;
			const path = pathname.slice(AUTH_PATH.length);
			const session = SESSION_PATHS.has(path) ? await getSession(request.headers) : undefined;
			// Whoever finds an open browser must not leave a key of their own in the account.
			if (path === '/passkey/generate-register-options' && !(session && isConfirmed(session.id))) {
				return unconfirmed();
			}
			const response = await auth.handler(
				new Request(request, { headers: withAddress(request.headers, clientAddress) }),
			);
			if (response.ok && path === '/two-factor/disable' && session) {
				accounts.endResets(session.user.id);
			}
			// A password that still waits for its code is not a login yet: the answer has no user.
			if (response.ok && LOGIN_PATHS.has(path)) {
				const { user } = (await response.clone().json()) as { user?: { id: string } };
				if (user) accounts.recordLogin(user.id);
			}
			return response;
		},

		startSso: ssoSignIn.startSso,
		getSession,
		isConfirmed,

		/** The person proves again who they are. It counts for this session and a few minutes. */
		async confirm(
			request: Request,
			sessionId: string,
			userId: string,
			proof: { password: string } | { passkey: object },
			clientAddress: string | undefined,
		): Promise<'confirmed' | 'wrong' | 'busy'> {
			const [path, body] =
				'password' in proof
					? ['verify-password', proof]
					: ['passkey/verify-authentication', { response: proof.passkey }];
			const headers = withAddress(request.headers, clientAddress);
			headers.delete('content-length');
			const response = await auth.handler(
				new Request(new URL(`${AUTH_PATH}/${path}`, request.url), {
					method: 'POST',
					headers,
					body: JSON.stringify(body),
				}),
			);
			if (response.status === 429) return 'busy';
			if (!response.ok) return 'wrong';
			if ('passkey' in proof) {
				// Better Auth takes this for a new sign-in. Its cookie is dropped here with the answer.
				const { session } = (await response.json()) as { session: { id: string; userId: string } };
				endSession.run(session.id);
				if (session.userId !== userId) return 'wrong';
			}
			const now = Date.now();
			for (const [id, until] of confirmed) if (until <= now) confirmed.delete(id);
			confirmed.set(sessionId, now + CONFIRMATION_LIFETIME);
			return 'confirmed';
		},

		setFirstPassword: accounts.setFirstPassword,

		/** Signs in the person who has just accepted an invitation. Returns the cookies. */
		async startSession(email: string, headers: Headers): Promise<string[]> {
			const started = await auth.api.startSession({
				body: { email },
				headers,
				returnHeaders: true,
			});
			return started.headers.getSetCookie();
		},

		users: accounts.users,
		account: accounts.account,
		openSessions: accounts.openSessions,
		endSessions: accounts.endSessions,
		updateAccount: accounts.updateAccount,
		setDisabled: accounts.setDisabled,
		deleteAccount: accounts.deleteAccount,
		hasUser: accounts.hasUser,
		assignedTo: accounts.assignedTo,
		acceptInvitation: accounts.acceptInvitation,

		...stores,

		close: () => database.close(),
	};
}
