import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { termIdsIn } from '../blueprints/references-in.ts';
import { CLOSED_TERMS, knowsTerms } from '../content/content-errors.ts';
import { requireDraft } from '../content/drafts.ts';
import { publishSchema, saveSchema } from '../content/entry-actions.ts';
import { InvalidFieldsError } from '../content/entry-errors.ts';
import type { EntryData } from '../content/entry-types.ts';
import { relatedProblem } from '../content/related.ts';
import { apiError, forbidden, notFound, readBody } from '../responses.ts';
import { keepEdit } from '../visual/preview.ts';
import {
	applySetDraft,
	createSet,
	deleteSet,
	discardSetDraft,
	saveSetDraft,
	SetConflictError,
} from './global-changes.ts';
import { listVersions } from './globals.ts';
import type { SetPreview } from './globals-types.ts';
import type { SetContext, SetsContext } from './sets-context.ts';
import { know, versionsOf } from './sets-view.ts';

const previewSchema = z.strictObject({
	locale: z.string(),
	/** Everything that the form has now. */
	data: z.record(z.string(), z.unknown()),
});
const applySchema = z.strictObject({ locale: z.string(), seen: z.string() });
const deleteSchema = z.strictObject({ seen: z.string() });

/** `POST <area>` */
export async function createNewSet(context: SetsContext): Promise<Response> {
	const { own, project, request, mayManage } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, own.create);
	if (body.response) return body.response;
	const { blueprint, ...set } = body.data;
	await createSet(project, own.kind, set, blueprint);
	return json({ handle: set.handle }, { status: 201 });
}

/** An answer if the values name what the person may not see. */
async function refuse(
	context: SetContext,
	locale: string,
	changes: Record<string, unknown>,
	more = {},
): Promise<Response | undefined> {
	const { own, project, access, people, userId, set } = context;
	/** What the person already sees in the set can stay or come back. */
	const readSeen = async () =>
		[...(await listVersions(project.root, own.kind, set.handle)).values()].flatMap(
			({ live, draft }) => [live?.data, draft?.data],
		);
	const sent = [changes, more];
	if (termIdsIn(sent).size > 0 && !knowsTerms(access, sent, await readSeen())) {
		return forbidden(CLOSED_TERMS);
	}
	const errors = await own.refuse(project, access, await know(context, set), locale, changes);
	if (errors.length > 0) throw new InvalidFieldsError(errors);
	const problem = await relatedProblem(project, access, people, userId, sent, readSeen);
	return problem ? forbidden(problem) : undefined;
}

/** Someone else was faster: the answer has what is there now, and what was sent. */
async function orConflict(
	context: SetContext,
	locale: string,
	yours: Record<string, unknown> | undefined,
	change: () => Promise<Response>,
): Promise<Response> {
	try {
		return await change();
	} catch (error) {
		if (!(error instanceof SetConflictError)) throw error;
		const message = `The ${context.own.kind.thing} changed after you opened it`;
		const current = await versionsOf(context, locale, error.current);
		return apiError(409, 'conflict', message, { current, yours });
	}
}

/** `POST <area>/<handle>/preview` */
export async function previewValues(context: SetContext): Promise<Response> {
	const { own, project, userId, request, locales, set } = context;
	const { kind } = own;
	const body = await readBody(request, previewSchema);
	if (body.response) return body.response;
	const { locale, data: sent } = body.data;
	if (!locales.includes(locale)) return notFound();
	// The page would show what the values name.
	const refused = await refuse(context, locale, sent);
	if (refused) return refused;
	const blueprint = await kind.readBlueprint(project.root, set.handle, [sent as EntryData]);
	const data = requireDraft(blueprint, sent);
	const edit = keepEdit(project, userId, {
		area: kind.area,
		handle: set.handle,
		part: locale,
		data,
	});
	return json({ edit } satisfies SetPreview);
}

/** `DELETE <area>/<handle>/draft` */
export async function discardDraft(context: SetContext): Promise<Response> {
	const { own, project, request, mayManage, set } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, publishSchema);
	if (body.response) return body.response;
	const { locale, seen } = body.data;
	return orConflict(context, locale, undefined, async () => {
		await discardSetDraft(project, own.kind, set.handle, locale, seen);
		return json(await versionsOf(context, locale));
	});
}

/** `POST <area>/<handle>/apply` */
export async function applyDraft(context: SetContext): Promise<Response> {
	const { own, project, access, request, mayManage, set } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, applySchema);
	if (body.response) return body.response;
	const { locale, seen } = body.data;
	await applySetDraft(project, access, own.kind, set.handle, locale, seen);
	return json(await versionsOf(context, locale));
}

/** `DELETE <area>/<handle>` */
export async function removeSet(context: SetContext): Promise<Response> {
	const { own, project, access, userId, request, mayManage, set } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, deleteSchema);
	if (body.response) return body.response;
	await deleteSet(project, access, own.kind, set.handle, userId, body.data.seen);
	return json({ deleted: true });
}

/** `PUT <area>/<handle>` */
export async function saveValues(context: SetContext): Promise<Response> {
	const { own, project, request, mayManage, set } = context;
	if (!mayManage) return forbidden();
	const body = await readBody(request, saveSchema);
	if (body.response) return body.response;
	const { locale, changes, seen, origin: seenOrigin } = body.data;
	const refused = await refuse(context, locale, changes, seenOrigin);
	if (refused) return refused;
	return orConflict(context, locale, changes, async () => {
		const { handle } = set;
		const saved = await saveSetDraft(project, own.kind, handle, locale, changes, seen, seenOrigin);
		return json(await versionsOf(context, locale, saved));
	});
}
