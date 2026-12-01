import { COMPANY } from "@superset/shared/constants";
import { renderSVG } from "uqr";
import { cn } from "../../lib/utils";

const QR_SVG = renderSVG(COMPANY.MOBILE_INSTALL_URL, {
	border: 4,
	whiteColor: "#ffffff",
	blackColor: "#0b0b0b",
});

interface AppStoreQrProps {
	className?: string;
	label?: string;
}

export function QrCodeSvg({
	value,
	className,
	label,
}: {
	value: string;
	className?: string;
	label?: string;
}) {
	const svg = renderSVG(value, {
		border: 3,
		whiteColor: "#ffffff",
		blackColor: "#0b0b0b",
	});
	return (
		<div
			role="img"
			aria-label={label}
			aria-hidden={label ? undefined : true}
			className={cn("shrink-0 bg-white [&>svg]:size-full", className)}
			// biome-ignore lint/security/noDangerouslySetInnerHtml: SVG generated deterministically by uqr
			dangerouslySetInnerHTML={{ __html: svg }}
		/>
	);
}

export function AppStoreQr({ className, label }: AppStoreQrProps) {
	return (
		<div
			role="img"
			aria-label={label}
			aria-hidden={label ? undefined : true}
			className={cn("shrink-0 bg-white [&>svg]:size-full", className)}
			// biome-ignore lint/security/noDangerouslySetInnerHtml: SVG generated at module load from a constant URL
			dangerouslySetInnerHTML={{ __html: QR_SVG }}
		/>
	);
}
