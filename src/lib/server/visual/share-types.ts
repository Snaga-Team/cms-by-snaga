export interface ShareView {
	id: string;
	created: string;
	expires: string;
	hasPassword: boolean;
	creator: string;
}

export interface CreatedShare {
	/** Shown once: the token is not kept. */
	url: string;
	links: ShareView[];
}
