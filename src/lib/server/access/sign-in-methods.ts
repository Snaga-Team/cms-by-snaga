import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { getAuthenticatorName } from '@better-auth/passkey';
import {
	generateRegistrationOptions,
	verifyRegistrationResponse,
	type RegistrationResponseJSON,
	type VerifiedRegistrationResponse,
} from '@simplewebauthn/server';
import { SSO_PROVIDER } from './sso.ts';
import type { SignInMethods } from './sign-in-methods-types.ts';

const CHALLENGE_LIFETIME = 5 * 60 * 1000;

/** The device has to check the person too, so a passkey alone is as good as a password and a code. */
export const passkeyRules = { residentKey: 'required', userVerification: 'required' } as const;

export type NewPasskey = NonNullable<VerifiedRegistrationResponse['registrationInfo']> & {
	transports: string[];
};

/** How a person proves who they are. The tables belong to Better Auth. */
export function createSignInMethods(database: DatabaseSync, appName: string, origin?: string) {
	const rpID = origin ? new URL(origin).hostname : 'localhost';
	const password = database.prepare(
		`SELECT 1 FROM account WHERE userId = ? AND providerId = 'credential' AND password IS NOT NULL`,
	);
	const sso = database.prepare(
		`SELECT 1 FROM account WHERE userId = ? AND providerId = '${SSO_PROVIDER}'`,
	);
	const twoFactor = database.prepare('SELECT 1 FROM user WHERE id = ? AND twoFactorEnabled = 1');
	const passkeys = database.prepare(
		'SELECT id, name, aaguid, createdAt FROM passkey WHERE userId = ? ORDER BY createdAt, id',
	);
	const remove = database.prepare('DELETE FROM passkey WHERE id = ? AND userId = ?');
	const insert = database.prepare(`
		INSERT INTO passkey
			(id, userId, credentialID, publicKey, counter, deviceType, backedUp, transports, aaguid, createdAt)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`);
	/** By invitation. After a restart the person asks for a new challenge. */
	const challenges = new Map<string, { challenge: string; expires: number }>();

	const of = (userId: string): SignInMethods => ({
		password: password.get(userId) !== undefined,
		sso: sso.get(userId) !== undefined,
		twoFactor: twoFactor.get(userId) !== undefined,
		passkeys: passkeys.all(userId).map(({ id, name, aaguid, createdAt }) => ({
			id: String(id),
			name: String(name || getAuthenticatorName(aaguid ? String(aaguid) : null) || 'Passkey'),
			created: createdAt ? String(createdAt) : undefined,
		})),
	});

	return {
		of,

		/** `last`: refused, because the person could not sign in afterwards. */
		removePasskey(userId: string, id: string): 'done' | 'missing' | 'last' {
			const methods = of(userId);
			if (!methods.passkeys.some((passkey) => passkey.id === id)) return 'missing';
			if (!methods.password && methods.passkeys.length === 1) return 'last';
			remove.run(id, userId);
			return 'done';
		},

		addPasskey(userId: string, { credential, transports, ...info }: NewPasskey): void {
			insert.run(
				randomUUID(),
				userId,
				credential.id,
				Buffer.from(credential.publicKey).toString('base64'),
				credential.counter,
				info.credentialDeviceType,
				info.credentialBackedUp ? 1 : 0,
				transports.join(','),
				info.aaguid,
				new Date().toISOString(),
			);
		},

		/** Better Auth can only add a passkey to an account, and an invited person has none yet. */
		async invite({ id, email }: { id: string; email: string }) {
			const options = await generateRegistrationOptions({
				rpName: appName,
				rpID,
				userName: email,
				attestationType: 'none',
				authenticatorSelection: passkeyRules,
			});
			const expires = Date.now() + CHALLENGE_LIFETIME;
			challenges.set(id, { challenge: options.challenge, expires });
			return options;
		},

		/** Undefined when the answer of the device is wrong or late. A challenge works once. */
		async verifyInvited(
			invitationId: string,
			response: RegistrationResponseJSON,
			requestOrigin: string,
		): Promise<NewPasskey | undefined> {
			const expected = challenges.get(invitationId);
			challenges.delete(invitationId);
			if (!expected || expected.expires < Date.now()) return undefined;
			const result = await verifyRegistrationResponse({
				response,
				expectedChallenge: expected.challenge,
				expectedOrigin: origin ? new URL(origin).origin : requestOrigin,
				expectedRPID: rpID,
				requireUserVerification: true,
			}).catch(() => undefined);
			if (!result?.verified) return undefined;
			const transports = (response.response.transports ?? []).map(String);
			return { ...result.registrationInfo, transports };
		},
	};
}
