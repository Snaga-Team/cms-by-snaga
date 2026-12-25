/**
 * What the pointer is over while cards are dragged in a canvas: a key the dragged ones would go
 * before (`undefined` is the end), the insertion mark itself, or a place beside the other cards.
 */
export function placeUnder(
	event: DragEvent,
	rest: string[],
): { before: string | undefined } | 'mark' | 'beside' {
	const target = event.target as Element;
	if (target.closest('[data-mark]')) return 'mark';
	const box = target.closest<HTMLElement>('li[data-key]');
	const index = rest.findIndex((key) => key === box?.dataset.key);
	if (!box || index < 0) return 'beside';
	const { left, top, width, height } = box.getBoundingClientRect();
	const isWide = width > box.parentElement!.clientWidth * 0.9;
	const isAfter = isWide ? event.clientY > top + height / 2 : event.clientX > left + width / 2;
	return { before: rest[isAfter ? index + 1 : index] };
}
