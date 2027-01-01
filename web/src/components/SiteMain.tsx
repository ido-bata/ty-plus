import { type ReactNode, useEffect } from "react";
import { applyStoredWebLocale } from "../i18n";

export function SiteMain({ children }: { children: ReactNode }) {
	// The root can mount before the lazy route has hydrated its English HTML.
	useEffect(applyStoredWebLocale, []);
	return <main>{children}</main>;
}
