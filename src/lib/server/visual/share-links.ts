import {
	createHash,
	randomBytes,
	randomUUID,
	scrypt as scryptCallback,
	timingSafeEqual,
} from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import type { EntryRef } from '../content/entry-files.ts';

const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;
/** A password is short enough to guess, so guessing has to be slow. */
const MOST_GUESSES = 10;

export interface ShareLink {
	id: string;
	/** The id of the person who made it. The link shows no more than they may see. */
	creator: string;
	/** ISO dates. */
	created: string;
	expires: string;
	hasPassword: boolean;
	ref: EntryRef;
}
interface Row {
	id: string;
	collection: string;
	entryKey: string;
	locale: string;
	tokenHash: string;
	password: string | null;
	creator: string;
	created: string;
	expires: string;
}

const scrypt = promisify<string, Buffer, number, Buffer>(scryptCallback);
/** The database keeps only this: a stolen copy of it opens no page. */
const hashOf = (text: string) => createHash('sha256').update(text).digest('hex');

async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	return `${salt.toString('hex')}:${(await scrypt(password, salt, 32)).toString('hex')}`;
}
async function isPassword(password: string, stored: string): Promise<boolean> {
	const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
	return timingSafeEqual(await scrypt(password, salt!, 32), hash!);
}
/** What the browser keeps after the link was opened. It says nothing about the token. */
const passOf = ({ tokenHash, password }: Row) => hashOf(`${tokenHash}:${password ?? ''}`);

const view = (row: Row): ShareLink => ({
	id: row.id,
	creator: row.creator,
	created: row.created,
	expires: row.expires,
	hasPassword: row.password !== null,
	ref: { collection: row.collection, key: row.entryKey, locale: row.locale },
});

/** Links to the saved draft of one page, for people without an account. A revoked one is deleted. */
export function createShareLinks(database: DatabaseSync) {
	database.exec(`
		CREATE TABLE IF NOT EXISTS snaga_share_link (
			id TEXT PRIMARY KEY,
			collection TEXT NOT NULL,
			entryKey TEXT NOT NULL,
			locale TEXT NOT NULL,
			tokenHash TEXT NOT NULL UNIQUE,
			password TEXT,
			creator TEXT NOT NULL REFERENCES user (id) ON DELETE CASCADE,
			created TEXT NOT NULL,
			expires TEXT NOT NULL
		) STRICT
	`);
	const isSame = 'collection = ? AND entryKey = ? AND locale = ?';
	const active = database.prepare(
		`SELECT * FROM snaga_share_link WHERE ${isSame} AND expires > ? ORDER BY created DESC`,
	);
	const byId = database.prepare('SELECT * FROM snaga_share_link WHERE id = ? AND expires > ?');
	const byToken = database.prepare(
		'SELECT * FROM snaga_share_link WHERE tokenHash = ? AND expires > ?',
	);
	const add = database.prepare('INSERT INTO snaga_share_link VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
	const dropExpired = database.prepare('DELETE FROM snaga_share_link WHERE expires <= ?');
	const removeOne = database.prepare(`DELETE FROM snaga_share_link WHERE id = ? AND ${isSame}`);
	const removeAll = database.prepare(`DELETE FROM snaga_share_link WHERE ${isSame}`);
	const now = () => new Date().toISOString();
	const guesses = new Map<string, number[]>();

	return {
		// SQLite types a row as a record of values; the table has the columns of `Row`.
		list: ({ collection, key, locale }: EntryRef): ShareLink[] =>
			(active.all(collection, key, locale, now()) as unknown as Row[]).map(view),

		/** The token is not kept, so the link can be shown only once. */
		async create(
			{ collection, key, locale }: EntryRef,
			creator: string,
			days: number,
			password?: string,
		): Promise<{ token: string; link: ShareLink }> {
			const token = randomBytes(32).toString('base64url');
			const row: Row = {
				id: randomUUID(),
				collection,
				entryKey: key,
				locale,
				tokenHash: hashOf(token),
				password: password === undefined ? null : await hashPassword(password),
				creator,
				created: now(),
				expires: new Date(Date.now() + days * DAY).toISOString(),
			};
			dropExpired.run(now());
			add.run(
				row.id,
				row.collection,
				row.entryKey,
				row.locale,
				row.tokenHash,
				row.password,
				row.creator,
				row.created,
				row.expires,
			);
			return { token, link: view(row) };
		},

		/** Undefined for a link that was revoked, expired or never existed. */
		find(token: string): ShareLink | undefined {
			const row = byToken.get(hashOf(token), now()) as Row | undefined;
			return row && view(row);
		},

		/** Returns what the browser has to keep. `limited`: too many wrong passwords lately. */
		async unlock(id: string, password: string | undefined) {
			const row = byId.get(id, now()) as Row | undefined;
			if (!row) return 'missing';
			if (row.password === null) return { pass: passOf(row) };
			if (password === undefined) return 'locked';
			const recent = (guesses.get(id) ?? []).filter((time) => time > Date.now() - MINUTE);
			if (recent.length >= MOST_GUESSES) return 'limited';
			// Counted before the slow check: many requests can come at once.
			guesses.set(id, [...recent, Date.now()]);
			if (!(await isPassword(password, row.password))) return 'wrong';
			guesses.delete(id);
			return { pass: passOf(row) };
		},

		/** The link that this browser has opened. Checked at every request. */
		opened(id: string, pass: string | undefined): ShareLink | undefined {
			const row = pass === undefined ? undefined : (byId.get(id, now()) as Row | undefined);
			if (!row) return undefined;
			const [given, right] = [Buffer.from(pass!), Buffer.from(passOf(row))];
			return given.length === right.length && timingSafeEqual(given, right) ? view(row) : undefined;
		},

		revoke({ collection, key, locale }: EntryRef, id: string): boolean {
			guesses.delete(id);
			return removeOne.run(id, collection, key, locale).changes > 0;
		},
		remove({ collection, key, locale }: EntryRef) {
			removeAll.run(collection, key, locale);
		},
	};
}
