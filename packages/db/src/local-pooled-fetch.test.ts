import { afterEach, expect, test } from "bun:test";
import { DatabaseError, neon, neonConfig } from "@neondatabase/serverless";
import { localPooledFetch } from "./local-pooled-fetch";

const URL = "postgres://user:password@db.localtest.me/main";

afterEach(() => {
	neonConfig.fetchFunction = undefined;
});

function sqlOver(query: (config: unknown) => Promise<unknown>) {
	neonConfig.fetchFunction = localPooledFetch({ query } as never);
	return neon(URL, { fullResults: true });
}

test("the driver parses pooled rows as it parses the proxy's", async () => {
	const sent: unknown[] = [];
	const sql = sqlOver(async (config) => {
		sent.push(config);
		return {
			command: "SELECT",
			rowCount: 1,
			rows: [["7", "t", null]],
			fields: [
				{ name: "count", dataTypeID: 23 },
				{ name: "active", dataTypeID: 16 },
				{ name: "note", dataTypeID: 25 },
			],
		};
	});

	const result = await sql`SELECT ${7} AS count`;

	expect(sent[0]).toMatchObject({
		text: "SELECT $1 AS count",
		values: ["7"],
		rowMode: "array",
	});
	expect(result.rows).toEqual([{ count: 7, active: true, note: null }]);
	expect(result.rowCount).toBe(1);
});

test("a Postgres error keeps its code and constraint", async () => {
	const sql = sqlOver(async () => {
		throw Object.assign(new DatabaseError("duplicate key", 0, "error"), {
			code: "23505",
			constraint: "users_email_unique",
		});
	});

	const insert = async () => sql`INSERT INTO users DEFAULT VALUES`;

	await expect(insert()).rejects.toMatchObject({
		message: "duplicate key",
		code: "23505",
		constraint: "users_email_unique",
	});
});
