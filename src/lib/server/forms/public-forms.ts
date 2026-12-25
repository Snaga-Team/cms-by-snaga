import type { RequestEvent } from '@sveltejs/kit';
import { json } from '@sveltejs/kit';
import { labelOf } from '../../blueprint-draft.ts';
import { statesOf } from '../../conditions.ts';
import {
	FORM_PARAM,
	isTick,
	newFormId,
	NEXT_INPUT,
	REQUEST_INPUT,
	SENT_PARAM,
	TRAP_INPUT,
	type FormField,
} from '../../form-fields.ts';
import { PREVIEW } from '../../preview/messages.ts';
import { formIds } from '../../relations.ts';
import { valueAt } from '../../structure.ts';
import { isEmpty } from '../blueprints/field-checks.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import { findDates } from '../settings/branding.ts';
import { deliver, recipientsOf, type DeliveryStore } from './deliveries.ts';
import { addressOn, siteWithHost, type Site } from '../../sites.ts';
import { addressHere, siteHere } from '../settings/request-site.ts';
import type { LiveValues } from '../content/live-entries.ts';
import type { Project } from '../content/entry-files.ts';
import { formStateOf, withFormState, type FormState } from './form-request.ts';
import type { Mailer } from '../access/mail.ts';
import { checkAnswers, listForms, parsedFields, type Form } from './forms.ts';
import { previewId } from '../visual/preview-request.ts';
import { limitBody } from '../responses.ts';
import type { Answer, NewSubmission, Submissions } from './submissions.ts';
import { errorLog } from '../log.ts';

const logError = errorLog('Forms', { brief: true });

/** A form for visitors. Its settings stay on the server: there are addresses of people in them. */
export interface SiteForm {
	id: string;
	title: string;
	fields: FormField[];
	/** Where it is sent: the page that it stands on. */
	action: string;
	/** Names this submission, so that a repeated one is not saved twice. */
	request: string;
	/** Has the field that only a program fills in. */
	honeypot: boolean;
	/** In a preview: it is checked, and nothing is saved. */
	isTest: boolean;
	/** What was typed before the page came back with errors, by the handle of the field. */
	values: Record<string, unknown>;
	errors: FieldError[];
	message: string | undefined;
	sent: boolean;
}
/** The answer to a script. */
export type FormAnswer = Pick<SiteForm, 'errors' | 'message' | 'sent'>;

function describe({ id, title, fields, settings }: Form): SiteForm {
	const preview = previewId();
	const params = new URLSearchParams({
		...(preview !== undefined && { [PREVIEW]: preview }),
		[FORM_PARAM]: id,
	});
	const { values = {}, errors = [], message, sent = false } = formStateOf(id) ?? {};
	return {
		id,
		title,
		fields,
		action: `?${params}`,
		request: newFormId(),
		honeypot: settings.spam.honeypot,
		isTest: preview !== undefined,
		values,
		errors,
		message,
		sent,
	};
}

/** Forms of a field. One that is deleted is left out. */
export async function findForms(
	{ root }: Project,
	{ data }: LiveValues,
	field: string,
): Promise<SiteForm[]> {
	const ids = formIds(valueAt(data, field));
	if (ids.length === 0) return [];
	const forms = new Map((await listForms(root)).map((form) => [form.id, form]));
	return ids.flatMap((id) => {
		const form = forms.get(id);
		return form ? [describe(form)] : [];
	});
}

const MAX_BODY = 128 * 1024;
const MINUTE = 60 * 1000;

/** One person has a whole block of IPv6 addresses. */
export function senderOf(address: string | undefined): string {
	if (address === undefined) return '';
	const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
	if (mapped) return mapped[1]!;
	if (!address.includes(':')) return address;
	const [start = '', end] = address.split('%')[0]!.split('::');
	const [before, after] = [start, end ?? ''].map((part) => part.split(':').filter(Boolean));
	const zeros = end === undefined ? 0 : 8 - before!.length - after!.length;
	const groups = [...before!, ...Array<string>(Math.max(zeros, 0)).fill('0'), ...after!];
	return groups
		.slice(0, 4)
		.map((group) => Number.parseInt(group, 16).toString(16))
		.join(':');
}

/** Counts in memory only: addresses are personal data. */
export function createLimit() {
	const taken = new Map<string, number[]>();
	let cleaned = 0;
	/** False: too many within the last minute. */
	return (form: string, address: string | undefined, most: number, now = Date.now()): boolean => {
		const isRecent = (time: number) => time > now - MINUTE;
		if (!isRecent(cleaned)) {
			cleaned = now;
			for (const [key, times] of taken) if (!times.some(isRecent)) taken.delete(key);
		}
		const key = `${form} ${senderOf(address)}`;
		const times = (taken.get(key) ?? []).filter(isRecent);
		if (times.length >= most) return false;
		taken.set(key, [...times, now]);
		return true;
	};
}
type Limit = ReturnType<typeof createLimit>;

/** What the inputs say, as values of the fields. */
export function readAnswers(fields: readonly FormField[], data: FormData): Record<string, unknown> {
	const values: Record<string, unknown> = {};
	for (const field of fields) {
		// A file is no answer: a form has no field for it.
		const texts = data.getAll(field.id).filter((one) => typeof one === 'string');
		const [first = ''] = texts;
		if (isTick(field)) {
			if (texts.length > 0) values[field.handle] = true;
		} else if (field.type === 'checkboxes' || (field.type === 'select' && field.multiple)) {
			const chosen = [...new Set(texts.filter(Boolean))];
			if (chosen.length > 0) values[field.handle] = chosen;
		} else if (first.trim() !== '') {
			const text = first.trim();
			// What is not a number stays as it is, so that the person can correct it.
			const isNumber = field.type === 'number' && Number.isFinite(Number(text));
			// A browser sends every line break as two characters.
			values[field.handle] = isNumber ? Number(text) : text.replaceAll('\r\n', '\n');
		}
	}
	return values;
}

function answersIn(fields: FormField[], values: Record<string, unknown>): Answer[] {
	const states = statesOf({ fields: parsedFields(fields) }, values);
	return fields.flatMap((field) => {
		const value = values[field.handle];
		// The person did not see the question.
		if (states.get(field.handle)?.hidden || isEmpty(value)) return [];
		return [{ id: field.id, type: field.type, label: labelOf(field), value }];
	});
}

interface FormVisit {
	project: Project;
	submissions: () => Promise<Pick<Submissions, 'find' | 'add'> & DeliveryStore>;
	/** Undefined: the site sends no email. */
	mailer: () => Mailer | undefined;
	limit: Limit;
	address: string | undefined;
	/** From a preview: everything is checked, and nothing is saved. */
	isTest: boolean;
}
interface Received extends FormState {
	status: number;
	/** The page to open after it was sent. */
	next?: string | undefined;
}

async function receive(
	id: string,
	request: Request,
	{ pathname, origin }: URL,
	{ project, submissions, mailer, limit, address, isTest }: FormVisit,
): Promise<Received> {
	let values: Record<string, unknown> = {};
	const refuse = (status: number, message: string, errors: FieldError[] = []): Received => ({
		status,
		form: id,
		values,
		errors,
		message,
		sent: false,
	});
	try {
		const form = (await listForms(project.root)).find((one) => one.id === id);
		if (!form) return refuse(404, 'This form is no longer available.');
		const limited = await limitBody(request, MAX_BODY);
		if (!limited) return refuse(413, 'This is too long to send. Write less and try again.');
		const data = await limited.formData().catch(() => undefined);
		if (!data) return refuse(400, 'The form was not sent. Try again.');
		const { fields, settings } = form;
		const { honeypot, rate_limit, per_minute } = settings.spam;
		values = readAnswers(fields, data);
		const errors = checkAnswers(fields, values);
		if (errors.length > 0) return refuse(422, 'Check the highlighted fields.', errors);

		const next = data.get(NEXT_INPUT);
		const sent: Received = {
			status: 200,
			form: id,
			values: {},
			errors: [],
			message: undefined,
			sent: true,
			next: typeof next === 'string' ? next : undefined,
		};
		if (isTest) return sent;
		const named = data.get(REQUEST_INPUT);
		const submission: NewSubmission = {
			form: id,
			request: typeof named === 'string' && /^[\w-]{8,64}$/.test(named) ? named : newFormId(),
			status: honeypot && data.get(TRAP_INPUT) ? 'spam' : 'new',
			answers: answersIn(fields, values),
			locale: siteHere(project.config, pathname).locale,
			page: addressHere(project.config, pathname).slice(0, 500),
		};
		// Nothing below waits, so the same request cannot get in between.
		const store = await submissions();
		if (store.find(submission) !== undefined) return sent;
		if (rate_limit && !limit(id, address, per_minute)) {
			return refuse(429, 'Too many messages in a short time. Try again in a minute.');
		}
		const recipients = recipientsOf(form, submission.status);
		const saved = store.add(submission, recipients);
		// Not awaited: it is saved, and a slow mail server is not the problem of the visitor.
		void findDates(project.root)
			.then((dates) => deliver(store, mailer(), form, saved, recipients, origin, dates))
			.catch(logError);
		return sent;
	} catch (error) {
		logError(error);
		return refuse(500, 'The form was not sent. Try again later.');
	}
}

/** Only a page of this site, on any of its domains. */
function pageOf(
	next: string | undefined,
	origin: string,
	sites: readonly Site[],
): string | undefined {
	const url = next && /^(\/|https?:)/.test(next) ? URL.parse(next, origin) : undefined;
	if (!url) return undefined;
	const path = url.pathname + url.search + url.hash;
	const own = siteWithHost(sites, url.host);
	if (own) return addressOn(own, path);
	return url.origin === origin && next!.startsWith('/') ? path : undefined;
}

/**
 * Takes a form that was sent to the page it stands on. Undefined for any other request. A script
 * gets JSON. Without one the same page comes back with the errors, or a redirect to it says that
 * everything was sent, so that a reload does not send the form again.
 */
export async function answerForm(
	event: Pick<RequestEvent, 'request' | 'url' | 'fetch'>,
	visit: FormVisit,
): Promise<Response | undefined> {
	const { request } = event;
	if (request.method !== 'POST') return undefined;
	const url = new URL(event.url);
	const id = url.searchParams.get(FORM_PARAM);
	if (id === null) return undefined;
	const { status, next, ...state } = await receive(id, request, url, visit);
	const headers = {
		'cache-control': 'private, no-store',
		...(status === 429 && { 'retry-after': '60' }),
	};
	if (request.headers.get('accept')?.includes('application/json')) {
		const { errors, message, sent } = state;
		return json({ errors, message, sent } satisfies FormAnswer, { status, headers });
	}
	url.searchParams.delete(FORM_PARAM);
	if (state.sent) {
		url.searchParams.set(SENT_PARAM, id);
		// Two slashes would lead to another site.
		const here = `${url.pathname.replace(/^\/+/, '/')}${url.search}#form-${id}`;
		const location =
			(!visit.isTest && pageOf(next, url.origin, visit.project.config.sites)) || here;
		return new Response(null, { status: 303, headers: { ...headers, location } });
	}
	const page = await withFormState(state, () =>
		event.fetch(url.pathname + url.search, { headers: { accept: 'text/html' } }),
	);
	const answer = new Response(page.body, { status, headers: page.headers });
	answer.headers.delete('etag');
	for (const [name, value] of Object.entries(headers)) answer.headers.set(name, value);
	return answer;
}

/** The page after a redirect from above. */
export function afterForm<T>(request: Request, answer: () => T): T {
	const form = new URL(request.url).searchParams.get(SENT_PARAM);
	if (form === null) return answer();
	return withFormState({ form, values: {}, errors: [], message: undefined, sent: true }, answer);
}
