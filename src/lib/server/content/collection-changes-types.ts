/** A live entry that gets another address, or its first one, or loses it. */
export interface MovedAddress {
	key: string;
	locale: string;
	title: string;
	from: string | undefined;
	to: string | undefined;
}
