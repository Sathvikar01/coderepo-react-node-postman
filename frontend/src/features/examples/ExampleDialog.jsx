import { useEffect, useRef, useState } from "react";
import {
	Button,
	Checkbox,
	Dialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	Field,
	Notice,
	Select,
	StatusCode,
	TextArea,
	TextInput,
} from "../../shared/ui/index.js";
import { formatBytes } from "../../shared/utils/format.js";
import { KeyValueEditor } from "../requests/KeyValueEditor.jsx";
import {
	exampleMethods,
	cleanMatch,
	cleanResponse,
	exampleDraft,
	fromResponseInput,
	manualInput,
	proposeExampleName,
	responsePayloadFrom,
	selectableRequestRows,
	updateInput,
} from "./example-draft.js";
import { exampleApi } from "./example.api.js";

function ResponseSummary({ result }) {
	const payload = responsePayloadFrom(result);
	if (!payload)
		return (
			<Notice tone="warn" title="No response to save">
				Send this request first, then save its response as an example.
			</Notice>
		);
	const bytes = new TextEncoder().encode(payload.body.value ?? "").length;
	return (
		<dl className="facts">
			<dt>Status</dt>
			<dd>
				<StatusCode status={payload.status} text={payload.statusText} />
			</dd>
			<dt>Content type</dt>
			<dd className="exdialog__mono">{payload.contentType || "None"}</dd>
			<dt>Headers</dt>
			<dd className="num">{payload.headers.length}</dd>
			<dt>Body</dt>
			<dd>
				<span className="num">{formatBytes(bytes)}</span>
				{payload.body.encoding === "base64" && <span className="exdialog__faint"> (binary)</span>}
				{payload.body.truncated && <span className="exdialog__faint"> Truncated when saved.</span>}
			</dd>
		</dl>
	);
}

function RuleSelection({ legend, noun, rows, selected, onToggle }) {
	return (
		<fieldset className="exdialog__fieldset">
			<legend className="exdialog__legend">{legend}</legend>
			{rows.length === 0 ? (
				<p className="exdialog__hint">This request has no enabled {noun}.</p>
			) : (
				<div className="exdialog__checks">
					{rows.map((row) => (
						<Checkbox
							checked={selected.includes(row.id)}
							key={row.id}
							label={
								<span className="exdialog__mono">
									{row.key}
									{row.value ? `: ${row.value}` : ""}
								</span>
							}
							onChange={() => onToggle(row.id)}
						/>
					))}
				</div>
			)}
		</fieldset>
	);
}

export function ExampleDialog({
	busy = false,
	collectionId = null,
	environmentId = null,
	error = "",
	example = null,
	mode,
	onCancel,
	onSubmit,
	request = null,
	result = null,
}) {
	const editing = mode === "edit";
	const fromResponse = mode === "from-response";
	const initial = exampleDraft(example);
	const status = result?.response?.status;
	const [name, setName] = useState(fromResponse ? proposeExampleName(request?.name, status) : initial.name);
	const nameEdited = useRef(false);

	// Names are unique. When the first proposal is taken, propose the next free one, but never replace typed text.
	useEffect(() => {
		if (!fromResponse) return undefined;
		let live = true;
		exampleApi
			.list()
			.then((examples) => {
				if (live && !nameEdited.current) setName(proposeExampleName(request?.name, status, examples.map((item) => item.name)));
			})
			.catch(() => {});
		return () => {
			live = false;
		};
	}, [fromResponse, request?.name, status]);
	const [match, setMatch] = useState(() => (fromResponse ? { method: request?.method ?? "GET", path: "", query: [], headers: [] } : initial.match));
	const [response, setResponse] = useState(() => initial.response);
	const selectable = selectableRequestRows(request);
	const [selectedQuery, setSelectedQuery] = useState(() => selectable.query.map((row) => row.id));
	const [selectedHeaders, setSelectedHeaders] = useState(() => selectable.headers.map((row) => row.id));
	const [bodyText, setBodyText] = useState(() => (fromResponse ? (responsePayloadFrom(result)?.body.value ?? "") : initial.response.body.value));
	const [bodyEncoding, setBodyEncoding] = useState(() => (fromResponse ? (responsePayloadFrom(result)?.body.encoding ?? "utf8") : initial.response.body.encoding));
	const [bodyMediaType, setBodyMediaType] = useState(() => (fromResponse ? (responsePayloadFrom(result)?.body.mediaType ?? "") : initial.response.body.mediaType));

	const toggle = (list, setList) => (id) => setList(list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);
	const canSubmit = !busy && Boolean(name.trim()) && (!fromResponse || Boolean(responsePayloadFrom(result)));

	const submit = () => {
		if (fromResponse) {
			onSubmit(
				fromResponseInput({
					name: name.trim(),
					request,
					result,
					environmentId,
					source: { collectionId },
					selectQueryIds: selectedQuery,
					selectHeaderIds: selectedHeaders,
				}),
			);
			return;
		}
		const payload = {
			name: name.trim(),
			match: cleanMatch(match),
			response: cleanResponse({
				...response,
				body: { encoding: bodyEncoding, value: bodyText, mediaType: bodyMediaType, truncated: false, omittedReason: null },
			}),
		};
		onSubmit(editing ? updateInput(payload) : manualInput(payload));
	};

	const title = editing ? "Edit example" : fromResponse ? "Save as example" : "New example";
	const description = fromResponse
		? "Copy this response into a saved example. Mock send can then answer with it."
		: "Mock send answers with this response when a request matches the rules.";

	return (
		<Dialog size="lg" onClose={() => !busy && onCancel()}>
			<form
				className="exdialog"
				onSubmit={(event) => {
					event.preventDefault();
					if (canSubmit) submit();
				}}
			>
				<DialogHeader description={description} title={title} />
				<DialogBody>
					<div className="exdialog__stack">
						<Field label="Name">
							<TextInput
								data-autofocus
								maxLength={80}
								placeholder="Orders, paid"
								value={name}
								onChange={(event) => {
									nameEdited.current = true;
									setName(event.target.value);
								}}
							/>
						</Field>

						{fromResponse ? (
							<>
								<section className="exdialog__section">
									<h3 className="section-title">Response</h3>
									<ResponseSummary result={result} />
								</section>
								<section className="exdialog__section">
									<h3 className="section-title">Match rules</h3>
									<p className="exdialog__hint">
										Selected rows become the mock match rules. Credential headers are never used as rules. The response is copied
										from this send; the execution receipt stays unchanged.
									</p>
									<RuleSelection
										legend="Query parameters"
										noun="query parameters"
										rows={selectable.query}
										selected={selectedQuery}
										onToggle={toggle(selectedQuery, setSelectedQuery)}
									/>
									<RuleSelection
										legend="Headers"
										noun="headers"
										rows={selectable.headers}
										selected={selectedHeaders}
										onToggle={toggle(selectedHeaders, setSelectedHeaders)}
									/>
								</section>
							</>
						) : (
							<>
								<section className="exdialog__section">
									<h3 className="section-title">Match rules</h3>
									<p className="exdialog__hint">
										Mock send matches the request method, the path and the rows below. Credential headers are rejected as match
										rules.
									</p>
									<div className="exdialog__grid exdialog__grid--route">
										<Field label="Method">
											<Select value={match.method} onChange={(event) => setMatch({ ...match, method: event.target.value })}>
												{exampleMethods(match.method).map((method) => (
													<option key={method} value={method}>
														{method}
													</option>
												))}
											</Select>
										</Field>
										<Field label="Path">
											<TextInput code placeholder="/orders" value={match.path} onChange={(event) => setMatch({ ...match, path: event.target.value })} />
										</Field>
									</div>
									<KeyValueEditor
										keyPlaceholder="Parameter"
										label="Match query parameters"
										rows={match.query}
										onChange={(rows) => setMatch({ ...match, query: rows })}
									/>
									<KeyValueEditor
										keyPlaceholder="Header"
										label="Match headers"
										rows={match.headers}
										onChange={(rows) => setMatch({ ...match, headers: rows })}
									/>
								</section>

								<section className="exdialog__section">
									<h3 className="section-title">Response</h3>
									<div className="exdialog__grid exdialog__grid--status">
										<Field label="Status">
											<TextInput
												className="num"
												inputMode="numeric"
												max={599}
												min={100}
												type="number"
												value={response.status}
												onChange={(event) => setResponse({ ...response, status: event.target.value })}
											/>
										</Field>
										<Field label="Status text" optional>
											<TextInput
												maxLength={120}
												placeholder="OK"
												value={response.statusText}
												onChange={(event) => setResponse({ ...response, statusText: event.target.value })}
											/>
										</Field>
										<Field label="Content type" optional>
											<TextInput
												code
												placeholder="application/json"
												value={response.contentType}
												onChange={(event) => setResponse({ ...response, contentType: event.target.value })}
											/>
										</Field>
									</div>
									<KeyValueEditor
										keyPlaceholder="Header"
										label="Response headers"
										rows={response.headers}
										onChange={(rows) => setResponse({ ...response, headers: rows })}
									/>
									<div className="exdialog__grid exdialog__grid--body">
										<Field label="Body encoding">
											<Select
												options={[
													{ value: "utf8", label: "Text" },
													{ value: "base64", label: "Base64 (binary)" },
												]}
												value={bodyEncoding}
												onChange={(event) => setBodyEncoding(event.target.value)}
											/>
										</Field>
										<Field label="Body media type" optional>
											<TextInput code placeholder="application/json" value={bodyMediaType} onChange={(event) => setBodyMediaType(event.target.value)} />
										</Field>
									</div>
									<Field label="Response body" optional>
										<TextArea
											code
											placeholder={bodyEncoding === "base64" ? "AAECAw==" : '{"orders":[]}'}
											rows={8}
											value={bodyText}
											onChange={(event) => setBodyText(event.target.value)}
										/>
									</Field>
								</section>
							</>
						)}

						{error && (
							<Notice title="The example was not saved" tone="fail">
								{error}
							</Notice>
						)}
					</div>
				</DialogBody>
				<DialogFooter>
					<Button disabled={busy} onClick={onCancel}>
						Cancel
					</Button>
					<Button disabled={!canSubmit} pending={busy} type="submit" variant="primary">
						{editing ? "Save changes" : "Save example"}
					</Button>
				</DialogFooter>
			</form>
		</Dialog>
	);
}
