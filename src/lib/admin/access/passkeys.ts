import {
	browserSupportsWebAuthn,
	startAuthentication,
	startRegistration,
	WebAuthnAbortService,
	type AuthenticationResponseJSON,
	type PublicKeyCredentialCreationOptionsJSON,
	type PublicKeyCredentialRequestOptionsJSON,
	type RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { api } from '../api.ts';

/** False in an old browser, and on an address without HTTPS. */
export const supportsPasskeys = browserSupportsWebAuthn;
export const cancelPasskey = () => WebAuthnAbortService.cancelCeremony();

type KeyAnswer<T> = { ok: true; answer: T } | { ok: false; message: string };

async function ask<T>(ceremony: () => Promise<T>): Promise<KeyAnswer<T>> {
	try {
		return { ok: true, answer: await ceremony() };
	} catch (error) {
		// The browser does not tell whether the person refused or the time ran out.
		const name = error instanceof Error ? error.name : '';
		const message =
			name === 'InvalidStateError'
				? 'This device already has a passkey for your account.'
				: name === 'SecurityError'
					? 'Passkeys do not work on this address.'
					: 'The passkey was not used. Try again.';
		return { ok: false, message };
	}
}

export const createPasskey = (optionsJSON: PublicKeyCredentialCreationOptionsJSON) =>
	ask<RegistrationResponseJSON>(() => startRegistration({ optionsJSON }));

/** Asks the device to prove who the person is. The server checks the answer. */
export async function usePasskey(): Promise<KeyAnswer<AuthenticationResponseJSON>> {
	const options = await api('GET', 'auth/passkey/generate-authenticate-options');
	if (!options.ok) return { ok: false, message: options.message };
	return ask(() => startAuthentication({ optionsJSON: options.data }));
}
