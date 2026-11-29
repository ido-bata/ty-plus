/**
 * Tutorial layer wrapper for a widget tile (Issues #159 / #160, coach-mark
 * tour revision).
 *
 * Wraps the widget body plus the first-run auto tour: the first time a
 * widget *type* appears in the workspace (per
 * `settings/tutorial-state.json`, keyed by widget type + content version),
 * the tour opens automatically and is dismissed — persisted via the
 * tutorial state store — by finishing, skipping, or closing it.
 *
 * The tour renders anchored speech-bubble steps pointing at
 * `[data-tutorial-target]` elements inside the widget. There is no
 * persistent help affordance: the layer paints nothing of its own.
 *
 * Only one tour may be open per panel surface at a time (Issue #823):
 * `tour-lock` grants the slot to the first eligible layer and queues the
 * rest in mount order, so first-run tours of different widget types never
 * display simultaneously.
 */

import type { JSX, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { getWidgetDescriptor } from "@/management/widget/registry";
import { css } from "@/styled-system/css";
import {
	dismissTutorialHint,
	isTutorialHintDismissed,
	isTutorialSeen,
	markTutorialSeen,
} from "./state-store";
import {
	releaseTutorialTour,
	requestTutorialTour,
	type TutorialTourRequest,
} from "./tour-lock";
import { WidgetTutorialTour } from "./WidgetTutorialTour";

const layer = css({
	position: "absolute",
	inset: "0",
	minHeight: "0",
	minWidth: "0",
});

export type WidgetTutorialLayerProps = {
	widgetType: string;
	children: ReactNode;
};

export function WidgetTutorialLayer({
	widgetType,
	children,
}: WidgetTutorialLayerProps): JSX.Element {
	const layerRef = useRef<HTMLDivElement | null>(null);
	const [tourOpen, setTourOpen] = useState(false);
	const tourAutoRef = useRef(false);
	const tourHeldRef = useRef(false);
	const tourRequestRef = useRef<TutorialTourRequest | null>(null);
	const tutorial = getWidgetDescriptor(widgetType)?.tutorial;
	const contentVersion = tutorial?.contentVersion;

	// First-run auto tour: open once per widget type + content version unless
	// the user already saw the help or dismissed the hint.
	useEffect(() => {
		if (!tutorial?.summaryKey || !contentVersion) return;
		let cancelled = false;
		void Promise.all([
			isTutorialHintDismissed(window, widgetType, contentVersion),
			isTutorialSeen(window, widgetType, contentVersion),
		])
			.then(([dismissed, seen]) => {
				if (cancelled || dismissed || seen) return;
				// Mutual exclusion (Issue #823): only one tour per panel
				// surface. Losers queue and open when the holder closes.
				tourAutoRef.current = true;
				tourRequestRef.current = requestTutorialTour(() => {
					tourHeldRef.current = true;
					setTourOpen(true);
				});
			})
			.catch(() => {});
		return () => {
			cancelled = true;
			tourRequestRef.current?.cancel();
			tourRequestRef.current = null;
			// Unmounting while holding the slot (e.g. the widget was
			// removed mid-tour) must free it for queued tours.
			if (tourHeldRef.current) {
				tourHeldRef.current = false;
				releaseTutorialTour();
			}
		};
	}, [widgetType, tutorial?.summaryKey, contentVersion]);

	const closeTour = useCallback((): void => {
		setTourOpen(false);
		if (tourHeldRef.current) {
			tourHeldRef.current = false;
			releaseTutorialTour();
		}
		if (tourAutoRef.current && contentVersion) {
			void dismissTutorialHint(window, widgetType, contentVersion).catch(
				() => {},
			);
			void markTutorialSeen(window, widgetType, contentVersion).catch(() => {});
		}
		tourAutoRef.current = false;
	}, [widgetType, contentVersion]);

	return (
		<div ref={layerRef} className={layer}>
			{children}
			{tourOpen ? (
				<WidgetTutorialTour
					widgetType={widgetType}
					layerRef={layerRef}
					onClose={closeTour}
				/>
			) : null}
		</div>
	);
}
