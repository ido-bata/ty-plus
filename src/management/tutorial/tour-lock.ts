/**
 * In-process mutual exclusion for widget tutorial tours (Issue #823).
 *
 * Every `WidgetTutorialLayer` on a workspace independently decides that its
 * widget type's first-run tour should open, so without coordination several
 * coach-mark tours could display at once and overlap each other. This module
 * grants the tour slot to at most one layer per JavaScript context (i.e. per
 * CEP panel surface): the first eligible layer opens immediately, later
 * eligible layers queue in mount order and open when the current tour
 * releases the slot.
 *
 * Scope: this is a module-level lock, so it only covers layers inside the
 * same panel surface. `panel1`…`panel5` are separate CEP surfaces with
 * separate JS contexts and cannot visually overlap, so cross-panel
 * simultaneity is intentionally out of scope — the shared
 * `settings/tutorial-state.json` already keeps seen/dismiss state
 * consistent across panels.
 */

type PendingRequest = {
	onGrant: () => void;
	cancelled: boolean;
};

let slotHeld = false;
const pending: PendingRequest[] = [];

export type TutorialTourRequest = {
	/** True when the tour opened immediately; false when queued. */
	granted: boolean;
	/** Withdraw a still-queued request; a no-op once granted. */
	cancel: () => void;
};

/**
 * Request the single tutorial-tour slot. `onGrant` fires synchronously when
 * the slot is free, or later (in FIFO order) when the current holder
 * releases it.
 */
export const requestTutorialTour = (
	onGrant: () => void,
): TutorialTourRequest => {
	if (!slotHeld) {
		slotHeld = true;
		onGrant();
		return { granted: true, cancel: () => {} };
	}
	const request: PendingRequest = { onGrant, cancelled: false };
	pending.push(request);
	return {
		granted: false,
		cancel: () => {
			request.cancelled = true;
		},
	};
};

/**
 * Release the tour slot held by the current tour. Promotes the oldest
 * non-cancelled queued request, keeping the slot held; frees the slot when
 * the queue is empty. Must be called exactly once per granted request —
 * by `WidgetTutorialLayer` on tour close or unmount.
 */
export const releaseTutorialTour = (): void => {
	if (!slotHeld) return;
	while (pending.length > 0) {
		const next = pending.shift();
		if (next !== undefined && !next.cancelled) {
			next.onGrant();
			return;
		}
	}
	slotHeld = false;
};
