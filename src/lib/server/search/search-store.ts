import { mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** Another number makes the index from the start. Change it with the tables or with `stems.ts`. */
const VERSION = 1;

/** What an indexed text was made from. */
export interface IndexedMark {
	/** Of the values of the entry. */
	data: string;
	/** Of what entries share, such as templates. */
	common: string;
}
export interface IndexedText extends IndexedMark {
	/** `blog/one.en` */
	name: string;
	locale: string;
	title: string;
	text: string;
	/** Stems with spaces between them. */
	titleWords: string;
	textWords: string;
}
export interface FoundText {
	name: string;
	text: string;
}

export function removeSearchFile(path: string): void {
	for (const end of ['', '-wal', '-shm']) rmSync(path + end, { force: true });
}

function open(path: string): DatabaseSync {
	mkdirSync(dirname(path), { recursive: true });
	const database = new DatabaseSync(path);
	try {
		// It can be made again at any time, so a write does not wait for the disk.
		// `secure_delete`: a text that left the site does not stay in the file.
		database.exec(`
			pragma busy_timeout = 2000; pragma journal_mode = wal; pragma synchronous = off;
			pragma secure_delete = on`);
		return database;
	} catch (error) {
		database.close();
		throw error;
	}
}

/**
 * The index in a file of its own. Every method throws when the file is damaged: delete it and open
 * a new one. The table `words` keeps no texts, those for excerpts are in `texts`.
 */
export function openSearchStore(path: string) {
	let database = open(path);
	try {
		const version = database.prepare('pragma user_version').get()!.user_version;
		if (version !== VERSION) {
			if (version !== 0) {
				database.close();
				removeSearchFile(path);
				database = open(path);
			}
			database.exec(`
				begin immediate;
				create table if not exists texts (
					id integer primary key, name text not null unique, locale text not null,
					title text not null, text text not null, data text not null, common text not null
				);
				create virtual table if not exists words using fts5(
					title, text, content='', contentless_delete=1, detail=column,
					tokenize="unicode61 remove_diacritics 0 categories 'L* N* Co M*'"
				);
				pragma user_version = ${VERSION};
				commit`);
		}
	} catch (error) {
		if (database.isOpen) database.close();
		throw error;
	}
	const change = (act: () => void) => {
		database.exec('begin immediate');
		try {
			act();
			database.exec('commit');
		} catch (error) {
			if (database.isTransaction) database.exec('rollback');
			throw error;
		}
	};
	const putText = database.prepare(`
		insert into texts (name, locale, title, text, data, common) values (?, ?, ?, ?, ?, ?)
		on conflict (name) do update set locale = excluded.locale, title = excluded.title,
			text = excluded.text, data = excluded.data, common = excluded.common
		returning id`);
	const putWords = database.prepare('insert into words (rowid, title, text) values (?, ?, ?)');
	const dropWords = database.prepare('delete from words where rowid = ?');
	// After a change of an FTS5 table SQLite reports a row number that JavaScript cannot hold as a number.
	putWords.setReadBigInts(true);
	dropWords.setReadBigInts(true);
	const dropText = database.prepare('delete from texts where name = ? returning id');
	const count = database.prepare(`
		select count(*) as total from words join texts on texts.id = words.rowid
		where words match ? and texts.locale = ?`);
	// An entry with all the words in its title is before the others, however long the texts are.
	const find = database.prepare(`
		select texts.name, texts.text from (
			select words.rowid as id, bm25(words, 10, 1) as score,
				words.rowid in (select rowid from words where words match ?) as named
			from words join texts on texts.id = words.rowid
			where words match ? and texts.locale = ?
			order by named desc, score, id limit ? offset ?
		) as best join texts on texts.id = best.id
		order by best.named desc, best.score, best.id`);
	return {
		marks(): Map<string, IndexedMark> {
			const rows = database.prepare('select name, data, common from texts').all();
			return new Map(
				rows.map(({ name, data, common }) => [
					String(name),
					{ data: String(data), common: String(common) },
				]),
			);
		},
		put: (texts: readonly IndexedText[]) =>
			change(() => {
				for (const one of texts) {
					const { name, locale, title, text, data, common } = one;
					const { id } = putText.get(name, locale, title, text, data, common)!;
					dropWords.run(id!);
					putWords.run(id!, one.titleWords, one.textWords);
				}
			}),
		remove: (names: readonly string[]) =>
			change(() => {
				for (const name of names) {
					const row = dropText.get(name);
					if (row) dropWords.run(row.id!);
				}
			}),
		/** Texts with all of the stems, the best first. */
		find(stems: readonly string[], locale: string, limit: number, offset: number) {
			// In quotes nothing is a command of the search, and a stem has only letters and digits.
			const all = stems.map((stem) => `"${stem}"`).join(' ');
			const total = Number(count.get(all, locale)!.total);
			const rows = find.all(`title : (${all})`, all, locale, limit, offset);
			return {
				total,
				found: rows.map(({ name, text }): FoundText => ({
					name: String(name),
					text: String(text),
				})),
			};
		},
		close: () => database.close(),
	};
}
export type SearchStore = ReturnType<typeof openSearchStore>;
