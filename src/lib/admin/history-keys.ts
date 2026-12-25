/**
 * What the key means for the history of the form. Other inputs, such as a search in a list, have a
 * history of their own.
 */
export function historyKey(event: KeyboardEvent): 'undo' | 'redo' | undefined {
	if (!(event.metaKey || event.ctrlKey) || event.altKey) return undefined;
	const { target } = event;
	const isOurs =
		!(target instanceof HTMLElement) ||
		!target.matches('input, textarea, [contenteditable]') ||
		target.id.startsWith('field-') ||
		// Its value is an edit already, and nothing new is typed.
		target.hasAttribute('data-form-history');
	if (!isOurs || document.querySelector('[role=dialog], [role=alertdialog]')) return undefined;
	const isKey = (key: string) =>
		event.key.toLowerCase() === key || event.code === `Key${key.toUpperCase()}`;
	if ((isKey('z') && event.shiftKey) || (isKey('y') && !event.shiftKey)) return 'redo';
	return isKey('z') && !event.shiftKey ? 'undo' : undefined;
}
