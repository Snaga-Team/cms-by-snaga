import type { Box } from '../../preview/messages.ts';
import { breakpoints, type Breakpoint } from '../../styles.ts';

export const breakpointOf = (width: number) =>
	breakpoints.findLast(({ from }) => width >= from) ?? breakpoints[0];

export const ZOOMS = [0.25, 0.5, 0.75, 1, 1.5, 2];
export const WIDTHS = [240, 3840] as const;
export const INSPECTOR = [280, 480] as const;
export const TOOLS = [232, 480] as const;
export const clamp = (value: number, [least, most]: readonly [number, number]) =>
	Math.min(most, Math.max(least, value));
export const clampZoom = (zoom: number) => clamp(zoom, [ZOOMS[0]!, ZOOMS.at(-1)!]);

/** The whole width is seen, but nothing is larger than for a visitor. */
export const fitOf = (width: number, available: number) =>
	available > 0 ? Math.min(1, available / width) : 1;
/** `87.2%`. */
export const showZoom = (zoom: number, digits = 1) => `${Number((zoom * 100).toFixed(digits))}%`;

export interface CanvasSettings {
	width: number;
	/** Set by the person. Without it the site fits the canvas. */
	zoom: Partial<Record<Breakpoint, number>>;
	inspector: number;
	/** Width of the panel on the left: new elements, layers or variables. */
	tools: number;
	/** Groups of new elements that the person folded. */
	folded: string[];
	layers: boolean;
	/** Marks on the elements: what is translated, and what is not. */
	overlay: boolean;
}
/** What the browser has remembered may come from another version. */
export function readSettings(text: string | null): CanvasSettings {
	let saved: Partial<Record<keyof CanvasSettings, unknown>> = {};
	try {
		saved = (JSON.parse(text ?? '{}') as typeof saved | null) ?? {};
	} catch {
		// As if nothing was saved.
	}
	const number = (value: unknown, range: readonly [number, number], usual: number) =>
		typeof value === 'number' && Number.isFinite(value) ? clamp(value, range) : usual;
	const zoom = (saved.zoom ?? {}) as Record<string, unknown>;
	return {
		width: number(saved.width, WIDTHS, 1440),
		zoom: Object.fromEntries(
			breakpoints.flatMap(({ handle }) =>
				typeof zoom[handle] === 'number' ? [[handle, clampZoom(zoom[handle])]] : [],
			),
		),
		inspector: number(saved.inspector, INSPECTOR, 320),
		tools: number(saved.tools, TOOLS, 232),
		folded: Array.isArray(saved.folded)
			? saved.folded.filter((group) => typeof group === 'string')
			: [],
		layers: saved.layers !== false,
		overlay: saved.overlay === true,
	};
}

/** Lines from the chosen element to another, or to the edges of the one around it. */
export function distances(from: Box, to: Box): { box: Box; length: number }[] {
	const along = (start: number, size: number, other: number, otherSize: number) => {
		const [end, otherEnd] = [start + size, other + otherSize];
		if (otherEnd <= start) return [[otherEnd, start]];
		if (other >= end) return [[end, other]];
		return [
			[Math.min(start, other), Math.max(start, other)],
			[Math.min(end, otherEnd), Math.max(end, otherEnd)],
		];
	};
	const [middleX, middleY] = [from.x + from.width / 2, from.y + from.height / 2];
	return [
		...along(from.x, from.width, to.x, to.width).map(([start, end]) => ({
			box: { x: start!, y: middleY, width: end! - start!, height: 0 },
			length: end! - start!,
		})),
		...along(from.y, from.height, to.y, to.height).map(([start, end]) => ({
			box: { x: middleX, y: start!, width: 0, height: end! - start! },
			length: end! - start!,
		})),
	].filter(({ length }) => length >= 0.5);
}

/** Where an overlay of the canvas stands for a box of the page. */
export const scaled = ({ x, y, width, height }: Box, scale: number) =>
	`left: ${x * scale}px; top: ${y * scale}px; width: ${width * scale}px; height: ${height * scale}px`;
