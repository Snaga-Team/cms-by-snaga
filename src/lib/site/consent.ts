import type { ConsentCategory } from '../scripts.ts';

export type Consent = Partial<Record<Exclude<ConsentCategory, 'essential'>, boolean>>;
declare global {
	interface Window {
		snagaConsent?: Consent | undefined;
	}
}
export const CONSENT_EVENT = 'snaga:consent';

/**
 * Tells the CMS what the visitor agreed to. Call it on every page load, and again when they change
 * their mind: the CMS does not remember it. A banner that is no module does the same with
 * `window.snagaConsent = { analytics: true }` and `dispatchEvent(new Event('snaga:consent'))`.
 */
export function setConsent(consent: Consent): void {
	window.snagaConsent = { ...consent };
	window.dispatchEvent(new Event(CONSENT_EVENT));
}

export const isAllowed = (category: ConsentCategory): boolean =>
	category === 'essential' || window.snagaConsent?.[category] === true;
