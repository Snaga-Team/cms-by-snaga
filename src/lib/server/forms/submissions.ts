import { randomUUID } from 'node:crypto';
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite';
import { periodBefore, periodsOf, type FormSettings } from '../../form-fields.ts';
import type { Outdated, SubmissionStatus } from './submissions-types.ts';
import { rowAs } from '../storage/rows.ts';

/** One letter about it. `waiting`: it is being sent right now. */
export interface Delivery {
	recipient: string;
	status: 'waiting' | 'sent' | 'failed';
}

/** The label is kept too: the field can be renamed or removed later. */
export interface Answer {
	/** Id of the field. */
	id: string;
	type: string;
	label: string;
	value: unknown;
}
export interface NewSubmission {
	/** Id of the form. */
	form: string;
	/** Given by the page. The same one with the same answers is the same submission. */
	request: string;
	status: SubmissionStatus;
	answers: Answer[];
	locale: string;
	/** Path of the page that it came from. */
	page: string;
}
export interface Submission extends NewSubmission {
	id: string;
	/** What people call it. Counts from 1 in each form. */
	number: number;
	/** ISO date. */
	submitted: string;
	/** The answers were removed on request. */
	erased: boolean;
	/** Empty: nobody was to get a letter. */
	deliveries: Delivery[];
}
/** As the table keeps it. */
interface StoredSubmission extends Omit<Submission, 'answers' | 'erased' | 'deliveries'> {
	answers: string;
	erased: number;
	deliveries: string;
}
/** A set for a file, fixed when somebody asked for it. */
interface Export {
	form: string;
	user: string;
	ids: string[];
	expires: number;
}
const EXPORT_TIME = 10 * 60 * 1000;

const isAddress = (value: unknown, address: string) =>
	typeof value === 'string' && value.trim().toLowerCase() === address.toLowerCase();

export type Submissions = ReturnType<typeof createSubmissions>;

/**
 * What visitors sent through the forms. It is personal data, so it is only here and never in files
 * of the site. The address of the sender is not kept.
 */
export function createSubmissions(database: DatabaseSync) {
	database.exec(`
		-- What is erased must not stay in the free pages of the file.
		PRAGMA secure_delete = ON;
		CREATE TABLE IF NOT EXISTS snaga_submission (
			id TEXT PRIMARY KEY,
			form TEXT NOT NULL,
			request TEXT NOT NULL,
			status TEXT NOT NULL,
			answers TEXT NOT NULL,
			locale TEXT NOT NULL,
			page TEXT NOT NULL,
			submitted TEXT NOT NULL,
			number INTEGER NOT NULL DEFAULT 0,
			erased INTEGER NOT NULL DEFAULT 0,
			deliveries TEXT NOT NULL DEFAULT '[]'
		) STRICT;
		CREATE INDEX IF NOT EXISTS snaga_submission_list ON snaga_submission (form, status, submitted);
		CREATE INDEX IF NOT EXISTS snaga_submission_request ON snaga_submission (form, request);
	`);
	// A database from before submissions had numbers.
	const columns = database.prepare('PRAGMA table_info(snaga_submission)').all();
	if (!columns.some(({ name }) => name === 'number')) {
		database.exec(`
			BEGIN IMMEDIATE;
			ALTER TABLE snaga_submission ADD COLUMN number INTEGER NOT NULL DEFAULT 0;
			ALTER TABLE snaga_submission ADD COLUMN erased INTEGER NOT NULL DEFAULT 0;
			UPDATE snaga_submission AS one SET number = (
				SELECT count(*) FROM snaga_submission AS other
				WHERE other.form = one.form AND other.rowid <= one.rowid
			);
			COMMIT;
		`);
	}
	if (!columns.some(({ name }) => name === 'deliveries')) {
		database.exec("ALTER TABLE snaga_submission ADD COLUMN deliveries TEXT NOT NULL DEFAULT '[]'");
	}
	const repeated = database.prepare(
		'SELECT id FROM snaga_submission WHERE form = ? AND request = ? AND answers = ?',
	);
	const insert = database.prepare(`
		INSERT INTO snaga_submission (id, form, request, status, answers, locale, page, submitted, deliveries, number)
		SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, coalesce(max(number), 0) + 1 FROM snaga_submission WHERE form = ?
	`);
	const list = database.prepare(
		'SELECT * FROM snaga_submission WHERE form = ? AND status = ? ORDER BY submitted DESC, rowid DESC',
	);
	const byId = database.prepare('SELECT * FROM snaga_submission WHERE form = ? AND id = ?');
	const everything = database.prepare(
		'SELECT * FROM snaga_submission WHERE erased = 0 ORDER BY submitted, rowid',
	);
	const totals = database.prepare(`
		SELECT form, count(*) AS total, max(submitted) AS last FROM snaga_submission
		WHERE status = 'new' GROUP BY form
	`);
	const mark = database.prepare(
		'UPDATE snaga_submission SET status = ? WHERE form = ? AND id = ? AND status <> ?',
	);
	const remove = database.prepare('DELETE FROM snaga_submission WHERE form = ? AND id = ?');
	// The page can say who the person is, and the request leads to the answers.
	const erase = database.prepare(
		"UPDATE snaga_submission SET answers = '[]', page = '', request = '', erased = 1 WHERE id = ?",
	);
	const setDeliveries = database.prepare(
		'UPDATE snaga_submission SET deliveries = ? WHERE form = ? AND id = ?',
	);
	const outdated = database.prepare(`
		SELECT count(*) AS total, coalesce(sum(submitted < ?), 0) AS older FROM snaga_submission
		WHERE form = ? AND status = ?
	`);
	const expire = database.prepare(
		'DELETE FROM snaga_submission WHERE form = ? AND status = ? AND submitted < ?',
	);
	const oldest = database.prepare(
		'SELECT min(submitted) AS oldest FROM snaga_submission WHERE form = ? AND status = ?',
	);
	// The server stopped while it was sending. Nobody knows how it ended, so a person decides.
	database.exec(`
		UPDATE snaga_submission SET deliveries = replace(deliveries, '"waiting"', '"failed"')
		WHERE deliveries LIKE '%"waiting"%'
	`);
	const exports = new Map<string, Export>();
	function read(row: Record<string, SQLOutputValue>): Submission {
		const { answers, erased, deliveries, ...rest } = rowAs<StoredSubmission>(row)!;
		return {
			...rest,
			answers: JSON.parse(answers),
			erased: erased === 1,
			deliveries: JSON.parse(deliveries),
		};
	}
	/** All or nothing. */
	function together(action: () => number): number {
		database.exec('BEGIN IMMEDIATE');
		try {
			const done = action();
			database.exec('COMMIT');
			return done;
		} catch (error) {
			database.exec('ROLLBACK');
			throw error;
		}
	}
	const forget = database.prepare('DELETE FROM snaga_submission WHERE form = ?');

	return {
		/** Id of the same submission that is already here. */
		find({ form, request, answers }: Pick<NewSubmission, 'form' | 'request' | 'answers'>) {
			return repeated.get(form, request, JSON.stringify(answers))?.id as string | undefined;
		},
		/** `recipients` are those who are about to get a letter. */
		add(
			{ form, request, status, answers, locale, page }: NewSubmission,
			recipients: readonly string[] = [],
		): string {
			const id = randomUUID();
			insert.run(
				id,
				form,
				request,
				status,
				JSON.stringify(answers),
				locale,
				page,
				new Date().toISOString(),
				JSON.stringify(recipients.map((recipient) => ({ recipient, status: 'waiting' }))),
				form,
			);
			return id;
		},
		/** Nothing happens when the submission is gone by then. */
		setDelivery(
			form: string,
			id: string,
			recipients: readonly string[],
			status: Delivery['status'],
		) {
			// Read and written without a pause, so letters that end together do not lose each other.
			const row = byId.get(form, id);
			if (!row) return;
			const deliveries = read(row).deliveries.map((one) =>
				recipients.includes(one.recipient) ? { ...one, status } : one,
			);
			setDeliveries.run(JSON.stringify(deliveries), form, id);
		},
		/** What these settings would delete now. Undefined: they keep everything. */
		outdated(form: string, settings: FormSettings) {
			const periods = periodsOf(settings);
			const count = (status: SubmissionStatus): Outdated | undefined => {
				const period = periods[status];
				if (!period) return undefined;
				const { total, older } = outdated.get(periodBefore(period).toISOString(), form, status) as {
					total: number;
					older: number;
				};
				return { older, kept: total - older };
			};
			return { new: count('new'), spam: count('spam') };
		},
		expire(form: string, settings: FormSettings): void {
			const periods = periodsOf(settings);
			for (const status of ['new', 'spam'] as const) {
				const period = periods[status];
				if (period) expire.run(form, status, periodBefore(period).toISOString());
			}
		},
		/** ISO date. */
		oldest: (form: string, status: SubmissionStatus): string | undefined =>
			(oldest.get(form, status)?.oldest as string | null) ?? undefined,
		/** The last one first. */
		list: (form: string, status: SubmissionStatus = 'new'): Submission[] =>
			list.all(form, status).map(read),
		get(form: string, id: string): Submission | undefined {
			const row = byId.get(form, id);
			return row && read(row);
		},
		/** By the id of the form, without the spam. */
		totals: (): Map<string, { total: number; last: string }> =>
			new Map(
				totals
					.all()
					.map((row) => [
						row.form as string,
						{ total: row.total as number, last: row.last as string },
					]),
			),
		/** How many were changed: some may be gone, or have the status already. */
		mark: (form: string, ids: readonly string[], status: SubmissionStatus): number =>
			together(() =>
				ids.reduce((sum, id) => sum + Number(mark.run(status, form, id, status).changes), 0),
			),
		remove: (form: string, ids: readonly string[]): number =>
			together(() => ids.reduce((sum, id) => sum + Number(remove.run(form, id).changes), 0)),
		/** Of all forms, also the deleted ones and the spam. */
		withAddress: (address: string): Submission[] =>
			everything
				.all()
				.map(read)
				.filter(({ answers }) => answers.some(({ value }) => isAddress(value, address))),
		/** Keeps the date, the form and the language. */
		erase: (ids: readonly string[]): number =>
			together(() => ids.reduce((sum, id) => sum + Number(erase.run(id).changes), 0)),
		/** Only ids are kept, and only in memory. Returns the key for `exported`. */
		prepare(form: string, user: string, ids: string[], now = Date.now()): string {
			for (const [key, { expires }] of exports) if (expires <= now) exports.delete(key);
			const key = randomUUID();
			exports.set(key, { form, user, ids, expires: now + EXPORT_TIME });
			return key;
		},
		/** For the person who asked, until the time is over. */
		exported(form: string, user: string, key: string, now = Date.now()): string[] | undefined {
			const found = exports.get(key);
			const isTheirs = found?.form === form && found.user === user && found.expires > now;
			return isTheirs ? found.ids : undefined;
		},
		/** Removes all submissions of a form that is gone for good. */
		forget: (form: string): void => void forget.run(form),
	};
}
