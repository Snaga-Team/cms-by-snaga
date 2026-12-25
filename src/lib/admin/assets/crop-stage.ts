import type { Corner } from '../../image-edit.ts';

/** Follows the pointer. The answer is in units of the picture, from where the pointer started. */
export function dragBy(
	event: PointerEvent,
	scale: number,
	move: (dx: number, dy: number) => void,
): void {
	if (event.button !== 0) return;
	const handle = event.currentTarget as HTMLElement;
	const { clientX, clientY } = event;
	handle.setPointerCapture(event.pointerId);
	const onmove = (next: PointerEvent) =>
		move((next.clientX - clientX) * scale, (next.clientY - clientY) * scale);
	handle.addEventListener('pointermove', onmove);
	handle.addEventListener(
		'lostpointercapture',
		() => handle.removeEventListener('pointermove', onmove),
		{ once: true },
	);
}

const directions: Record<string, [number, number]> = {
	ArrowLeft: [-1, 0],
	ArrowRight: [1, 0],
	ArrowUp: [0, -1],
	ArrowDown: [0, 1],
};
/** Arrows do the same as the pointer, with Shift in larger steps. */
export function arrowsBy(
	event: KeyboardEvent,
	step: number,
	move: (dx: number, dy: number) => void,
): void {
	const direction = directions[event.key];
	if (!direction) return;
	event.preventDefault();
	const by = event.shiftKey ? step * 10 : step;
	move(direction[0] * by, direction[1] * by);
}

export const corners: { corner: Corner; label: string; class: string }[] = [
	{ corner: [0, 0], label: 'Top left corner', class: 'cursor-nwse-resize' },
	{ corner: [1, 0], label: 'Top right corner', class: 'cursor-nesw-resize' },
	{ corner: [0, 1], label: 'Bottom left corner', class: 'cursor-nesw-resize' },
	{ corner: [1, 1], label: 'Bottom right corner', class: 'cursor-nwse-resize' },
];
