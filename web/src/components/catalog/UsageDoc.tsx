import { type ReactNode, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { css } from "@/styled-system/css";
import { getCatalogUsageDoc } from "../../server/catalog";
import * as s from "../../styles/site";

const doc = css({
	display: "flex",
	flexDirection: "column",
	gap: "0.75rem",
	fontSize: "sm",
	color: "text.primary",
	minWidth: 0,
});

const heading = css({
	fontSize: "text-body",
	fontWeight: "semibold",
	margin: 0,
});

const paragraph = css({
	margin: 0,
	lineHeight: "relaxed",
	textWrap: "pretty",
	overflowWrap: "anywhere",
	"& a": {
		display: "inline-block",
		maxWidth: "100%",
		verticalAlign: "bottom",
		overflowWrap: "anywhere",
	},
});

const list = css({
	margin: 0,
	paddingInlineStart: "1.25rem",
	display: "flex",
	flexDirection: "column",
	gap: "0.25rem",
});

const listOrdered = css({ listStyleType: "decimal" });
const listUnordered = css({ listStyleType: "disc" });

const image = css({
	maxWidth: "100%",
	height: "auto",
	borderRadius: "surface-card",
	borderWidth: "hairline",
	borderStyle: "solid",
	borderColor: "border.subtle",
});

const code = css({
	fontFamily: "mono",
	fontSize: "xs",
	backgroundColor: "surface.widget",
	paddingInline: "0.25rem",
});

const codeBlock = css({
	fontFamily: "mono",
	fontSize: "xs",
	backgroundColor: "surface.widget",
	padding: "0.75rem",
	borderRadius: "surface-card",
	overflowX: "auto",
	whiteSpace: "pre",
	margin: 0,
});

const unavailable = css({ color: "text.muted", fontSize: "sm", margin: 0 });

/** Only http(s) and site-relative URLs may become links/images — anything
 *  else (`javascript:`, `data:`) degrades to plain text. */
function safeUrl(raw: string, assetBase: string): string | null {
	const trimmed = raw.trim();
	if (/^https?:\/\//i.test(trimmed)) return trimmed;
	if (trimmed.startsWith("/") && !trimmed.startsWith("//")) return trimmed;
	if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
	try {
		return new URL(trimmed, assetBase).href;
	} catch {
		return null;
	}
}

/** Inline markdown: `code`, **bold**, [text](url), ![alt](src). Everything
 *  else stays literal text — React escapes it, so no HTML can inject. */
function renderInline(
	text: string,
	assetBase: string,
	keyPrefix: string,
): ReactNode[] {
	const nodes: ReactNode[] = [];
	// Link labels and URLs are length-bounded: an unmatched `[` or `](`
	// otherwise makes the label/URL groups scan to the end of the
	// paragraph once per start position — quadratic on adversarial input.
	// Over-long constructs degrade to literal text, same as unmatched ones.
	const pattern =
		/`([^`]+)`|\*\*([^*]+)\*\*|!\[([^\]]{0,200})\]\(([^)\s]{1,1000})\)|\[([^\]]{1,200})\]\(([^)\s]{1,1000})\)/g;
	let last = 0;
	let i = 0;
	for (
		let match = pattern.exec(text);
		match !== null;
		match = pattern.exec(text)
	) {
		if (match.index > last) nodes.push(text.slice(last, match.index));
		const key = `${keyPrefix}-${i++}`;
		if (match[1] !== undefined) {
			nodes.push(
				<code key={key} className={code}>
					{match[1]}
				</code>,
			);
		} else if (match[2] !== undefined) {
			nodes.push(<strong key={key}>{match[2]}</strong>);
		} else if (match[3] !== undefined) {
			const src = safeUrl(match[4], assetBase);
			nodes.push(
				src ? (
					<img
						key={key}
						className={image}
						src={src}
						alt={match[3]}
						loading="lazy"
					/>
				) : (
					match[3]
				),
			);
		} else if (match[5] !== undefined) {
			const href = safeUrl(match[6], assetBase);
			nodes.push(
				href ? (
					<a
						key={key}
						className={s.accentLink}
						href={href}
						rel="noopener noreferrer"
					>
						{match[5]}
					</a>
				) : (
					match[5]
				),
			);
		}
		last = match.index + match[0].length;
	}
	if (last < text.length) nodes.push(text.slice(last));
	return nodes;
}

/** Opening fence: a run of 3+ backticks, optionally followed by an info
 *  string (```jsx). Returns the marker length, or null for non-fence lines. */
const fenceOpen = (line: string): number | null => {
	const m = /^\s*(`{3,})/.exec(line);
	return m ? m[1].length : null;
};
/** Closing fence: a backtick run at least as long as the opener, followed
 *  only by whitespace. Shorter runs and lines with trailing text are code
 *  content, not a close — a ```` block must not end at an inner ```. */
const fenceClose = (line: string, minLen: number): boolean => {
	const m = /^\s*(`{3,})\s*$/.exec(line);
	return m !== null && m[1].length >= minLen;
};
const headingMatch = /^(#{1,4})\s+(.*)$/;
const unorderedMatch = /^\s*[-*]\s+(.*)$/;
const orderedMatch = /^\s*(\d+)[.)]\s+(.*)$/;

/** Renders the published usage document. Supports the markdown subset the
 *  catalog docs actually use — headings, paragraphs, lists, code spans,
 *  bold, links and images — and degrades unknown syntax to literal text. */
function UsageMarkdown({
	text,
	assetBase,
}: {
	text: string;
	assetBase: string;
}) {
	const blocks: ReactNode[] = [];
	const lines = text.split(/\r?\n/);
	let paragraphLines: string[] = [];
	let listItems: {
		id: number;
		ordered: boolean;
		start: number;
		text: string;
	}[] = [];
	// Fenced code is collected, not dropped: `null` means "not in a
	// fence"; an array (possibly empty) collects the fenced lines. An
	// unterminated fence still renders its content as a code block.
	// `fenceLen` is the opening marker length — only a matching-or-longer
	// bare marker closes the block.
	let fenceLines: string[] | null = null;
	let fenceLen = 0;
	let key = 0;
	let listId = 0;

	const flushParagraph = () => {
		if (paragraphLines.length === 0) return;
		blocks.push(
			<p key={key++} className={paragraph}>
				{renderInline(paragraphLines.join(" "), assetBase, `p${key}`)}
			</p>,
		);
		paragraphLines = [];
	};
	const flushList = () => {
		if (listItems.length === 0) return;
		const ordered = listItems[0].ordered;
		const items = listItems.map((item) => (
			<li key={item.id}>
				{renderInline(item.text, assetBase, `li${key}-${item.id}`)}
			</li>
		));
		blocks.push(
			ordered ? (
				<ol
					key={key++}
					className={`${list} ${listOrdered}`}
					start={listItems[0].start}
				>
					{items}
				</ol>
			) : (
				<ul key={key++} className={`${list} ${listUnordered}`}>
					{items}
				</ul>
			),
		);
		listItems = [];
	};
	const flushAll = () => {
		flushParagraph();
		flushList();
	};
	const flushFence = () => {
		if (fenceLines === null) return;
		blocks.push(
			<pre key={key++} className={codeBlock}>
				<code>{fenceLines.join("\n")}</code>
			</pre>,
		);
		fenceLines = null;
	};

	for (const line of lines) {
		if (fenceLines === null) {
			const openLen = fenceOpen(line);
			if (openLen !== null) {
				flushAll();
				fenceLines = [];
				fenceLen = openLen;
				continue;
			}
		} else {
			if (fenceClose(line, fenceLen)) {
				flushFence();
				continue;
			}
			fenceLines.push(line);
			continue;
		}
		const trimmed = line.trim();
		if (trimmed === "") {
			flushAll();
			continue;
		}
		const headingMatchResult = headingMatch.exec(trimmed);
		if (headingMatchResult) {
			flushAll();
			blocks.push(
				<p key={key++} className={heading}>
					{renderInline(headingMatchResult[2], assetBase, `h${key}`)}
				</p>,
			);
			continue;
		}
		const unordered = unorderedMatch.exec(line);
		const ordered = orderedMatch.exec(line);
		if (unordered || ordered) {
			flushParagraph();
			const isOrdered = Boolean(ordered);
			// A different list marker starts a new list — merging an
			// ordered run into an unordered one (or vice versa) would
			// render every item under the first item's type.
			if (listItems.length > 0 && listItems[0].ordered !== isOrdered) {
				flushList();
			}
			listItems.push({
				id: listId++,
				ordered: isOrdered,
				start: ordered ? Number.parseInt(ordered[1], 10) : 1,
				text: (unordered?.[1] ?? ordered?.[2] ?? "").trim(),
			});
			continue;
		}
		flushList();
		paragraphLines.push(trimmed);
	}
	flushAll();
	flushFence();
	return <div className={doc}>{blocks}</div>;
}

/**
 * Published usage notes for one catalog file (e.g. `usage.md`). Fetched
 * lazily through the server function so the catalog origin stays
 * server-side; failures degrade to a muted note — the file itself remains
 * listed and downloadable.
 */
export function EntryUsageDoc({
	contentId,
	revision,
	fileName,
}: {
	contentId: string;
	revision: number;
	fileName: string;
}) {
	const { t } = useTranslation("web");
	const [state, setState] = useState<
		| { status: "loading" }
		| { status: "ok"; text: string; assetBase: string }
		| { status: "unavailable" }
	>({ status: "loading" });

	useEffect(() => {
		let cancelled = false;
		// A transport failure (offline, aborted request) rejects the
		// server-function promise before the handler's own catch can run —
		// surface the same recoverable note instead of sticking on loading.
		void getCatalogUsageDoc({
			data: { contentId, revision, fileName },
		})
			.then((result) => {
				if (cancelled) return;
				setState(
					result.status === "ok"
						? { status: "ok", ...result.doc }
						: { status: "unavailable" },
				);
			})
			.catch(() => {
				if (cancelled) return;
				setState({ status: "unavailable" });
			});
		return () => {
			cancelled = true;
		};
	}, [contentId, revision, fileName]);

	if (state.status === "loading") return null;
	if (state.status === "unavailable") {
		return <p className={unavailable}>{t("catalog.detail.usageDocFailed")}</p>;
	}
	return <UsageMarkdown text={state.text} assetBase={state.assetBase} />;
}
