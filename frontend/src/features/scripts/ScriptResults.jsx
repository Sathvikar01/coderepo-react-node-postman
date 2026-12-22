import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { Badge, CodeBlock } from "../../shared/ui/index.js";
import { phaseSummary, scriptConsoleEntries, scriptCounts, scriptTests, testDiagnostics, testStatusTone } from "./script-results.js";

const PHASES = [
	["Pre-request script", "preRequest"],
	["Post-response script", "postResponse"],
];
const PHASE_TONES = { success: "ok", danger: "fail", warning: "warn", unknown: "neutral" };
const TEST_ICONS = { passed: CheckCircle2, failed: XCircle, error: AlertTriangle };
const TEST_LABELS = { passed: "Passed", failed: "Failed", error: "Error" };
const show = (value) => (value === null || value === undefined ? "—" : typeof value === "string" ? value : JSON.stringify(value));

function PhaseRow({ label, phase }) {
	const summary = phaseSummary(phase);
	return (
		<li className="sres__phase">
			<span className="sres__phase-name">{label}</span>
			<Badge tone={PHASE_TONES[summary.tone] ?? "neutral"}>{summary.label.replace(/ · /g, ", ")}</Badge>
			{phase?.error && (
				<p className="sres__error">
					<code className="code">{phase.error.code}</code> {phase.error.message}
				</p>
			)}
		</li>
	);
}

function TestRow({ test }) {
	const tone = testStatusTone(test.status);
	const Icon = TEST_ICONS[tone];
	const diagnostics = testDiagnostics(test);
	const hasValues = Boolean(diagnostics) && (diagnostics.expected !== null || diagnostics.actual !== null);
	return (
		<li className={`sres__test sres__test--${tone}`}>
			<Icon aria-hidden="true" className="sres__icon" size={16} strokeWidth={1.75} />
			<div className="sres__test-main">
				<p className="sres__test-name">
					<span className="sr-only">{TEST_LABELS[tone]}: </span>
					{test.name}
				</p>
				{test.message && <p className="sres__test-message">{test.message}</p>}
				{(hasValues || test.kind) && (
					<dl className="sres__values">
						{test.kind && (
							<>
								<dt>Check</dt>
								<dd>
									{test.kind}
									{test.path && <code className="code sres__path">{test.path}</code>}
								</dd>
							</>
						)}
						{hasValues && (
							<>
								<dt>Expected</dt>
								<dd>
									<code className="code">{show(diagnostics.expected)}</code>
								</dd>
								<dt>Actual</dt>
								<dd>
									<code className="code">{show(diagnostics.actual)}</code>
								</dd>
							</>
						)}
					</dl>
				)}
			</div>
		</li>
	);
}

export function ScriptResults({ results }) {
	if (!results) return <p className="sres__none">This request has no scripts or assertions.</p>;
	const counts = scriptCounts(results);
	const tests = scriptTests(results);
	const consoleEntries = scriptConsoleEntries(results);
	const consoleText = consoleEntries.map((entry) => `[${entry.phase}/${entry.level}] ${entry.message}`).join("\n");
	return (
		<div className="sres">
			<p className="sres__summary" role="status">
				<Badge tone={counts.passed ? "ok" : "neutral"}>
					<span className="num">{counts.passed}</span> passed
				</Badge>
				<Badge tone={counts.failed ? "fail" : "neutral"}>
					<span className="num">{counts.failed}</span> failed
				</Badge>
				<Badge tone={counts.errors ? "warn" : "neutral"}>
					<span className="num">{counts.errors}</span> {counts.errors === 1 ? "error" : "errors"}
				</Badge>
			</p>
			{tests.length > 0 && (
				<section className="sres__section">
					<h3 className="sres__heading">Results</h3>
					<ul className="sres__tests">
						{tests.map((test, index) => (
							<TestRow key={`${test.name}-${index}`} test={test} />
						))}
					</ul>
				</section>
			)}
			<section className="sres__section">
				<h3 className="sres__heading">Scripts</h3>
				<ul className="sres__phases">
					{PHASES.map(([label, key]) => (
						<PhaseRow key={key} label={label} phase={results[key] ?? null} />
					))}
				</ul>
			</section>
			{consoleEntries.length > 0 && (
				<CodeBlock copyText={consoleText} label={`Console (${consoleEntries.length})`} maxHeight="240px">
					{consoleText}
				</CodeBlock>
			)}
		</div>
	);
}
