import { z } from 'zod';
import type { Access } from '../access/access-types.ts';
import type { People } from '../content/review-api.ts';
import { leaseActions, type useLease } from './leases.ts';
import type { LeaseView } from './templates-types.ts';

/** The versions that the person looked at. */
export const seenSchema = z.strictObject({
	live: z.string().optional(),
	draft: z.string().optional(),
});
export const nameOfPerson = (people: Pick<People, 'account'>) => (id: string) =>
	people.account(id)?.name ?? 'A deleted user';
export function showLease(
	lease: ReturnType<typeof useLease>,
	access: Access,
	people: Pick<People, 'account'>,
	userId: string,
): LeaseView {
	const person = (id: string) => ({ id, name: nameOfPerson(people)(id) });
	const isMine = lease?.by === userId;
	return {
		editor: lease && person(lease.by),
		isMine,
		isWaiting: lease?.waiting.has(userId) ?? false,
		requests: isMine ? [...lease!.waiting.keys()].map(person) : [],
		mayTake: access.admin,
	};
}
export const leaseSchema = z.strictObject({
	action: z.enum(leaseActions),
	to: z.string().optional(),
});
