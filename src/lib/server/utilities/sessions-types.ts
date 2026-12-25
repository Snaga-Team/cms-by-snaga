export interface OpenSession {
	id: string;
	userId: string;
	userName: string;
	userAgent: string;
	/** When the admin was last used in it. */
	seen: string;
}
