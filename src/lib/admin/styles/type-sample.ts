/**
 * A variable of typography does not say what it is for, so its sample guesses by the value: a name is
 * a family, 700 is a weight, 1.5 is a line height, 0.02em is tracking.
 */
export function typeSample(value: string): { property: string; value: string } {
	const text = value.trim();
	const [, number, unit] = /^([-+]?[\d.]+)([a-z%]*)$/i.exec(text) ?? [];
	const as = (property: string) => ({ property, value: text });
	if (number === undefined) {
		if (/^(bold|bolder|lighter|normal)$/i.test(text)) return as('font-weight');
		return as(/^(calc|clamp|min|max)\(/i.test(text) ? 'font-size' : 'font-family');
	}
	const size = Number(number);
	if (!unit) return as(size >= 100 ? 'font-weight' : 'line-height');
	const isRelative = /^r?em$/i.test(unit);
	return as(size < (isRelative ? 0.5 : 6) ? 'letter-spacing' : 'font-size');
}
