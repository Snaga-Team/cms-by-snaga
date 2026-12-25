import { createContext, Script } from 'node:vm';

/** Compiling cannot be stopped halfway, so a long expression is refused before that. */
export const MAX_PATTERN_LENGTH = 1000;
const ONE_CHECK = 50;
/** For everything checked in a row: a page can have hundreds of fields, and visitors wait. */
const ALL_CHECKS = 250;

const context = createContext(Object.create(null) as { regex?: RegExp; text?: string });
const script = new Script('regex.test(text)');
let spent = 0;

/**
 * Whether the whole text has the form. Undefined when the answer takes too long: an expression such
 * as `(a+)+` would stop the server, because nothing else runs until it is done.
 */
export function matchesPattern(pattern: string, text: string): boolean | undefined {
	if (pattern.length > MAX_PATTERN_LENGTH || spent >= ALL_CHECKS) return undefined;
	// Other requests get their turn by then.
	if (spent === 0) setImmediate(() => (spent = 0));
	const start = performance.now();
	try {
		context.regex = new RegExp(`^(?:${pattern})$`, 'u');
		context.text = text;
		return script.runInContext(context, { timeout: ONE_CHECK }) as boolean;
	} catch (error) {
		if ((error as { code?: unknown }).code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') return undefined;
		throw error;
	} finally {
		spent += performance.now() - start;
	}
}
