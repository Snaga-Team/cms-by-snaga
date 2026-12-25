/** For names that the browser knows itself. Every word has to match, in any order. */
export function matchesWords(text: string, search: string): boolean {
	const where = text.normalize('NFC').toLowerCase();
	const words = search.normalize('NFC').toLowerCase().split(/\s+/);
	return words.every((word) => where.includes(word));
}

type Keys = Pick<
	KeyboardEvent,
	'key' | 'code' | 'metaKey' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'isComposing'
>;
/** Cmd+K on a Mac, where Ctrl+K deletes the rest of the line. Ctrl+K elsewhere. */
export function isSearchKey(event: Keys, isMac: boolean): boolean {
	const { metaKey, ctrlKey, altKey, shiftKey, isComposing } = event;
	const isOurs = isMac ? metaKey && !ctrlKey : ctrlKey && !metaKey;
	if (!isOurs || altKey || shiftKey || isComposing) return false;
	// The physical key as well: other layouts give another letter.
	return event.key.toLowerCase() === 'k' || event.code === 'KeyK';
}
