const browsers = [
	['Edge', /Edg(?:e|A|iOS)?\//],
	['Opera', /OPR\//],
	['Samsung Internet', /SamsungBrowser\//],
	['Firefox', /Firefox\/|FxiOS\//],
	['Chrome', /Chrome\/|Chromium\/|CriOS\//],
	['Safari', /Safari\//],
] as const;
const systems = [
	['iPhone', /iPhone/],
	['iPad', /iPad/],
	['Android', /Android/],
	['Windows', /Windows/],
	['ChromeOS', /CrOS/],
	['macOS', /Mac OS X|Macintosh/],
	['Linux', /Linux|X11/],
] as const;

/** `Chrome on Linux`. The order matters: most browsers also name the ones they are like. */
export function deviceName(userAgent: string): string {
	const nameIn = (list: readonly (readonly [string, RegExp])[]) =>
		list.find(([, pattern]) => pattern.test(userAgent))?.[0];
	const [browser, system] = [nameIn(browsers), nameIn(systems)];
	if (browser && system) return `${browser} on ${system}`;
	return browser ?? system ?? 'Unknown device';
}
