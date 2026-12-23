import { neonConfig, Pool } from "@neondatabase/serverless";
import { localPooledFetch } from "./local-pooled-fetch";

const LOCAL_DATABASE_HOST = "db.localtest.me";

export function isLocalProxy(databaseUrl: string): boolean {
	try {
		return new URL(databaseUrl).hostname === LOCAL_DATABASE_HOST;
	} catch {
		return false;
	}
}

const POOL_IDLE_MS = 60_000;

export function configureLocalProxy(databaseUrl: string): void {
	neonConfig.fetchEndpoint = (host, port) => `http://${host}:${port}/sql`;
	neonConfig.wsProxy = (host, port) => `${host}:${port}/v2`;
	neonConfig.useSecureWebSocket = false;

	const pool = new Pool({
		connectionString: databaseUrl,
		idleTimeoutMillis: POOL_IDLE_MS,
	});
	pool.on("error", (error: Error) =>
		console.warn("[db] pooled connection error", error.message),
	);
	neonConfig.fetchFunction = localPooledFetch(pool);
}
