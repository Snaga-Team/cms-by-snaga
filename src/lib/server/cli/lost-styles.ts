import { propertyNames } from '../../style-properties.ts';
import { breakpoints, isBreakpoint, isState, ROOT, states } from '../../styles.ts';

export interface LostStyle {
	path: string;
	message: string;
}
const inside = (value: unknown): [string, unknown][] =>
	value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : [];
const names = (all: readonly { handle: string }[]) => all.map(({ handle }) => handle).join(', ');

/** What the CMS leaves out without a word, because it is no style that it knows. */
function lostIn(styles: unknown, path: string): LostStyle[] {
	return inside(styles).flatMap(([part, widths]) =>
		inside(widths).flatMap(([width, all]): LostStyle[] => {
			const place = `${path}.${part}.${width}`;
			if (!isBreakpoint(width)) {
				const message = `“${width}” is not a width, so its styles do nothing. Use ${names(breakpoints)}`;
				return [{ path: place, message }];
			}
			return inside(all).flatMap(([state, values]): LostStyle[] => {
				if (!isState(state)) {
					const message = `“${state}” is not a state, so its styles do nothing. Use ${names(states)}`;
					return [{ path: `${place}.${state}`, message }];
				}
				return inside(values)
					.filter(([property]) => !propertyNames.has(property))
					.map(([property]) => ({
						path: `${place}.${state}.${property}`,
						message: `The CMS does not know the property “${property}”, so it does nothing. Shorthands such as padding have to be written out: padding-top`,
					}));
			});
		}),
	);
}
/** Of all elements in the values of an entry or a template, however deep they are. */
export function lostStyles(value: unknown): LostStyle[] {
	if (Array.isArray(value)) return value.flatMap(lostStyles);
	const all = inside(value);
	const { id, component, styles } = Object.fromEntries(all);
	const isElement = typeof id === 'string' && typeof component === 'string';
	return [
		...(isElement ? lostIn(styles, `${id}.styles`) : []),
		...all.flatMap(([, one]) => lostStyles(one)),
	];
}
/** Of a file in `styles`. The styles of a class have no parts. */
export const lostSharedStyles = (kind: string, styles: unknown): LostStyle[] =>
	kind === 'classes'
		? lostIn({ [ROOT]: styles }, 'styles').map((one) => ({
				...one,
				path: one.path.replace(`styles.${ROOT}`, 'styles'),
			}))
		: kind === 'components'
			? lostIn(styles, 'styles')
			: [];
