import type { SQLOutputValue } from 'node:sqlite';

type Columns = Record<string, SQLOutputValue>;

/** SQLite does not know what a query selects: `Row` says it, next to the query. */
export const rowsAs = <Row>(rows: Columns[]) => rows as Row[];
export const rowAs = <Row>(row: Columns | undefined) => row as Row | undefined;
