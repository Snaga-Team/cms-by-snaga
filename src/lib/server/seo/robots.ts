/** `robots.txt`: what the CMS writes, what people add, and what comes out of it. */

/** The rules of people come right after those for all robots, so rules without a robot join them. */
export const robotsText = (custom: string | undefined, sitemap: string | undefined): string =>
	[
		'User-agent: *',
		'Disallow: /admin/',
		...(custom ? [custom] : []),
		...(sitemap ? ['', `Sitemap: ${sitemap}`] : []),
		'',
	].join('\n');

interface Line {
	name: string;
	value: string;
}
/** Undefined for a line that says nothing. */
function parseLine(line: string): Line | undefined {
	const text = line.replace(/#.*/, '').trim();
	if (!text) return undefined;
	const at = text.indexOf(':');
	if (at < 0) return { name: '', value: text };
	return { name: text.slice(0, at).trim().toLowerCase(), value: text.slice(at + 1).trim() };
}

const known = ['user-agent', 'allow', 'disallow', 'sitemap', 'crawl-delay', 'clean-param'];
/** The first mistake in the rules of people. */
export function robotsProblem(custom: string): string | undefined {
	for (const [index, text] of custom.split('\n').entries()) {
		const line = parseLine(text);
		if (!line) continue;
		const { name, value } = line;
		const say = (message: string) => `Line ${index + 1}: ${message}`;
		if (!name) return say('write a rule such as “Disallow: /path”');
		if (!known.includes(name)) return say(`robots do not know “${name}”`);
		if (name === 'user-agent' && !value) return say('name a robot, or * for all of them');
		if ((name === 'allow' || name === 'disallow') && value && !/^[/*]/.test(value)) {
			return say('a path starts with /');
		}
		if (name === 'sitemap' && !/^https?:$/.test(URL.parse(value)?.protocol ?? '')) {
			return say('a sitemap needs a full address');
		}
	}
	return undefined;
}

interface Rule {
	allows: boolean;
	path: string;
}
/** By robot. Groups with the same name are one, as robots read them. */
function groupsIn(text: string): Map<string, Rule[]> {
	const groups = new Map<string, Rule[]>();
	let agents: string[] = [];
	let isNaming = false;
	for (const { name, value } of text.split('\n').flatMap((line) => parseLine(line) ?? [])) {
		if (name === 'user-agent') {
			agents = [...(isNaming ? agents : []), value.toLowerCase()];
			if (!groups.has(value.toLowerCase())) groups.set(value.toLowerCase(), []);
			isNaming = true;
		} else if (name === 'allow' || name === 'disallow') {
			isNaming = false;
			// Addresses of the site are encoded. An empty path is no rule.
			const path = value.replace(/[^\x20-\x7e]+/g, encodeURIComponent);
			if (path) for (const one of agents) groups.get(one)!.push({ allows: name === 'allow', path });
		}
	}
	return groups;
}

/** Without a regular expression: many `*` would take it forever. */
function matches(pattern: string, path: string): boolean {
	const isWhole = pattern.endsWith('$');
	const [start, ...rest] = (isWhole ? pattern.slice(0, -1) : pattern).split('*');
	if (!path.startsWith(start!)) return false;
	let at = start!.length;
	const last = rest.pop();
	if (last === undefined) return !isWhole || at === path.length;
	for (const part of rest) {
		const found = path.indexOf(part, at);
		if (found < 0) return false;
		at = found + part.length;
	}
	return isWhole ? path.length - last.length >= at && path.endsWith(last) : path.includes(last, at);
}
/** The longest rule wins, and of two equal ones the one that allows. */
function isBlocked(rules: readonly Rule[], path: string): boolean {
	const [first] = rules
		.filter((rule) => matches(rule.path, path))
		.sort((a, b) => b.path.length - a.path.length || Number(b.allows) - Number(a.allows));
	return first !== undefined && !first.allows;
}

const nameOf = (agent: string) => (agent === '*' ? 'all robots' : `“${agent}”`);
/** What people should know before they save. `addresses` are pages that search engines may show. */
export function robotsConflicts(text: string, addresses: readonly string[]): string[] {
	return [...groupsIn(text)].flatMap(([agent, rules]) => {
		const blocked = addresses.filter((address) => isBlocked(rules, address));
		const twice = rules.find(
			({ allows, path }) => allows && rules.some((one) => !one.allows && one.path === path),
		);
		return [
			...(twice ? [`${twice.path} is both allowed and disallowed for ${nameOf(agent)}`] : []),
			...(blocked.length === 0
				? []
				: blocked.length === addresses.length
					? [`The whole site is closed to ${nameOf(agent)}`]
					: [
							`${blocked.length} of ${addresses.length} indexed pages ${blocked.length === 1 ? 'is' : 'are'} closed to ${nameOf(agent)}`,
						]),
		];
	});
}
