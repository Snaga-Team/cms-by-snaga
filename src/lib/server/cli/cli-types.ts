export interface Problem {
	/** An error stops a publication, a build or a page. A warning is worth a look. */
	severity: 'error' | 'warning';
	/** From the folder of the site. */
	file: string;
	/** The field, or the element of a page: `editor.k3x9.heading`. */
	path?: string;
	message: string;
}

/** `data` is for `--json`, `text` for people. A failed command makes the process end with 1. */
export interface Answer {
	data: unknown;
	text: string;
	failed?: boolean;
}

/** A question that has no answer, such as a component that is not there. */
export class CliError extends Error {
	override name = 'CliError';
}
