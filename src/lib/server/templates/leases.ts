/**
 * A template, a shared section and a shared style have one editor at a time: what they change is on many pages. The
 * others look, ask for access or, as an administrator, take it over. Kept in memory, as open drafts
 * are: after a restart the first one who is there goes on.
 */
interface Lease {
	/** Id of the person. */
	by: string;
	/** Of the last sign that the editor is still open. */
	seen: number;
	/** Those who wait, the first one first, with the last sign of them. */
	waiting: Map<string, number>;
}
/** The form tells about itself more than twice as often. */
const LEASE_TIME = 35_000;
const leases = new Map<string, Lease>();

const nameOf = (root: string, kind: { area: string }, handle: string) =>
	JSON.stringify([root, kind.area, handle]);

/** The one that still counts. When its editor is gone, it goes to the first who waits. */
function current(name: string, now: number): Lease | undefined {
	const lease = leases.get(name);
	if (!lease) return undefined;
	for (const [who, seen] of lease.waiting) {
		if (now - seen > LEASE_TIME) lease.waiting.delete(who);
	}
	if (now - lease.seen <= LEASE_TIME) return lease;
	return passOn(name, lease, now);
}
function passOn(name: string, lease: Lease, now: number): Lease | undefined {
	const [next] = lease.waiting.keys();
	if (next === undefined) {
		leases.delete(name);
		return undefined;
	}
	return give(lease, next, now);
}
function give(lease: Lease, to: string, now: number): Lease {
	lease.waiting.delete(to);
	lease.by = to;
	lease.seen = now;
	return lease;
}

export const leaseActions = ['hold', 'release', 'request', 'keep', 'give', 'take'] as const;
export type LeaseAction = (typeof leaseActions)[number];

/** Undefined: nobody edits. */
export function useLease(
	root: string,
	kind: { area: string },
	handle: string,
	userId: string,
	action: LeaseAction,
	/** For `give`: someone who has asked. */
	to?: string,
	now = Date.now(),
): Readonly<Lease> | undefined {
	const name = nameOf(root, kind, handle);
	const lease = current(name, now);
	if (!lease) {
		if (action === 'release') return undefined;
		const made: Lease = { by: userId, seen: now, waiting: new Map() };
		leases.set(name, made);
		return made;
	}
	const isMine = lease.by === userId;
	if (action === 'take') {
		// Whoever was editing can ask for it back.
		return isMine ? lease : give(lease, userId, now);
	}
	if (!isMine) {
		if (action === 'request' || lease.waiting.has(userId)) {
			if (action === 'release') lease.waiting.delete(userId);
			else lease.waiting.set(userId, now);
		}
		return lease;
	}
	lease.seen = now;
	if (action === 'release') return passOn(name, lease, now);
	if (action === 'keep') lease.waiting.clear();
	if (action === 'give' && to !== undefined && lease.waiting.has(to)) return give(lease, to, now);
	return lease;
}

/** Id of the person who edits it now. Asking does not take it from anyone. */
export const editorOf = (root: string, kind: { area: string }, handle: string) =>
	current(nameOf(root, kind, handle), Date.now())?.by;
/** Whether the person edits it now. */
export const isEditor = (root: string, kind: { area: string }, handle: string, userId: string) =>
	editorOf(root, kind, handle) === userId;

/** Someone else edits it, so nothing is written. */
export class NotEditorError extends Error {
	override name = 'NotEditorError';
}
export function requireEditor(
	root: string,
	kind: { area: string },
	handle: string,
	userId: string,
) {
	const lease = current(nameOf(root, kind, handle), Date.now());
	if (lease && lease.by !== userId) throw new NotEditorError('Someone else edits it now');
}
