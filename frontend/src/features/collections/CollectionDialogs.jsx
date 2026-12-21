import { useEffect, useId, useState } from "react";
import { Plus, X } from "lucide-react";
import {
	Button,
	Checkbox,
	Dialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	Field,
	IconButton,
	Notice,
	Select,
	TextInput,
} from "../../shared/ui/index.js";

function FormError({ error }) {
	if (!error) return null;
	return (
		<Notice title="That did not work" tone="fail">
			{error}
		</Notice>
	);
}

const guard = (busy, onCancel) => () => {
	if (!busy) onCancel();
};

export function SaveRequestDialog({ busy = false, collections, error = "", onCancel, onSave, request }) {
	const formId = `save-request-${useId().replaceAll(":", "")}`;
	const [collectionId, setCollectionId] = useState(collections[0]?._id ?? "");
	const [folderId, setFolderId] = useState(request?.folderId ?? "");
	const [name, setName] = useState(request?.name ?? "");
	const collection = collections.find((item) => String(item._id) === String(collectionId));
	const folders = collection?.folders ?? [];
	useEffect(() => {
		if (folderId && !folders.some((folder) => folder.id === folderId)) setFolderId("");
	}, [collectionId, folderId, folders]);
	const ready = Boolean(collectionId && name.trim());

	return (
		<Dialog size="sm" onClose={guard(busy, onCancel)}>
			<DialogHeader title="Save request" />
			<DialogBody>
				<form
					className="stack coldlg__form"
					id={formId}
					onSubmit={(event) => {
						event.preventDefault();
						if (!busy && ready) onSave({ collectionId, folderId: folderId || null, name: name.trim() });
					}}
				>
					<Field label="Request name">
						<TextInput autoFocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
					</Field>
					{collections.length === 0 ? (
						<Notice tone="info">No collections yet. Create a collection in the navigator, then save this request.</Notice>
					) : (
						<Field label="Collection">
							<Select
								options={collections.map((item) => ({ value: item._id, label: item.name }))}
								value={collectionId}
								onChange={(event) => setCollectionId(event.target.value)}
							/>
						</Field>
					)}
					{folders.length > 0 && (
						<Field label="Folder">
							<Select
								options={[{ value: "", label: "Collection root" }, ...folders.map((folder) => ({ value: folder.id, label: folder.name }))]}
								value={folderId}
								onChange={(event) => setFolderId(event.target.value)}
							/>
						</Field>
					)}
					<p className="coldlg__hint">
						If someone changes the collection before you save, Tracer keeps your draft and lets you reload or save a copy.
					</p>
					<FormError error={error} />
				</form>
			</DialogBody>
			<DialogFooter>
				<Button disabled={busy} onClick={onCancel}>
					Cancel
				</Button>
				<Button disabled={!ready} form={formId} pending={busy} type="submit" variant="primary">
					Save request
				</Button>
			</DialogFooter>
		</Dialog>
	);
}

export function NewCollectionDialog({ busy = false, error = "", onCancel, onSubmit }) {
	const formId = `new-collection-${useId().replaceAll(":", "")}`;
	const [name, setName] = useState("");
	const [description, setDescription] = useState("");
	return (
		<Dialog size="sm" onClose={guard(busy, onCancel)}>
			<DialogHeader title="New collection" />
			<DialogBody>
				<form
					className="stack coldlg__form"
					id={formId}
					onSubmit={(event) => {
						event.preventDefault();
						if (!busy && name.trim()) onSubmit({ name: name.trim(), description });
					}}
				>
					<Field label="Name">
						<TextInput autoFocus maxLength={80} placeholder="Orders API" value={name} onChange={(event) => setName(event.target.value)} />
					</Field>
					<Field hint="Shown at the top of the generated docs." label="Description" optional>
						<TextInput maxLength={1000} value={description} onChange={(event) => setDescription(event.target.value)} />
					</Field>
					<FormError error={error} />
				</form>
			</DialogBody>
			<DialogFooter>
				<Button disabled={busy} onClick={onCancel}>
					Cancel
				</Button>
				<Button disabled={!name.trim()} form={formId} pending={busy} type="submit" variant="primary">
					Create collection
				</Button>
			</DialogFooter>
		</Dialog>
	);
}

export function RenameDialog({ busy = false, error = "", initialValue = "", label = "Rename", onCancel, onSubmit, title }) {
	const formId = `rename-${useId().replaceAll(":", "")}`;
	const [value, setValue] = useState(initialValue);
	return (
		<Dialog size="sm" onClose={guard(busy, onCancel)}>
			<DialogHeader title={title} />
			<DialogBody>
				<form
					className="stack coldlg__form"
					id={formId}
					onSubmit={(event) => {
						event.preventDefault();
						if (!busy && value.trim()) onSubmit(value.trim());
					}}
				>
					<Field label={label}>
						<TextInput autoFocus maxLength={80} value={value} onChange={(event) => setValue(event.target.value)} />
					</Field>
					<FormError error={error} />
				</form>
			</DialogBody>
			<DialogFooter>
				<Button disabled={busy} onClick={onCancel}>
					Cancel
				</Button>
				<Button disabled={!value.trim()} form={formId} pending={busy} type="submit" variant="primary">
					Save
				</Button>
			</DialogFooter>
		</Dialog>
	);
}

const blankCollectionVariable = () => ({ id: crypto.randomUUID(), key: "", kind: "plain", value: "", enabled: true });

const KIND_OPTIONS = [
	{ value: "plain", label: "Value" },
	{ value: "secretRef", label: "Secret reference" },
];

function CollectionVariablesEditor({ rows, onChange }) {
	const update = (id, patch) => onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
	return (
		<div className="stack" style={{ "--gap": "var(--space-2)" }}>
			{rows.length === 0 ? (
				<p className="coldlg__hint">No collection variables. Requests in this collection can use them as {"{{name}}"}.</p>
			) : (
				<ul className="coldlg__vars" role="list">
					{rows.map((row, index) => (
						<li className="coldlg__var" key={row.id}>
							<Checkbox
								checked={row.enabled}
								className="coldlg__var-check"
								label={<span className="sr-only">{`Use variable ${row.key || index + 1}`}</span>}
								onChange={(event) => update(row.id, { enabled: event.target.checked })}
							/>
							<TextInput
								aria-label="Variable name"
								className="coldlg__var-key"
								code
								placeholder="name"
								size="sm"
								value={row.key}
								onChange={(event) => update(row.id, { key: event.target.value })}
							/>
							<Select
								aria-label="Variable kind"
								className="coldlg__var-kind"
								options={KIND_OPTIONS}
								size="sm"
								value={row.kind}
								onChange={(event) => {
									const kind = event.target.value;
									update(
										row.id,
										kind === "plain" ? { kind, value: row.value ?? "", alias: undefined } : { kind, value: undefined, alias: row.alias ?? "" },
									);
								}}
							/>
							<TextInput
								aria-label={row.kind === "plain" ? "Variable value" : "Secret alias"}
								className="coldlg__var-value"
								code
								placeholder={row.kind === "plain" ? "value" : "alias"}
								size="sm"
								value={row.kind === "plain" ? (row.value ?? "") : (row.alias ?? "")}
								onChange={(event) => update(row.id, row.kind === "plain" ? { value: event.target.value } : { alias: event.target.value })}
							/>
							<IconButton
								icon={X}
								label={`Remove variable ${row.key || index + 1}`}
								size="sm"
								onClick={() => onChange(rows.filter((item) => item.id !== row.id))}
							/>
						</li>
					))}
				</ul>
			)}
			<div>
				<Button icon={Plus} size="sm" variant="ghost" onClick={() => onChange([...rows, blankCollectionVariable()])}>
					Add variable
				</Button>
			</div>
		</div>
	);
}

const AUTH_OPTIONS = [
	{ value: "none", label: "No auth" },
	{ value: "bearer", label: "Bearer token" },
	{ value: "basic", label: "Basic auth" },
	{ value: "apiKey", label: "API key" },
];

function CollectionAuthEditor({ auth, onChange }) {
	const setMode = (mode) =>
		onChange(
			mode === "bearer"
				? { mode, tokenTemplate: "" }
				: mode === "basic"
					? { mode, usernameTemplate: "", passwordTemplate: "" }
					: mode === "apiKey"
						? { mode, key: "", valueTemplate: "", in: "header" }
						: { mode: "none" },
		);
	return (
		<div className="stack">
			<Field hint="Credential values must be variable references. Collection auth cannot inherit." label="Collection authentication">
				<Select options={AUTH_OPTIONS} value={auth.mode} onChange={(event) => setMode(event.target.value)} />
			</Field>
			{auth.mode === "bearer" && (
				<Field label="Token">
					<TextInput code placeholder="{{token}}" value={auth.tokenTemplate ?? ""} onChange={(event) => onChange({ ...auth, tokenTemplate: event.target.value })} />
				</Field>
			)}
			{auth.mode === "basic" && (
				<div className="coldlg__pair">
					<Field label="Username">
						<TextInput
							code
							placeholder="{{username}}"
							value={auth.usernameTemplate ?? ""}
							onChange={(event) => onChange({ ...auth, usernameTemplate: event.target.value })}
						/>
					</Field>
					<Field label="Password">
						<TextInput
							code
							placeholder="{{password}}"
							value={auth.passwordTemplate ?? ""}
							onChange={(event) => onChange({ ...auth, passwordTemplate: event.target.value })}
						/>
					</Field>
				</div>
			)}
			{auth.mode === "apiKey" && (
				<div className="coldlg__pair">
					<Field label="Key name">
						<TextInput code placeholder="X-API-Key" value={auth.key ?? ""} onChange={(event) => onChange({ ...auth, key: event.target.value })} />
					</Field>
					<Field label="Value">
						<TextInput
							code
							placeholder="{{api_key}}"
							value={auth.valueTemplate ?? ""}
							onChange={(event) => onChange({ ...auth, valueTemplate: event.target.value })}
						/>
					</Field>
					<Field label="Send in">
						<Select
							options={[
								{ value: "header", label: "Header" },
								{ value: "query", label: "Query" },
							]}
							value={auth.in ?? "header"}
							onChange={(event) => onChange({ ...auth, in: event.target.value })}
						/>
					</Field>
				</div>
			)}
		</div>
	);
}

export function CollectionSettingsDialog({ busy = false, collection, error = "", onCancel, onSave }) {
	const [variables, setVariables] = useState(() => structuredClone(collection.variables ?? []));
	const [auth, setAuth] = useState(() => structuredClone(collection.auth ?? { mode: "none" }));
	const save = () =>
		onSave({
			variables: variables.map((row) => ({
				id: row.id,
				key: row.key.trim(),
				kind: row.kind,
				enabled: row.enabled,
				...(row.kind === "plain" ? { value: row.value ?? "" } : { alias: row.alias?.trim() ?? "" }),
			})),
			auth,
		});
	return (
		<Dialog size="md" onClose={guard(busy, onCancel)}>
			<DialogHeader description="Requests in this collection use these unless they set their own." title={`${collection.name} defaults`} />
			<DialogBody>
				<div className="stack coldlg__settings" style={{ "--gap": "var(--space-6)" }}>
					<section className="stack" style={{ "--gap": "var(--space-3)" }}>
						<h3 className="section-title">Variables</h3>
						<CollectionVariablesEditor rows={variables} onChange={setVariables} />
					</section>
					<section className="stack" style={{ "--gap": "var(--space-3)" }}>
						<h3 className="section-title">Authentication</h3>
						<CollectionAuthEditor auth={auth} onChange={setAuth} />
					</section>
					<FormError error={error} />
				</div>
			</DialogBody>
			<DialogFooter>
				<Button disabled={busy} onClick={onCancel}>
					Cancel
				</Button>
				<Button pending={busy} variant="primary" onClick={save}>
					Save defaults
				</Button>
			</DialogFooter>
		</Dialog>
	);
}
