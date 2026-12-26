import { z } from 'zod';
import { assetIdPattern } from './asset-types.ts';
import { fontFallbacks, isFontWeight, isStyleHandle, variableGroups } from './theme.ts';

export const variableGroupSchema = z.enum(variableGroups.map(({ handle }) => handle));
/** Only files of Assets: an address of another site cannot be written here. */
export const fontValueSchema = z.strictObject({
	files: z
		.array(
			z.strictObject({
				asset: z.string().regex(assetIdPattern, 'Choose a file from Assets'),
				weight: z.string().refine(isFontWeight, 'Use 400, or 100 900 for a range').optional(),
				style: z.enum(['normal', 'italic']).optional(),
			}),
		)
		.max(40),
	fallback: z.enum(fontFallbacks),
});
const variableSchema = z.strictObject({
	label: z.string().min(1).optional(),
	group: variableGroupSchema,
	/** CSS, such as `#20231d` or `16px`. */
	value: z.string().min(1),
	/** For visitors whose system is dark. The same as `value` when missing. */
	dark: z.string().min(1).optional(),
});
/** `theme` in `snaga.config.ts`. The CMS never writes there: what people change goes to `styles/`. */
export const themeSchema = z.strictObject({
	variables: z
		.record(z.string().refine(isStyleHandle, 'Use lowercase letters, digits and _'), variableSchema)
		.default({}),
	policies: z
		.partialRecord(variableGroupSchema, z.enum(['strict', 'preferred', 'free']))
		.default({}),
});
export type ThemeConfig = z.input<typeof themeSchema>;
