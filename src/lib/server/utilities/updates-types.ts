export interface UpdateView {
	/** `unreleased`: a copy from development, or nothing is released yet. */
	state: 'unreleased' | 'known' | 'unknown';
	latest?: string;
	isNewer: boolean;
	/** For the terminal of a developer. The CMS installs nothing itself. */
	command?: string;
	/** The page on GitHub that tells what is new. */
	release?: string;
	/** When GitHub last answered. */
	checked?: string;
	/** GitHub did not answer the last time, so there can be a newer version than `latest`. */
	isOld: boolean;
}
