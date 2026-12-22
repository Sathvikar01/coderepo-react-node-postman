import { Button, Notice } from "../../shared/ui/index.js";
import { missingVariablesGuide } from "./missing-variables.js";
import { useVariables } from "./VariableInput.jsx";

/** Replaces the plain error of a send that had variables with no value. One click fixes the common case. */
export function MissingVariables({ activeEnvironmentId, className, environments, names, onManage, onSend, onUse }) {
	const { scope } = useVariables();
	const guide = missingVariablesGuide({ names, scope, environments, activeEnvironmentId });
	return (
		<Notice
			action={
				guide.step === "send" ? (
					<Button size="sm" variant="primary" onClick={onSend}>
						Send again
					</Button>
				) : guide.choices.length > 0 ? (
					guide.choices.map((choice) => (
						<Button key={choice.id} size="sm" onClick={() => onUse(choice.id)}>
							Use {choice.name}
						</Button>
					))
				) : (
					<Button size="sm" onClick={onManage}>
						{guide.step === "choose" ? "Choose an environment" : "Open variables"}
					</Button>
				)
			}
			className={`notice--fix ${className ?? ""}`}
			title={guide.step === "send" ? "Ready to send" : "Request not sent"}
			tone={guide.step === "send" ? "ok" : "warn"}
		>
			{guide.text}
		</Notice>
	);
}
