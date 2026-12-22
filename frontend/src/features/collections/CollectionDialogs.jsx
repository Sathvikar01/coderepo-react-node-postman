import { useId, useMemo, useState } from "react";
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
import { AuthFields } from "../requests/AuthFields.jsx";
import { authOptions, defaultAuth } from "../requests/request-model.js";
import { useVariables, VariableProvider } from "../variables/VariableInput.jsx";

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

const NEW = "\u0000new";

export function SaveRequestDialog({ busy = false, collections, defaultCollectionId = null, error = "", onCancel, onSave, request }) {
	const formId = `save-request-${useId().replaceAll(":", "")}`;
	const start = collections.find((item) => item._id === defaultCollectionId) ?? collections[0] ?? null;
	const [collectionId, setCollectionId] = useState(start?._id ?? NEW);
	const [folderId, setFolderId] = useState(start?.folders?.some((folder) => folder.id === request?.folderId) ? request.folderId : "");
	const [name, setName] = useState(request?.name ?? "");
	const [collectionName, setCollectionName] = useState("");
	const [folderName, setFolderName] = useState("");
	const folders = collections.find((item) => item._id === collectionId)?.folders ?? [];
	const newCollection = collectionId === NEW;
	const newFolder = folderId === NEW;
	const ready = Boolean(name.trim() && (!newCollection || collectionName.trim()) && (!newFolder || folderName.trim()));

	return (
		<Dialog size="sm" onClose={guard(busy, onCancel)}>
			<DialogHeader title="Save request" />
			<DialogBody>
				<form
					className="stack coldlg__form"
					id={formId}
					onSubmit={(event) => {
						event.preventDefault();
						if (busy || !ready) return;
						onSave({
							name: name.trim(),
							...(newCollection ? { collectionName: collectionName.trim() } : { collectionId }),
							...(newFolder ? { folderName: folderName.trim() } : { folderId: folderId || null }),
						});
					}}
				>
					<Field label="Request name">
						<TextInput data-autofocus maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
					</Field>
					{collections.length > 0 && (
						<Field label="Collection">
							<Select
								options={[...collections.map((item) => ({ value: item._id, label: item.name })), { value: NEW, label: "New collection…" }]}
								value={collectionId}
								onChange={(event) => {
									setCollectionId(event.target.value);
									setFolderId((current) => (current === NEW ? current : ""));
								}}
							/>
						</Field>
					)}
					{newCollection && (
						<Field label="New collection name">
							<TextInput maxLength={80} placeholder="Orders API" value={collectionName} onChange={(event) => setCollectionName(event.target.value)} />
						</Field>
					)}
					<Field label="Folder">
						<Select
							options={[
								{ value: "", label: "No folder" },
								...folders.map((folder) => ({ value: folder.id, label: folder.name })),
								{ value: NEW, label: "New folder…" },
							]}
							value={folderId}
							onChange={(event) => setFolderId(event.target.value)}
						/>
					</Field>
					{newFolder && (
						<Field label="New folder name">
							<TextInput maxLength={80} placeholder="Refunds" value={folderName} onChange={(event) => setFolderName(event.target.value)} />
						</Field>
					)}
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
						<TextInput data-autofocus maxLength={80} placeholder="Orders API" value={name} onChange={(event) => setName(event.target.value)} />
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
						<TextInput data-autofocus maxLength={80} value={value} onChange={(event) => setValue(event.target.value)} />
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
	{ value: "secretRef", label: "Secret" },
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

const AUTH_OPTIONS = authOptions({ inherit: false });

function CollectionAuthEditor({ auth, onChange }) {
	return (
		<div className="stack">
			<Field hint="A credential must be a reference to a variable, such as {{token}}." label="Type">
				<Select options={AUTH_OPTIONS} value={auth.mode} onChange={(event) => onChange(defaultAuth(event.target.value))} />
			</Field>
			<AuthFields auth={auth} onChange={onChange} />
		</div>
	);
}

export function CollectionSettingsDialog({ busy = false, collection, error = "", onCancel, onSave }) {
	const [variables, setVariables] = useState(() => structuredClone(collection.variables ?? []));
	const [auth, setAuth] = useState(() => structuredClone(collection.auth ?? { mode: "none" }));
	const { scopeFor } = useVariables();
	// The hints use the variables as edited here, also for a collection that is not active.
	const variableScope = useMemo(() => ({ scope: scopeFor({ ...collection, variables }), scopeFor, onManage: null }), [scopeFor, collection, variables]);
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
						<VariableProvider value={variableScope}>
							<CollectionAuthEditor auth={auth} onChange={setAuth} />
						</VariableProvider>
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
