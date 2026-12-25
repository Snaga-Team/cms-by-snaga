import type { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { APIError, createAuthEndpoint } from 'better-auth/api';
import { setSessionCookie } from 'better-auth/cookies';
import { genericOAuth } from 'better-auth/plugins/generic-oauth';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { z } from 'zod';
import { MIN_PASSWORD_LENGTH } from './accounts.ts';
import { passkeyRules } from './sign-in-methods.ts';
import { SSO_PAGE, ssoProvider, type SsoSettings } from './sso.ts';

export const AUTH_PATH = '/admin/api/auth';
const CLIENT_IP_HEADER = 'x-snaga-client-ip';
export const APP_NAME = 'Snaga CMS';

/** Without letters and digits that look alike. */
const CODE_LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789';
const recoveryCode = () =>
	Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)])
		.join('')
		.replace(/^.{4}/, '$&-');

/** Better Auth counts attempts by the address, and trusts only this header for it. */
export function withAddress(source: Headers, clientAddress: string | undefined): Headers {
	const headers = new Headers(source);
	headers.delete(CLIENT_IP_HEADER);
	if (clientAddress) headers.set(CLIENT_IP_HEADER, clientAddress);
	return headers;
}

/** What Better Auth tells the accounts and asks them. Called only after the database is ready. */
interface AccountEvents {
	isDisabled: (userId: string) => boolean;
	recordLogin: (userId: string) => void;
	/** Drops what still waits for this person: resets, sign-ins and trusted devices. */
	endResets: (userId: string) => void;
	/** Without it a forgotten password cannot be reset. */
	requestReset: ((userId: string, token: string) => void) | undefined;
	/** For the provider of SSO, see `ssoProvider`. */
	isLinked: (accountId: string) => boolean;
	welcome: (email: string, name: string) => Promise<void>;
}

export function createBetterAuth({
	database,
	secret,
	origin,
	sso,
	events,
}: {
	database: DatabaseSync;
	secret: string;
	origin: string | undefined;
	sso: SsoSettings | undefined;
	events: AccountEvents;
}) {
	const { requestReset } = events;
	return betterAuth({
		appName: APP_NAME,
		database,
		secret,
		// Decides whether cookies are `Secure`.
		baseURL: origin,
		basePath: AUTH_PATH,
		// The caller has already compared `Origin` with the address of the site.
		trustedOrigins: (request) => (request ? [new URL(request.url).origin] : []),
		emailAndPassword: {
			enabled: true,
			disableSignUp: true,
			minPasswordLength: MIN_PASSWORD_LENGTH,
			resetPasswordTokenExpiresIn: 60 * 60,
			revokeSessionsOnPasswordReset: true,
			// Not awaited: a slow answer would tell that the address has an account.
			sendResetPassword: requestReset && (async ({ user, token }) => requestReset(user.id, token)),
			onPasswordReset: async ({ user }) => events.endResets(user.id),
		},
		// The database keeps only a hash: a stolen copy of it resets no password.
		verification: { storeIdentifier: 'hashed' },
		// A new passkey asks for a confirmation of its own, see `respond`.
		session: { freshAge: 0 },
		onAPIError: { errorURL: SSO_PAGE },
		account: {
			updateAccountOnSignIn: false,
			// People get in by invitation only, so an address in the database is one an administrator
			// chose. The provider still has to confirm that it belongs to the person.
			accountLinking: { requireLocalEmailVerified: false },
		},
		user: {
			// Before a provider is linked. `session` below covers every other way in.
			validateUserInfo: ({ user }) =>
				user.id && events.isDisabled(user.id) ? { error: 'ACCOUNT_DISABLED' } : undefined,
			// Sessions are deleted when they end, so they cannot tell this.
			additionalFields: {
				lastLogin: { type: 'date', required: false, input: false, returned: false },
				disabled: { type: 'boolean', required: false, input: false, returned: false },
			},
		},
		databaseHooks: {
			account: {
				create: {
					// Only the id at the provider is of use. The tokens would open the person's data there.
					before: async (data) => ({
						data: { ...data, accessToken: null, refreshToken: null, idToken: null },
					}),
				},
			},
			session: {
				create: {
					// The password is already checked here, so a stranger learns nothing from this.
					before: async ({ userId }) => {
						if (events.isDisabled(userId)) {
							throw new APIError('FORBIDDEN', {
								code: 'ACCOUNT_DISABLED',
								message: 'This account is disabled. Ask an administrator for access.',
							});
						}
					},
					after: async ({ userId }, ctx) => {
						if (ctx?.path === '/callback/:id') events.recordLogin(userId);
					},
				},
			},
		},
		rateLimit: {
			enabled: true,
			customRules: {
				'/sign-in/email': { window: 60, max: 5 },
				'/change-password': { window: 60, max: 5 },
				'/request-password-reset': { window: 60, max: 5 },
				'/reset-password': { window: 60, max: 10 },
				'/verify-password': { window: 60, max: 5 },
			},
		},
		advanced: {
			cookiePrefix: 'snaga',
			// `X-Forwarded-For` can be forged. `handle` passes the address SvelteKit resolved.
			ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
		},
		telemetry: { enabled: false },
		plugins: [
			// Five wrong codes end a sign-in, ten in a row lock the second step for 15 minutes.
			twoFactor({
				backupCodeOptions: {
					customBackupCodesGenerate: () => Array.from({ length: 10 }, recoveryCode),
				},
			}),
			passkey({
				rpName: APP_NAME,
				rpID: origin && new URL(origin).hostname,
				authenticatorSelection: passkeyRules,
			}),
			...(sso
				? [genericOAuth({ config: [ssoProvider(sso, events.isLinked, events.welcome)] })]
				: []),
			{
				id: 'snaga',
				endpoints: {
					/** Without a path, so only this file can call it. */
					startSession: createAuthEndpoint.serverOnly(
						{ method: 'POST', body: z.object({ email: z.string() }) },
						async (ctx) => {
							const found = await ctx.context.internalAdapter.findUserByEmail(ctx.body.email);
							if (!found) throw new APIError('NOT_FOUND');
							const session = await ctx.context.internalAdapter.createSession(found.user.id);
							await setSessionCookie(ctx, { session, user: found.user });
							events.recordLogin(found.user.id);
							return ctx.json({ started: true });
						},
					),
				},
			},
		],
	});
}
