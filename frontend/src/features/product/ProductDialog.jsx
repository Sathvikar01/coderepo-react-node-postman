import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { useRovingTabs } from "../../shared/hooks/useRovingTabs.js";
import { DialogBody, DialogHeader, FullscreenView } from "../../shared/ui/index.js";
import {
	CONCEPTS,
	CORE_STORY_FLOW,
	DATA_CATEGORIES,
	DATA_MINIMIZATION,
	DATA_NOTE,
	INVESTIGATE_INTRO,
	INVESTIGATION_WORKFLOW,
	PRODUCT_MODEL,
	PRODUCT_ONE_LINER,
	PRODUCT_SURFACES,
	PRODUCT_TAGLINE,
	QUICK_START,
	SECURITY_FACTS,
	SECURITY_NOTE,
	USAGE_NOTE,
	USAGE_TERMS,
	VERIFICATION_WORKFLOW,
	VERIFY_INTRO,
} from "./product-content.js";
import { WorkflowProgression } from "./WorkflowProgression.jsx";

// The product guide: Getting Started, About, Security & Safety, Data Handling
// and Responsible Use, in one full-screen reader.
//
// Presentation only. The copy describes behavior the repository implements and
// claims no certification, audit or compliance status. Nothing here renders the
// state of the user's workspace: anything that looks like a state is a concept
// explanation. Opening the guide changes no workspace state.

const VERIFICATION_FLOW_TEXT = VERIFICATION_WORKFLOW.map((step) => step.label).join(" → ");

function Section({ title = null, children }) {
	return (
		<section className="product__section">
			{title && <h3 className="product__h3">{title}</h3>}
			{children}
		</section>
	);
}

/** Label and explanation pairs, divided by hairlines. */
function TermList({ items }) {
	return (
		<dl className="product__terms">
			{items.map((item) => (
				<div className="product__term" key={item.id}>
					<dt>{item.label}</dt>
					<dd>{item.body}</dd>
				</div>
			))}
		</dl>
	);
}

function ModelList() {
	return (
		<dl className="product__terms">
			{PRODUCT_MODEL.map((part) => (
				<div className="product__term" key={part.id}>
					<dt>{part.label}</dt>
					<dd>
						<p>{part.summary}</p>
						<p className="product__muted">{part.detail}</p>
						<p className="product__where">Where: {part.surfaces.join(", ")}</p>
					</dd>
				</div>
			))}
		</dl>
	);
}

function Flow({ children }) {
	return <p className="product__flow">{children}</p>;
}

function HelpSurface({ onSelect }) {
	return (
		<>
			<Section>
				<p className="product__lead">
					{PRODUCT_TAGLINE}. {PRODUCT_ONE_LINER}
				</p>
				<p className="product__muted">Use this guide as a map. Each step opens a surface that already exists in the workspace.</p>
			</Section>

			<Section title="Quick start">
				<ol className="product__quickstart">
					{QUICK_START.map((step, index) => (
						<li className="product__quickstep" key={step.id}>
							<span aria-hidden="true" className="product__quickstep-index num">
								{index + 1}
							</span>
							<div>
								<h4 className="product__h4">{step.title}</h4>
								<p>{step.body}</p>
							</div>
						</li>
					))}
				</ol>
			</Section>

			<Section title="What Tracer adds">
				<ModelList />
			</Section>

			<Section title="Investigate a failure">
				<Flow>{INVESTIGATE_INTRO.flow}</Flow>
				<WorkflowProgression label="Investigation workflow" workflow={INVESTIGATION_WORKFLOW} />
				<p className="product__muted">{INVESTIGATE_INTRO.body}</p>
			</Section>

			<Section title="Verify a change">
				<Flow>{VERIFY_INTRO.flow}</Flow>
				<WorkflowProgression label="Verification workflow" workflow={VERIFICATION_WORKFLOW} />
				<p className="product__muted">{VERIFY_INTRO.body}</p>
			</Section>

			<Section title="Key concepts">
				<TermList items={Object.entries(CONCEPTS).map(([key, entry]) => ({ id: key, label: entry.label, body: entry.long }))} />
			</Section>

			<Section title="Read next">
				<ul className="product__next">
					{PRODUCT_SURFACES.filter((surface) => surface.id !== "help").map((surface) => (
						<li key={surface.id}>
							<button className="product__link" type="button" onClick={() => onSelect(surface.id)}>
								{surface.label}
							</button>
						</li>
					))}
				</ul>
			</Section>
		</>
	);
}

function AboutSurface() {
	return (
		<>
			<Section>
				<p className="product__lead">{PRODUCT_TAGLINE}.</p>
				<p>{PRODUCT_ONE_LINER}</p>
			</Section>

			<Section title="Core workflow">
				<Flow>{CORE_STORY_FLOW}</Flow>
				<ModelList />
			</Section>

			<Section title="Signature verification workflow">
				<Flow>{VERIFICATION_FLOW_TEXT}</Flow>
				<WorkflowProgression label="Verification workflow" workflow={VERIFICATION_WORKFLOW} />
			</Section>

			<Section title="Why snapshots exist">
				<p>{CONCEPTS.snapshot.long}</p>
			</Section>

			<Section title="What Verification Proof means">
				<p>{CONCEPTS.proof.long}</p>
				<p>{CONCEPTS.stale.long}</p>
			</Section>

			<Section title="Execution and verification">
				<dl className="product__terms">
					<div className="product__term">
						<dt>Execution</dt>
						<dd>
							Sending a request through the normal pipeline. It answers “what did this endpoint return just now?” and records a redacted history
							entry and passport.
						</dd>
					</div>
					<div className="product__term">
						<dt>Verification</dt>
						<dd>
							Combining snapshot identity, environment drift, rehearsal outcome and contract compatibility into a keyed, tamper-evident record. It
							answers “can I treat this exact state as known-good?” and never claims more than the evidence it cites.
						</dd>
					</div>
				</dl>
			</Section>
		</>
	);
}

function SecuritySurface() {
	return (
		<>
			<Section>
				<p className="product__lead">How Tracer runs requests, and what it does to keep a send bounded, secret-safe and profile-scoped.</p>
			</Section>
			<Section title="Safeguards">
				<TermList items={SECURITY_FACTS.map((fact) => ({ id: fact.id, label: fact.title, body: fact.body }))} />
			</Section>
			<Section>
				<p className="product__note">{SECURITY_NOTE}</p>
			</Section>
		</>
	);
}

function DataSurface() {
	return (
		<>
			<Section>
				<p className="product__lead">What Tracer stores, and what it leaves out on purpose.</p>
			</Section>
			<Section title="Stored categories">
				<TermList items={DATA_CATEGORIES} />
			</Section>
			<Section title="Minimization in practice">
				<ul className="product__checks">
					{DATA_MINIMIZATION.map((item) => (
						<li key={item}>
							<Check aria-hidden="true" className="product__check" size={14} strokeWidth={1.75} />
							<span>{item}</span>
						</li>
					))}
				</ul>
			</Section>
			<Section>
				<p className="product__note">{DATA_NOTE}</p>
			</Section>
		</>
	);
}

function UsageSurface() {
	return (
		<>
			<Section>
				<p className="product__lead">Tracer sends real HTTP requests. These are the practical rules for using it.</p>
			</Section>
			<Section title="Rules">
				<TermList items={USAGE_TERMS.map((term) => ({ id: term.id, label: term.title, body: term.body }))} />
			</Section>
			<Section>
				<p className="product__note">{USAGE_NOTE}</p>
			</Section>
		</>
	);
}

const SURFACE_BODY = {
	help: HelpSurface,
	about: AboutSurface,
	security: SecuritySurface,
	data: DataSurface,
	usage: UsageSurface,
};

const SURFACE_TITLE = {
	help: "Getting Started",
	about: "About Tracer",
	security: "Security & Safety",
	data: "Data Handling",
	usage: "Responsible Use",
};

// `initialSurface` lets the Help menu open one section directly. The section
// nav is a vertical tablist; this component owns its roving-tab keyboard
// contract instead of taking it as a prop.
export function ProductDialog({ initialSurface = "help", onClose }) {
	const [surface, setSurface] = useState(SURFACE_BODY[initialSurface] ? initialSurface : "help");
	const tabs = useRovingTabs({ orientation: "vertical" });
	const Body = SURFACE_BODY[surface];
	const title = SURFACE_TITLE[surface];
	const tabId = (id) => `product-tab-${id}`;
	const readingRef = useRef(null);

	// A new section starts at its top, not at the scroll position of the last one.
	useEffect(() => {
		readingRef.current?.closest(".overlay__body")?.scrollTo?.(0, 0);
	}, [surface]);

	return (
		<FullscreenView className="product" label={`Tracer — ${title}`} onClose={onClose}>
			<DialogHeader description="Product guide" title={title} />
			<DialogBody className="product__body" flush>
				<div className="product__layout">
					<nav aria-label="Guide" className="product__nav">
						<div
							aria-label="Product guide sections"
							aria-orientation="vertical"
							className="product__tabs"
							ref={tabs.listRef}
							role="tablist"
							onKeyDown={tabs.onKeyDown}
						>
							{PRODUCT_SURFACES.map((item) => {
								const selected = item.id === surface;
								return (
									<button
										aria-selected={selected}
										aria-controls="product-panel"
										className="product__tab"
										data-autofocus={selected ? true : undefined}
										id={tabId(item.id)}
										key={item.id}
										role="tab"
										tabIndex={selected ? 0 : -1}
										type="button"
										onClick={() => setSurface(item.id)}
									>
										{item.label}
									</button>
								);
							})}
						</div>
					</nav>
					<article aria-labelledby={tabId(surface)} className="product__reading" id="product-panel" ref={readingRef} role="tabpanel" tabIndex={0}>
						<Body onSelect={setSurface} />
					</article>
				</div>
			</DialogBody>
		</FullscreenView>
	);
}
