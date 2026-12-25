import type { ConsentCategory, CustomScript, ScriptPlace } from '../../scripts.ts';

export const consentLabels: Record<ConsentCategory, string> = {
	essential: 'Essential',
	functional: 'Functional',
	analytics: 'Analytics',
	marketing: 'Marketing',
};
export const placeLabels: Record<ScriptPlace, { short: string; long: string }> = {
	head: { short: 'Head', long: 'In <head>' },
	body_start: { short: 'Body start', long: 'After <body>' },
	body_end: { short: 'Body end', long: 'Before </body>' },
};
export const environmentLabels: Record<CustomScript['environment'], string> = {
	production: 'Production',
	staging: 'Staging',
	all: 'All environments',
};
export const scopeLabels: Record<CustomScript['on'], string> = {
	all: 'All pages',
	collections: 'Selected collections',
	pages: 'Selected pages',
};
export const optionsOf = <T extends string>(labels: Record<T, string>) =>
	(Object.keys(labels) as T[]).map((value) => ({ value, label: labels[value] }));
