type SiteMarkProps = {
	className?: string;
};

/**
 * Keep the outline in sync with web/public/ty-plus.svg and favicon.svg.
 * The adjacent site name labels the link.
 */
export function SiteMark({ className }: SiteMarkProps) {
	return (
		<svg
			className={className}
			viewBox="0 0 512 512"
			aria-hidden="true"
			focusable="false"
		>
			<title>ty-plus</title>
			<path
				fill="currentColor"
				fillRule="evenodd"
				d="M120 52H218V160H285L346 224L392 160H504L326.88 406C302.4 440 261 460 222 460C165.67 460 120 414.33 120 358V246H8V160H120Z M218 246V358H237Q250.88 358 259.52 346L331.52 246Z"
			/>
		</svg>
	);
}
