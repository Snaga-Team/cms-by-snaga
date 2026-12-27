let isOn = false;

/** The admin is a public demo: nobody has an account, and the server refuses every change. */
export const isDemo = () => isOn;
/** Before the first screen. It does not change while the page is open. */
export function setDemo(next: boolean) {
	isOn = next;
}
