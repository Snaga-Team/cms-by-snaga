import { widthOf, type Width } from '../field-types.ts';

/** Of the twelve columns. A narrow place, such as the sidebar, has one field in a row. */
const spans: Record<Width, string> = {
	25: '@lg:col-span-3',
	33: '@lg:col-span-4',
	50: '@lg:col-span-6',
	66: '@lg:col-span-8',
	75: '@lg:col-span-9',
	100: '',
};
export const spanOf = (field: Parameters<typeof widthOf>[0]) => spans[widthOf(field)];
