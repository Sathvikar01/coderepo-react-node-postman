import { Plus, X } from "lucide-react";
import { Button, IconButton, Select, TextInput } from "../../shared/ui/index.js";
import {
	ASSERTION_LIMIT,
	ASSERTION_OPERATORS,
	ASSERTION_TARGETS,
	ASSERTION_VALUE_TYPES,
	describeAssertion,
	newAssertion,
	operatorDefaults,
	targetDefaults,
} from "./assertions.js";

const usesPath = (target) => target === "header" || target === "json";
const usesExpected = (assertion) => {
	if (assertion.target === "status") return assertion.operator === "equals";
	if (assertion.target === "header") return assertion.operator !== "exists";
	if (assertion.target === "json") return assertion.operator === "equals";
	return true;
};
const expectedLabel = (target) => (target === "status" ? "Status code" : target === "header" ? "Header value" : "Expected value");
const lower = (options = []) => options.map((option) => ({ ...option, label: option.label.toLowerCase() }));
const VALUE_TYPES = lower(ASSERTION_VALUE_TYPES);

/** One row per check, laid out to read like a sentence: "Status equals 200". */
function AssertionRow({ assertion, index, onUpdate, onRemove }) {
	const n = index + 1;
	const rangeMode = assertion.target === "status" && assertion.operator === "range";
	const enabled = assertion.enabled !== false;
	return (
		<li className={enabled ? "asrt__row" : "asrt__row asrt__row--off"}>
			<input
				aria-label={`Include assertion ${n}`}
				checked={enabled}
				className="check__box asrt__check"
				type="checkbox"
				onChange={(event) => onUpdate({ enabled: event.target.checked })}
			/>
			<div className="asrt__main">
				<div className="asrt__sentence">
					<Select
						aria-label={`Assertion ${n} target`}
						options={ASSERTION_TARGETS}
						size="sm"
						value={assertion.target}
						onChange={(event) => onUpdate({ target: event.target.value, ...targetDefaults(event.target.value) })}
					/>
					{usesPath(assertion.target) && (
						<TextInput
							aria-label={`Assertion ${n} ${assertion.target === "header" ? "header name" : "JSON path"}`}
							className="asrt__path"
							code
							placeholder={assertion.target === "header" ? "X-Request-Id" : "data.items[0].id"}
							size="sm"
							spellCheck={false}
							value={assertion.path}
							onChange={(event) => onUpdate({ path: event.target.value })}
						/>
					)}
					<Select
						aria-label={`Assertion ${n} operator`}
						options={lower(ASSERTION_OPERATORS[assertion.target])}
						size="sm"
						value={assertion.operator}
						onChange={(event) => {
							const operator = event.target.value;
							onUpdate({ operator, ...operatorDefaults({ ...assertion, operator }) });
						}}
					/>
					{rangeMode ? (
						<>
							<TextInput
								aria-label={`Assertion ${n} minimum status`}
								className="asrt__number num"
								max={599}
								min={100}
								size="sm"
								type="number"
								value={assertion.min ?? 200}
								onChange={(event) => onUpdate({ min: Number(event.target.value) })}
							/>
							<span className="asrt__word">to</span>
							<TextInput
								aria-label={`Assertion ${n} maximum status`}
								className="asrt__number num"
								max={599}
								min={100}
								size="sm"
								type="number"
								value={assertion.max ?? 299}
								onChange={(event) => onUpdate({ max: Number(event.target.value) })}
							/>
						</>
					) : (
						usesExpected(assertion) && (
							<>
								{assertion.target === "json" && (
									<Select
										aria-label={`Assertion ${n} value type`}
										options={VALUE_TYPES}
										size="sm"
										value={assertion.valueType}
										onChange={(event) => onUpdate({ valueType: event.target.value })}
									/>
								)}
								{!(assertion.target === "json" && assertion.valueType === "null") && (
									<TextInput
										aria-label={`Assertion ${n} ${expectedLabel(assertion.target)}`}
										className={assertion.target === "status" ? "asrt__number" : "asrt__expected"}
										code
										placeholder={expectedLabel(assertion.target)}
										size="sm"
										spellCheck={false}
										value={assertion.expected}
										onChange={(event) => onUpdate({ expected: event.target.value })}
									/>
								)}
							</>
						)
					)}
				</div>
				<div className="asrt__meta">
					<input
						aria-label={`Assertion ${n} name`}
						className="asrt__name"
						maxLength={120}
						placeholder="Name shown in results"
						type="text"
						value={assertion.name}
						onChange={(event) => onUpdate({ name: event.target.value })}
					/>
					<span className="asrt__summary">{describeAssertion(assertion)}</span>
				</div>
			</div>
			<IconButton icon={X} label={`Remove assertion ${n}`} size="sm" onClick={onRemove} />
		</li>
	);
}

export function AssertionEditor({ assertions, onChange }) {
	const rows = Array.isArray(assertions) ? assertions : [];
	const full = rows.length >= ASSERTION_LIMIT;
	const update = (id, patch) => onChange(rows.map((assertion) => (assertion.id === id ? { ...assertion, ...patch } : assertion)));
	const remove = (id) => onChange(rows.filter((assertion) => assertion.id !== id));
	return (
		<div aria-label="Assertions" className="asrt" role="group">
			<p className="asrt__intro">
				Assertions check each response and record pass, fail or error. They never change the request or the stored result.
			</p>
			{rows.length === 0 ? (
				<p className="asrt__empty">No assertions yet. Add one to check the status, a header, the body or a JSON value.</p>
			) : (
				<ol className="asrt__list">
					{rows.map((assertion, index) => (
						<AssertionRow
							assertion={assertion}
							index={index}
							key={assertion.id}
							onRemove={() => remove(assertion.id)}
							onUpdate={(patch) => update(assertion.id, patch)}
						/>
					))}
				</ol>
			)}
			<div className="asrt__foot">
				<Button disabled={full} icon={Plus} size="sm" variant="ghost" onClick={() => onChange([...rows, newAssertion()])}>
					Add assertion
				</Button>
				{full && <span className="asrt__limit">A request can have at most {ASSERTION_LIMIT} assertions.</span>}
			</div>
		</div>
	);
}
