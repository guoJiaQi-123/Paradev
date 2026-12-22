import { Trans, useLingui } from "@lingui/react/macro";
import { seededPasswordFor } from "@superset/shared/dev-credentials";
import { Button } from "@superset/ui/button";
import { Input } from "@superset/ui/input";
import { useState } from "react";
import { env } from "renderer/env.renderer";

const seededPassword = seededPasswordFor(env.NEXT_PUBLIC_API_URL);

/** The self-hosted server's admin: one click on this machine, a password anywhere else. */
export function LocalAdminSignIn({
	isLoading,
	error,
	onSignIn,
}: {
	isLoading: boolean;
	error: string | null;
	onSignIn: (password: string) => void;
}) {
	const { t } = useLingui();
	const [typed, setTyped] = useState("");
	const password = seededPassword ?? typed;

	return (
		<form
			className="mt-6 flex w-full flex-col gap-2 border-t pt-6"
			onSubmit={(event) => {
				event.preventDefault();
				onSignIn(password);
			}}
		>
			{seededPassword === null && (
				<Input
					type="password"
					autoComplete="current-password"
					aria-label={t({ message: "Password" })}
					placeholder={t({ message: "Password" })}
					value={typed}
					onChange={(event) => setTyped(event.target.value)}
				/>
			)}
			<Button
				type="submit"
				variant="ghost"
				size="sm"
				className="w-full text-muted-foreground"
				disabled={isLoading || password === ""}
			>
				{isLoading ? (
					<Trans>Signing in...</Trans>
				) : (
					<Trans>Sign in as Local Admin (dev)</Trans>
				)}
			</Button>
			{error && (
				<p className="cursor-text select-text text-center text-xs text-destructive">
					{error}
				</p>
			)}
		</form>
	);
}
