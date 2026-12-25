import type { Widget, WidgetType } from '../../widgets.ts';

type Layout = readonly Widget[];

/** Puts the widget in the place of another one. The others make room. */
export function moveTo(layout: Layout, type: WidgetType, to: number): Widget[] {
	const moved = layout.find((widget) => widget.type === type);
	const others = layout.filter((widget) => widget !== moved);
	if (!moved) return others;
	const index = Math.min(Math.max(to, 0), others.length);
	return [...others.slice(0, index), moved, ...others.slice(index)];
}

const steps: Record<string, number> = {
	ArrowLeft: -1,
	ArrowUp: -1,
	ArrowRight: 1,
	ArrowDown: 1,
	Home: -Infinity,
	End: Infinity,
};
/** Undefined for a key that moves nothing, also at the edge of the layout. */
export function moveByKey(layout: Layout, type: WidgetType, key: string): Widget[] | undefined {
	const step = Object.hasOwn(steps, key) ? steps[key] : undefined;
	if (step === undefined) return undefined;
	const from = layout.findIndex((widget) => widget.type === type);
	const next = moveTo(layout, type, from + step);
	return next[from]?.type === type ? undefined : next;
}

export const isSameLayout = (one: Layout, other: Layout) =>
	one.length === other.length &&
	one.every((widget, index) => {
		const twin = other[index]!;
		return (['type', 'width', 'collection', 'mine', 'form'] as const).every(
			// An empty choice and no choice are the same.
			(name) => (widget[name] || undefined) === (twin[name] || undefined),
		);
	});
