export interface Passkey {
	id: string;
	name: string;
	/** ISO date. */
	created: string | undefined;
}

export interface SignInMethods {
	password: boolean;
	/** Has signed in through the provider of the site. */
	sso: boolean;
	twoFactor: boolean;
	passkeys: Passkey[];
}
