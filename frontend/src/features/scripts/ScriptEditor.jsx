import { TextArea } from "../../shared/ui/index.js";

const GUIDES = {
	preRequest: {
		label: "Pre-request script",
		hint: "Runs before the request is compiled. It can change request headers and variables only. The request still goes through the normal target policy and transport checks.",
		api: [
			"pm.variables.get(name) / set(name, value) / unset(name)",
			"pm.environment.get(name), pm.collection.get(name)  // read-only",
			"pm.request.headers.add({ name, value }) / upsert / remove(name) / get(name) / all()",
			"pm.console.log(value, ...)",
		],
		snippet: 'pm.variables.set("host", "api.example.test");\npm.request.headers.add("X-Trace", "1");',
	},
	test: {
		label: "Post-response script",
		hint: "Runs after the response arrives. It can read the response but cannot change the sent request or the stored result.",
		api: [
			'pm.test("name", function () { ... })',
			"pm.expect(value).toBe / toEqual / toBeTruthy / toContain / toMatch / toHaveProperty",
			"pm.response.code, pm.response.headers.get(name), pm.response.json(), pm.response.text()",
			"pm.console.log(value, ...)",
		],
		snippet: 'pm.test("status is 200", function () {\n\tpm.expect(pm.response.code).toBe(200);\n});',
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
				placeholder={guide.snippet}
				rows={12}
				spellCheck={false}
				value={value}
				onChange={(event) => onChange(event.target.value)}
			/>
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
					Scripts run synchronously in a sandbox: no network, files, processes, timers, imports or prototype access. A script
					that fails or times out is reported apart from the HTTP result.
				</p>
			</details>
		</div>
	);
}
