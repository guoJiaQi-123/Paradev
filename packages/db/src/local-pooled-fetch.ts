import { DatabaseError, type Pool } from "@neondatabase/serverless";

const RAW_TEXT = { getTypeParser: () => (value: string) => value };

/**
 * The local proxy opens and authenticates a Postgres connection for every
 * query sent over HTTP. This answers the same request from a connection pool.
 */
export function localPooledFetch(
	pool: Pick<Pool, "query">,
	overHttp: typeof fetch = fetch,
) {
	return async (url: string, init: RequestInit): Promise<Response> => {
		const { query, params } = JSON.parse(String(init.body));
		if (typeof query !== "string") return overHttp(url, init);
		try {
			const { command, rowCount, rows, fields } = await pool.query({
				text: query,
				values: params,
				rowMode: "array",
				types: RAW_TEXT,
			});
			return Response.json({ command, rowCount, rows, fields });
		} catch (error) {
			if (!(error instanceof DatabaseError)) throw error;
			return Response.json(
				{ ...error, message: error.message },
				{ status: 400 },
			);
		}
	};
}
