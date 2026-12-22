import { Button, TextArea } from "../../shared/ui/index.js";

const VARIABLE_API = [
	"pm.variables.get(name) / set(name, value) / replaceIn(text)  // this send only",
	"pm.environment, pm.collectionVariables, pm.globals: get / set / unset / has",
	"pm.iterationData.get(name)  // a row of the data file in the runner",
];

const GUIDES = {
	preRequest: {
		label: "Pre-request script",
		hint: "Runs before each send. Use it to set variables or headers.",
		api: [
			...VARIABLE_API,
			"pm.request.headers.add({ key, value }) / upsert / remove(name) / get(name)",
			"pm.info.requestName, pm.info.iteration",
			"console.log(value, ...)",
		],
		placeholder: 'pm.variables.set("host", "api.example.test");',
		snippets: [
			{ label: "Set a variable", code: 'pm.variables.set("name", "value");' },
			{ label: "Add a header", code: 'pm.request.headers.upsert({ key: "X-Trace", value: "1" });' },
			{ label: "Set a timestamp", code: 'pm.variables.set("timestamp", String(Date.now()));' },
		],
	},
	test: {
		label: "Post-response script",
		hint: "Runs after the response arrives. Use it to check the response or to keep a value for the next request.",
		api: [
			'pm.test("name", () => { ... })',
			"pm.expect(value).to.equal / eql / include / be.a / be.above / have.property / have.lengthOf / match",
			"pm.response.to.have.status(200) / header(name) / jsonBody(path, value)",
			"pm.response.code, responseTime, headers.get(name), json(), text()",
			...VARIABLE_API,
			"console.log(value, ...)",
		],
		placeholder: 'pm.test("Status is 200", () => {\n\tpm.response.to.have.status(200);\n});',
		snippets: [
			{ label: "Status is 200", code: 'pm.test("Status is 200", () => {\n\tpm.response.to.have.status(200);\n});' },
			{ label: "Body has a field", code: 'pm.test("Body has an id", () => {\n\tpm.expect(pm.response.json()).to.have.property("id");\n});' },
			{ label: "Fast response", code: 'pm.test("Response in less than 500 ms", () => {\n\tpm.expect(pm.response.responseTime).to.be.below(500);\n});' },
			{ label: "Save a value", code: 'pm.environment.set("order_id", pm.response.json().id);' },
		],
	},
};

export function ScriptEditor({ kind, value, onChange }) {
	const guide = GUIDES[kind] ?? GUIDES.test;
	return (
		<div className="script">
			<p className="script__hint">{guide.hint}</p>
			<TextArea
				aria-label={guide.label}
				className="script__code"
				code
				placeholder={guide.placeholder}
				rows={12}
				spellCheck={false}
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
			<div aria-label="Insert a snippet" className="script__snippets" role="group">
				<span className="script__hint">Insert</span>
				{guide.snippets.map((snippet) => (
					<Button key={snippet.label} size="sm" onClick={() => onChange(value.trim() ? `${value.trimEnd()}\n\n${snippet.code}\n` : `${snippet.code}\n`)}>
						{snippet.label}
					</Button>
				))}
			</div>
			<details className="script__ref">
				<summary className="script__ref-summary">Script API</summary>
				<ul className="script__api">
					{guide.api.map((item) => (
						<li key={item}>
							<code>{item}</code>
						</li>
					))}
				</ul>
				<p className="script__hint">
					A value that a script sets in an environment, a collection or the globals stays for this session, and only you see it. Scripts have no
					access to the network, files or timers, so pm.sendRequest does not work. A failed script does not change the HTTP result.
				</p>
			</details>
		</div>
	);
}
