import { Link } from "@tanstack/react-router";
import { BrandMark as SiteMark } from "@ty-plus/ui";
import { css } from "@/styled-system/css";
import { SITE } from "../lib/site";

export { SiteMark };

const logo = css({
	display: "inline-flex",
	alignItems: "center",
	gap: "0.5rem",
	paddingBlock: "0.375rem",
	marginBlock: "-0.375rem",
	fontFamily: "base",
	fontWeight: "bold",
	fontSize: "text-prompt",
	color: "text.primary",
	textDecoration: "none",
});

export function SiteLogo() {
	return (
		<Link to="/" className={logo}>
			<SiteMark className={css({ inlineSize: "1.5rem", blockSize: "1.5rem" })} />
			<span>{SITE.name}</span>
		</Link>
	);
}
