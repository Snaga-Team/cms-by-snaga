export interface Shortcode {
	name: string;
	attrs: Record<string, string>;
	/** Undefined for one without an end. */
	inside: string | undefined;
	source: string;
}

/**
 * Tags and code are passed over: a bracket in them is not a shortcode. The rest is
 * `[name attributes]`, also in the double brackets that WordPress shows as they are.
 */
const token =
	/<(pre|code|script|style)\b[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->|<[^<>]*>|(\[?)\[(\/?)([a-z][\w-]*)((?:[\s/](?:"[^"]*"|'[^']*'|[^\]"'])*)?)\](\]?)/gi;
const attribute = /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/g;

/** Page builders keep the layout in them, and the text is between. */
const builder = /^(?:vc|et_pb|fusion|av|cs|tatsu|mk)_/;
export const isBuilder = (name: string) => builder.test(name);

const attributesOf = (text: string): Record<string, string> =>
	Object.fromEntries(
		[...text.matchAll(attribute)].map(([, name, a, b, c]) => [
			name!.toLowerCase(),
			a ?? b ?? c ?? '',
		]),
	);

const startsLine = /(?:^|\n|<(?:p|div|li|br|td)\b[^<>]*>|<\/(?:p|div|h[1-6]|ul|ol)>)\s*$/i;
const endsLine = /^\s*(?:$|\n|<\/?(?:p|div|li|br|td|h[1-6]|ul|ol)\b)/i;

/**
 * Takes the shortcodes out of a text. The export does not say which names are shortcodes, so words
 * in brackets, such as `[sic]`, stay text: a shortcode has attributes, an end, or a line for itself.
 */
export function splitShortcodes(
	html: string,
	onBuilder: (name: string) => void,
): (string | Shortcode)[] {
	const parts: (string | Shortcode)[] = [];
	let text = '';
	let done = 0;
	const matcher = new RegExp(token);
	for (let match = matcher.exec(html); match; match = matcher.exec(html)) {
		const [whole, , before, isEnd, name, attributes = '', after] = match;
		if (name === undefined) continue;
		const start = match.index;
		if (before && after) {
			text += html.slice(done, start) + whole.slice(1, -1);
			done = start + whole.length;
			continue;
		}
		const from = start + before!.length;
		let end = start + whole.length - after!.length;
		const isLayout = isBuilder(name);
		let inside: string | undefined;
		if (!isLayout) {
			if (isEnd) continue;
			const closing = `[/${name}]`;
			const at = attributes.trimEnd().endsWith('/') ? -1 : html.indexOf(closing, end);
			if (at !== -1) {
				inside = html.slice(end, at);
				end = at + closing.length;
			}
			const isAlone =
				name === name.toLowerCase() &&
				startsLine.test(html.slice(Math.max(done, from - 200), from)) &&
				endsLine.test(html.slice(end, end + 200));
			if (inside === undefined && !/[\w-]\s*=/.test(attributes) && !isAlone) continue;
		}
		text += html.slice(done, from);
		done = end;
		matcher.lastIndex = end;
		if (isLayout) {
			onBuilder(name);
			continue;
		}
		if (text) parts.push(text);
		text = '';
		parts.push({ name, attrs: attributesOf(attributes), inside, source: html.slice(from, end) });
	}
	text += html.slice(done);
	if (text) parts.push(text);
	return parts;
}
