import type { ContentSource } from './content.ts';
import type { WpNewType } from './wordpress-types.ts';

/** `20261229` is how ACF keeps a day. */
const isDay = (text: string) => {
	const [, year, , month, day] = /^((?:19|20)\d{2})(-?)(\d{2})\2(\d{2})$/.exec(text) ?? [];
	if (!year) return false;
	const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.getUTCDate() === Number(day);
};

/** From the narrowest to the widest. Each one takes only values that all fit. */
const strict: [WpNewType, (text: string, source: ContentSource) => boolean][] = [
	['toggle', (text) => text === '0' || text === '1'],
	['date', (text) => isDay(text)],
	['datetime', (text) => /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::00)?$/.test(text)],
	// ACF keeps a file as its id in WordPress.
	['assets', (text, { files }) => isUpload(text) || (/^\d+$/.test(text) && !!files.byId(text))],
	// A zero in front or many digits: a phone number or a code.
	['number', (text) => /^-?(?:0|[1-9]\d{0,14})(?:\.\d+)?$/.test(text)],
];
const isUpload = (text: string) => /^https?:\/\/\S+\/wp-content\/uploads\/\S+\.\w+$/.test(text);

/** Looks at the values of one field of the old site, one by one, and says what it probably is. */
export class Guess {
	#fitting = strict;
	#isHtml = false;
	#isLong = false;

	add(value: string, source: ContentSource) {
		const text = value.trim();
		this.#fitting = this.#fitting.filter(([, fits]) => fits(text, source));
		this.#isHtml ||= /<\/?[a-z][^<>]*>/i.test(text);
		this.#isLong ||= text.length > 200 || text.includes('\n');
	}

	get type(): WpNewType {
		if (this.#fitting[0]) return this.#fitting[0][0];
		return this.#isHtml ? 'rich_text' : this.#isLong ? 'textarea' : 'text';
	}
}
