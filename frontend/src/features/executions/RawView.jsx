import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { IconButton } from "../../shared/ui/index.js";

const LINES_PER_PAGE = 500;
const MAX_LINE_CHARS = 2000;

function chunkLine(line) {
	if (line.length <= MAX_LINE_CHARS) return [line];
	const chunks = [];
	for (let index = 0; index < line.length; index += MAX_LINE_CHARS) chunks.push(line.slice(index, index + MAX_LINE_CHARS));
	return chunks;
}

/** Splits a line around every case-insensitive match of `needle` and marks the matches. */
function highlight(line, needle) {
	if (!needle) return line || " ";
	const lower = line.toLowerCase();
	const parts = [];
	let cursor = 0;
	let index = lower.indexOf(needle);
	if (index === -1) return line || " ";
	while (index !== -1) {
		if (index > cursor) parts.push(line.slice(cursor, index));
		parts.push(<mark key={index}>{line.slice(index, index + needle.length)}</mark>);
		cursor = index + needle.length;
		index = lower.indexOf(needle, cursor);
	}
	if (cursor < line.length) parts.push(line.slice(cursor));
	return parts;
}

/** Exact text, paged by 500 lines so very large bodies stay responsive. */
export function RawView({ search = "", text = "", wrap = true }) {
	const [page, setPage] = useState(0);
	const lines = useMemo(() => text.split(/\r?\n/).flatMap(chunkLine), [text]);
	const pages = Math.max(1, Math.ceil(lines.length / LINES_PER_PAGE));
	const current = Math.min(page, pages - 1);
	const first = current * LINES_PER_PAGE;
	const visible = lines.slice(first, first + LINES_PER_PAGE);
	const needle = search.trim().toLowerCase();
	const matches = useMemo(() => (needle ? lines.filter((line) => line.toLowerCase().includes(needle)).length : 0), [lines, needle]);
	return (
		<div className="rawview">
			{needle && (
				<p aria-live="polite" className="rawview__matches" role="status">
					{matches === 0
						? `No lines match “${search.trim()}”.`
						: `${matches} matching ${matches === 1 ? "line" : "lines"} for “${search.trim()}”.`}
				</p>
			)}
			<pre className={`rawview__pre${wrap ? " rawview__pre--wrap" : ""}`} tabIndex={0}>
				{visible.map((line, index) => (
					<div className="rawview__line" key={`${current}-${index}`}>
						<span aria-hidden="true" className="rawview__number num">
							{first + index + 1}
						</span>
						<span className="rawview__text">{highlight(line, needle)}</span>
					</div>
				))}
			</pre>
			{pages > 1 && (
				<div className="rawview__pager">
					<IconButton disabled={current === 0} icon={ChevronLeft} label="Previous lines" size="sm" onClick={() => setPage(current - 1)} />
					<span className="num">
						Lines {first + 1}–{Math.min(lines.length, first + LINES_PER_PAGE)} of {lines.length}
					</span>
					<IconButton
						disabled={current >= pages - 1}
						icon={ChevronRight}
						label="Next lines"
						size="sm"
						onClick={() => setPage(current + 1)}
					/>
				</div>
			)}
		</div>
	);
}
