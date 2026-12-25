import type { GenericOAuthConfig } from 'better-auth/plugins/generic-oauth';

/** The last part of the address that the provider sends people back to. */
export const SSO_PROVIDER = 'sso';
export const SSO_PAGE = '/admin/sso';

export interface SsoSettings {
	/** What people call the provider: "Continue with Okta". */
	name: string;
	issuer: string;
	clientId: string;
	clientSecret: string;
}

/** What the screens may know. */
export interface SsoView {
	name: string;
	host: string;
}

/** Undefined: no single sign-on. A half-made configuration stops the server. */
export function readSso(
	{ SSO_ISSUER, SSO_CLIENT_ID, SSO_CLIENT_SECRET, SSO_NAME }: Record<string, string | undefined>,
	origin: string | undefined,
): SsoSettings | undefined {
	if (!SSO_ISSUER) return undefined;
	const url = URL.parse(SSO_ISSUER);
	const local = url?.hostname === 'localhost' || url?.hostname === '127.0.0.1';
	if (!url || !(url.protocol === 'https:' || (url.protocol === 'http:' && local))) {
		throw new Error('SSO_ISSUER must look like https://login.example.com');
	}
	if (!SSO_CLIENT_ID || !SSO_CLIENT_SECRET) {
		throw new Error('SSO_CLIENT_ID and SSO_CLIENT_SECRET must be set together with SSO_ISSUER');
	}
	// Otherwise the address people return to would come from the request.
	if (!origin) throw new Error('ORIGIN must be set to sign in through SSO_ISSUER');
	return {
		name: SSO_NAME || url.hostname,
		issuer: SSO_ISSUER.replace(/\/$/, ''),
		clientId: SSO_CLIENT_ID,
		clientSecret: SSO_CLIENT_SECRET,
	};
}

export const ssoView = ({ name, issuer }: SsoSettings): SsoView => ({
	name,
	host: new URL(issuer).host,
});

/** `welcome` runs for everyone the provider vouches for, before their account is looked up. */
export const ssoProvider = (
	{ issuer, clientId, clientSecret }: SsoSettings,
	isLinked: (accountId: string) => boolean,
	welcome: (email: string, name: string) => Promise<void>,
): GenericOAuthConfig => {
	/** Another provider may use the same numbers for other people. */
	const accountOf = (sub: unknown) => `${issuer}|${String(sub)}`;
	return {
		providerId: SSO_PROVIDER,
		discoveryUrl: `${issuer}/.well-known/openid-configuration`,
		requireIdTokenVerification: true,
		clientId,
		clientSecret,
		scopes: ['openid', 'email', 'profile'],
		disableSignUp: true,
		accountSubject: ({ profile }) => accountOf(profile.sub),
		async mapProfileToUser({ sub, email, emailVerified, name }) {
			if (isLinked(accountOf(sub))) return {};
			// The same answer whether the address has an account or not: anyone could claim it.
			if (!email || !emailVerified) return { email: undefined };
			await welcome(email.trim().toLowerCase(), typeof name === 'string' ? name.trim() : '');
			return {};
		},
	};
};
