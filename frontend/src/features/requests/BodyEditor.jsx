import { useEffect, useState } from "react";
import { Button, Field, SegmentedControl, TextArea, TextInput } from "../../shared/ui/index.js";
import { fileApi } from "../files/file.api.js";
import { FilePicker } from "../files/FilePicker.jsx";
import { KeyValueEditor } from "./KeyValueEditor.jsx";
import { BODY_MODES, bodyFiles, NO_BODY_METHODS, switchBody } from "./request-model.js";

function jsonProblem(text, { object = false } = {}) {
	if (!text.trim() || text.includes("{{")) return null;
	try {
		const value = JSON.parse(text);
		if (object && (value === null || typeof value !== "object" || Array.isArray(value))) return 'Variables must be a JSON object, such as {"id": 1}.';
		return null;
	} catch (error) {
		return error.message;
	}
}

const canFormat = (text) => Boolean(text.trim()) && !text.includes("{{") && !jsonProblem(text);
const formatJson = (text) => JSON.stringify(JSON.parse(text), null, 2);

/** Ids of files that the server no longer has. */
function useMissingFiles(body) {
	const [missing, setMissing] = useState([]);
	const ids = [...new Set(bodyFiles(body).map((file) => file.fileId))].sort().join(",");
	useEffect(() => {
		if (!ids) return setMissing([]);
		let active = true;
		fileApi
			.missing(ids.split(","))
			.then((list) => active && setMissing(list))
			.catch(() => {});
		return () => {
			active = false;
		};
	}, [ids]);
	return missing;
}

function GraphqlFields({ body, update }) {
	const variables = body.variables ?? "";
	const problem = jsonProblem(variables, { object: true });
	return (
		<>
			<Field label="Query">
				<TextArea
					className="rb__code"
					code
					placeholder={"query Orders($status: String) {\n  orders(status: $status) { id total }\n}"}
					rows={9}
					spellCheck={false}
					value={body.query ?? ""}
					onChange={(event) => update({ query: event.target.value })}
				/>
			</Field>
			<Field error={problem} hint="JSON. Tracer variables such as {{order_id}} also work here." label="Variables" optional>
				<TextArea
					className="rb__code rb__code--short"
					code
					placeholder={'{ "status": "paid" }'}
					rows={4}
					spellCheck={false}
					value={variables}
					onChange={(event) => update({ variables: event.target.value })}
				/>
			</Field>
			<Field hint="Needed only when the query holds more than one operation." label="Operation name" optional>
				<TextInput code spellCheck={false} value={body.operationName ?? ""} onChange={(event) => update({ operationName: event.target.value })} />
			</Field>
		</>
	);
}

export function BodyEditor({ body, method, onRequestChange }) {
	const missing = useMissingFiles(body);
	const onChange = (next) => onRequestChange({ body: next });
	if (NO_BODY_METHODS.includes(method))
		return (
			<div className="rb__blank">
				<p className="rb__hint">{method} requests do not send a body.</p>
				<Button size="sm" onClick={() => onRequestChange({ method: "POST", body: switchBody(body, "json") })}>
					Change to POST with a JSON body
				</Button>
			</div>
		);
	const update = (patch) => onChange({ ...body, ...patch });
	const text = body.text ?? "";
	const problem = body.mode === "json" ? jsonProblem(text) : null;
	const formatField = { json: "text", graphql: "variables" }[body.mode];
	const formattable = formatField && canFormat(body[formatField] ?? "");

	return (
		<div className={body.mode === "json" || body.mode === "text" || body.mode === "graphql" ? "rb__form rb__form--wide" : "rb__form"}>
			<div className="rb__toolbar">
				<SegmentedControl className="rb__modes" label="Body type" options={BODY_MODES} size="sm" value={body.mode} onChange={(mode) => onChange(switchBody(body, mode))} />
				{formattable && (
					<Button size="sm" variant="ghost" onClick={() => update({ [formatField]: formatJson(body[formatField]) })}>
						{body.mode === "graphql" ? "Format variables" : "Format JSON"}
					</Button>
				)}
			</div>
			{body.mode === "none" && <p className="rb__hint">This request has no body. Choose a type to add one.</p>}
			{(body.mode === "json" || body.mode === "text") && (
				<TextArea
					aria-label={body.mode === "json" ? "JSON body" : "Text body"}
					className="rb__code"
					code
					rows={12}
					spellCheck={false}
					value={text}
					onChange={(event) => update({ text: event.target.value })}
				/>
			)}
			{body.mode === "json" && (
				<p className={problem ? "rb__hint rb__hint--warn" : "rb__hint"} role={problem ? "status" : undefined}>
					{problem
						? `Not valid JSON yet: ${problem}`
						: "Variables are inserted as written, then the JSON is checked. Escape quotes and line breaks in string values yourself."}
				</p>
			)}
			{body.mode === "text" && (
				<Field label="Content type">
					<TextInput code spellCheck={false} value={body.contentType ?? "text/plain"} onChange={(event) => update({ contentType: event.target.value })} />
				</Field>
			)}
			{(body.mode === "urlencoded" || body.mode === "formdata") && (
				<KeyValueEditor
					files={body.mode === "formdata"}
					keyPlaceholder="Field"
					label="Form fields"
					missingFiles={missing}
					rows={body.rows ?? []}
					onChange={(rows) => update({ rows })}
				/>
			)}
			{body.mode === "graphql" && <GraphqlFields body={body} update={update} />}
			{body.mode === "binary" && (
				<>
					<FilePicker file={body.file} label="Body file" large missing={missing.includes(body.file?.fileId)} onChange={(file) => update({ file })} />
					<p className="rb__hint">The file is the whole body. Its type becomes the Content-Type header, unless you set one.</p>
				</>
			)}
		</div>
	);
}
