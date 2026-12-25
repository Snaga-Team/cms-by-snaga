import type { FormField, FormSettings } from '../../form-fields.ts';
import type { FieldError } from '../blueprints/blueprint-types.ts';
import type { Outdated } from './submissions-types.ts';

export interface FormRow {
	handle: string;
	title: string;
	fields: number;
	/** Who gets the letters, nobody when they are off. Undefined without Manage. */
	recipients: string[] | undefined;
	/** Without the spam. Undefined without the right to read submissions. */
	submissions: number | undefined;
	/** ISO date of the last one. */
	last: string | undefined;
}

export interface FormList {
	rows: FormRow[];
	mayManage: boolean;
	seesSubmissions: boolean;
}

export interface FormView {
	id: string;
	handle: string;
	title: string;
	fields: FormField[];
	/** Undefined without Manage: there are addresses of people in it. */
	settings: FormSettings | undefined;
	/** Sent back with a change: it stops when somebody saved the form by then. */
	seen: string;
	mayManage: boolean;
	/** Undefined without the right to read them. */
	submissions: number | undefined;
	/** ISO dates of the first ones that are still here. Undefined without the right to read them. */
	oldest: { new: string | undefined; spam: string | undefined } | undefined;
	/** The site can send letters. */
	sendsEmail: boolean;
}

/** What shorter periods would delete. Undefined for a period that did not get shorter. */
export interface Shortened {
	new: Outdated | undefined;
	spam: Outdated | undefined;
}

/** Of a draft and of answers to it. Nothing is stored or sent. */
export interface FormCheck {
	/** Mistakes of the draft. While there are any, the answers are not checked. */
	errors: FieldError[];
	valueErrors: FieldError[];
}
