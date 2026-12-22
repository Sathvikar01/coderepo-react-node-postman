import { useId, useState } from "react";
import { Plus, ShieldCheck, Trash2 } from "lucide-react";
import {
	Button,
	Dialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	IconButton,
	Notice,
	Spinner,
	Switch,
	TextInput,
} from "../../shared/ui/index.js";
import { hostPayload, validateHostInput } from "./local-runtime.js";

export function LocalRuntimeDialog({ busy = false, error = "", localRuntime, onClose, onSave }) {
	const [draft, setDraft] = useState("");
	const [inputError, setInputError] = useState("");
	const inputId = `lr-host-${useId().replaceAll(":", "")}`;
	const targets = localRuntime.targets ?? [];
	const persist = ({ enabled = localRuntime.enabled, targets: nextTargets = hostPayload(targets) }) => onSave({ enabled, targets: nextTargets });

	const addHost = () => {
		const result = validateHostInput(draft, targets.map((target) => target.host));
		if (!result.ok) {
			setInputError(result.error);
			return;
		}
		setInputError("");
		setDraft("");
		persist({ targets: [...hostPayload(targets), { host: result.host }] });
	};

	return (
		<Dialog className="lr" size="md" onClose={onClose}>
			<DialogHeader
				description="Send requests from this server to hosts on your machine or private network."
				icon={ShieldCheck}
				title="Local Runtime"
			/>
			<DialogBody>
				<div className="lr__body">
					<Switch
						checked={localRuntime.enabled}
						description={localRuntime.enabled ? "On. Requests to approved hosts use local access." : "Off. All private targets are blocked."}
						disabled={busy}
						label="Allow local access"
						onChange={(next) => persist({ enabled: next })}
					/>

					<section aria-labelledby={`${inputId}-rules`} className="lr__section">
						<h3 className="lr__heading" id={`${inputId}-rules`}>
							What this allows
						</h3>
						<ul className="lr__rules">
							<li>Only the exact loopback and private LAN hosts on the list below. No wildcards, ranges or ports.</li>
							<li>Cloud metadata endpoints and every other private target stay blocked.</li>
							<li>Each local request is marked as local access in the response and in History.</li>
						</ul>
					</section>

					<section aria-labelledby={`${inputId}-hosts`} className="lr__section">
						<h3 className="lr__heading" id={`${inputId}-hosts`}>
							Approved hosts
						</h3>
						<label className="field__label" htmlFor={inputId}>
							Host to approve
						</label>
						<div className="lr__add">
							<TextInput
								aria-describedby={inputError ? `${inputId}-error` : undefined}
								aria-invalid={inputError ? true : undefined}
								autoComplete="off"
								code
								id={inputId}
								placeholder="dev.lan, 127.0.0.1 or ::1"
								spellCheck={false}
								value={draft}
								onChange={(event) => {
									setDraft(event.target.value);
									setInputError("");
								}}
								onKeyDown={(event) => {
									if (event.key === "Enter") {
										event.preventDefault();
										addHost();
									}
								}}
							/>
							<Button disabled={busy || !draft.trim()} icon={Plus} onClick={addHost}>
								Approve host
							</Button>
						</div>
						{inputError && (
							<p className="field__error" id={`${inputId}-error`} role="alert">
								{inputError}
							</p>
						)}
						{targets.length === 0 ? (
							<p className="lr__empty">No approved hosts yet. Local Runtime stays inactive until you add one.</p>
						) : (
							<ul className="lr__hosts">
								{targets.map((target) => (
									<li className="lr__host" key={target.id ?? target.host}>
										<code className="lr__host-name">{target.host}</code>
										<IconButton
											disabled={busy}
											icon={Trash2}
											label={`Remove ${target.host}`}
											size="sm"
											onClick={() => persist({ targets: hostPayload(targets.filter((item) => item !== target)) })}
										/>
									</li>
								))}
							</ul>
						)}
					</section>

					{localRuntime.enabled && targets.length > 0 && (
						<Notice tone="warn">Requests to approved hosts are sent from this server. Approve only hosts you trust.</Notice>
					)}
					{error && <Notice tone="fail">{error}</Notice>}
				</div>
			</DialogBody>
			<DialogFooter
				start={
					busy ? (
						<span className="lr__saving" role="status">
							<Spinner size={14} /> Saving…
						</span>
					) : null
				}
			>
				<Button disabled={busy} variant="primary" onClick={onClose}>
					Done
				</Button>
			</DialogFooter>
		</Dialog>
	);
}
