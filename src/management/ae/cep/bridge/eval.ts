type EvalFn = (script: string, cb?: (r: string) => void) => void;

const getCepEvalScript = (win: Window): EvalFn | null => {
	const w = win as unknown as {
		__adobe_cep__?: { evalScript?: EvalFn };
		CSInterface?: new () => { evalScript?: EvalFn };
	};
	if (typeof w.__adobe_cep__?.evalScript === "function")
		return w.__adobe_cep__.evalScript.bind(w.__adobe_cep__);
	try {
		if (w.CSInterface) {
			const cs = new w.CSInterface();
			if (typeof cs.evalScript === "function") return cs.evalScript.bind(cs);
		}
	} catch {
		/* noop */
	}
	return null;
};

/**
 * ExtendScript round-trip through the CEP bridge. `timeoutMs > 0` bounds
 * the JS-side wait: on expiry the promise REJECTS so machine-op callers
 * surface a failure instead of hanging forever on a wedged engine
 * (pending modal, dead dispatcher). The host-side script still runs to
 * completion — the timeout only abandons the wait, matching
 * `runCepEvalScript` semantics in storage/cep.ts.
 *
 * The default stays unbounded on purpose: `confirm()`/`alert()` flows
 * legitimately wait for a human, and only the host's own bound applies.
 */
export const evalScript = (
	win: Window,
	script: string,
	timeoutMs = 0,
): Promise<string> =>
	new Promise((resolve, reject) => {
		const ev = getCepEvalScript(win);
		if (!ev) {
			resolve("");
			return;
		}
		let timer: ReturnType<typeof setTimeout> | undefined;
		const finish = (settle: () => void) => {
			if (timer !== undefined) clearTimeout(timer);
			settle();
		};
		if (timeoutMs > 0) {
			timer = setTimeout(() => {
				finish(() =>
					reject(new Error(`evalScript timed out after ${timeoutMs}ms`)),
				);
			}, timeoutMs);
		}
		try {
			ev(script, (r) => finish(() => resolve(r ?? "")));
		} catch {
			finish(() => resolve(""));
		}
	});

export const showExtendScriptAlert = (
	win: Window,
	message: string,
): Promise<string> =>
	evalScript(
		win,
		`alert(JSON.parse(${JSON.stringify(JSON.stringify(message))}))`,
	);
