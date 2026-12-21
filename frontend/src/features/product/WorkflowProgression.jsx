import { Check } from "lucide-react";
import { workflowStepIndex } from "./product-content.js";

// Where the user is in a workflow, shown as a real ordered sequence.
//
// This is a discoverability aid, not a wizard and not a control. It never gates
// navigation and never asserts a verification state: the backend stays
// authoritative for every state shown elsewhere. `currentStep` is the id of the
// step the user is viewing; an unknown id marks no step rather than guessing.
// `compact` drops the hint line where space is tight.
export function WorkflowProgression({ workflow, currentStep = null, label = "Workflow", compact = false }) {
	if (!workflow || workflow.length === 0) return null;
	const currentIndex = currentStep ? workflowStepIndex(workflow, currentStep) : -1;
	const current = currentIndex >= 0 ? workflow[currentIndex] : null;
	return (
		<section aria-label={label} className={compact ? "product-steps product-steps--compact" : "product-steps"}>
			<ol className="product-steps__list">
				{workflow.map((step, index) => {
					const isCurrent = currentIndex === index;
					const isDone = currentIndex >= 0 && index < currentIndex;
					const state = isCurrent ? "current" : isDone ? "done" : "next";
					return (
						<li aria-current={isCurrent ? "step" : undefined} className="product-steps__item" data-state={state} key={step.id}>
							<span aria-hidden="true" className="product-steps__node">
								{isDone ? <Check size={10} strokeWidth={2.5} /> : <span className="num">{index + 1}</span>}
							</span>
							<span className="product-steps__label">{step.label}</span>
						</li>
					);
				})}
			</ol>
			{current && !compact && (
				<p className="product-steps__hint">
					<span className="product-steps__hint-step">{current.label}.</span> {current.hint}
				</p>
			)}
		</section>
	);
}
