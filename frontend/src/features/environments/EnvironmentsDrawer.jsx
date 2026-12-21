import { useEffect, useState } from "react";
import { ArrowLeft, History, KeyRound, Layers, Lock, Plus, Trash2, X } from "lucide-react";
import {
	Badge,
	Button,
	ConfirmDialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	EmptyState,
	Field,
	IconButton,
	Notice,
	Select,
	Sheet,
	Skeleton,
	TextInput,
} from "../../shared/ui/index.js";
import { environmentApi } from "./environment.api.js";

const blankVariable = () => ({ id: crypto.randomUUID(), key: "", kind: "plain", value: "", enabled: true });
const KINDS = [
	{ value: "plain", label: "Value" },
	{ value: "secretRef", label: "Secret" },
];
const READ_ONLY_NOTE =
	"Read-only. Your role cannot create or edit environments. Secret values are never shared; only variable names and alias names travel with a shared environment.";

function VariableRows({ aliases, disabled, onChange, rows }) {
	const [focusId, setFocusId] = useState(null);
	const update = (id, patch) => onChange(rows.map((row) => (row.id === id ? { ...row, ...patch } : row)));
	const aliasOptions = [
		{ value: "", label: "Choose an alias" },
		...aliases.map((alias) => ({ value: alias.alias, label: alias.configured ? alias.alias : `${alias.alias} (not configured)` })),
	];
	return (
		<div className="envs__vars">
			{rows.length === 0 ? (
				<p className="envs__empty-line">
					No variables yet. Add one to use it as <code className="code">{"{{name}}"}</code>.
				</p>
			) : (
				<ul aria-label="Variables" className="envs__var-list">
					{rows.map((row, index) => {
						const name = row.key || `variable ${index + 1}`;
						return (
							<li className={row.enabled ? "envs__var" : "envs__var envs__var--off"} key={row.id}>
								<input
									aria-label={`Include ${name}`}
									checked={row.enabled}
									className="check__box envs__var-check"
									disabled={disabled}
									type="checkbox"
									onChange={(event) => update(row.id, { enabled: event.target.checked })}
								/>
								<TextInput
									aria-label="Variable name"
									autoComplete="off"
									autoFocus={row.id === focusId}
									className="envs__var-key"
									code
									placeholder="name"
									readOnly={disabled}
									size="sm"
									spellCheck={false}
									value={row.key}
									onChange={(event) => update(row.id, { key: event.target.value })}
								/>
								<Select
									aria-label={`Kind of ${name}`}
									className="envs__var-kind"
									disabled={disabled}
									options={KINDS}
									size="sm"
									value={row.kind}
									onChange={(event) => {
										const kind = event.target.value;
										update(row.id, kind === "secretRef" ? { kind, value: undefined, alias: "" } : { kind, alias: undefined, value: "" });
									}}
								/>
								{row.kind === "plain" ? (
									<TextInput
										aria-label="Variable value"
										autoComplete="off"
										className="envs__var-value"
										code
										placeholder="value"
										readOnly={disabled}
										size="sm"
										spellCheck={false}
										value={row.value ?? ""}
										onChange={(event) => update(row.id, { value: event.target.value })}
									/>
								) : (
									<span className="envs__var-value envs__secret">
										<Lock aria-hidden="true" className="envs__secret-icon" size={14} strokeWidth={1.75} />
										<Select
											aria-label="Secret reference"
											disabled={disabled}
											options={aliasOptions}
											size="sm"
											value={row.alias ?? ""}
											onChange={(event) => update(row.id, { alias: event.target.value })}
										/>
									</span>
								)}
								<IconButton
									disabled={disabled}
									icon={X}
									label={`Remove ${name}`}
									size="sm"
									onClick={() => onChange(rows.filter((item) => item.id !== row.id))}
								/>
							</li>
						);
					})}
				</ul>
			)}
			{!disabled && (
				<Button
					icon={Plus}
					size="sm"
					variant="ghost"
					onClick={() => {
						const created = blankVariable();
						setFocusId(created.id);
						onChange([...rows, created]);
					}}
				>
					Add variable
				</Button>
			)}
		</div>
	);
}

function EnvironmentEditor({ aliases, canWrite = true, environment, onCancel, onSaved, onDeleted }) {
	const [name, setName] = useState(environment.name);
	const [variables, setVariables] = useState(environment.variables ?? []);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState("");
	const [confirmDelete, setConfirmDelete] = useState(false);

	const save = async () => {
		setBusy(true);
		setError("");
		try {
			const payload = {
				name: name.trim(),
				variables: variables.map((row) => ({
					id: row.id,
					key: row.key.trim(),
					kind: row.kind,
					enabled: row.enabled,
					...(row.kind === "plain" ? { value: row.value ?? "" } : { alias: row.alias }),
				})),
			};
			const updated = await environmentApi.update(environment._id, environment.revision, payload);
			onSaved(updated);
		} catch (caught) {
			setError(caught.message);
		} finally {
			setBusy(false);
		}
	};
	const remove = async () => {
		setBusy(true);
		setError("");
		try {
			await environmentApi.remove(environment._id, environment.revision);
			setConfirmDelete(false);
			onDeleted(environment._id);
		} catch (caught) {
			setError(caught.message);
			setConfirmDelete(false);
		} finally {
			setBusy(false);
		}
	};
	const secretCount = variables.filter((row) => row.kind === "secretRef").length;

	return (
		<>
			<DialogHeader
				actions={<IconButton icon={ArrowLeft} label="Back to environments" onClick={onCancel} />}
				description={`Revision ${environment.revision}`}
				icon={Layers}
				title={canWrite ? "Edit environment" : environment.name}
			/>
			<DialogBody>
				<div className="envs__editor">
					{!canWrite && <Notice tone="neutral">{READ_ONLY_NOTE}</Notice>}
					<Field label="Name">
						<TextInput maxLength={80} readOnly={!canWrite} value={name} onChange={(event) => setName(event.target.value)} />
					</Field>
					<section aria-labelledby="envs-vars-title" className="envs__section">
						<h3 className="envs__heading" id="envs-vars-title">
							Variables
							{variables.length > 0 && <Badge className="num">{variables.length}</Badge>}
						</h3>
						<VariableRows aliases={aliases} disabled={!canWrite} rows={variables} onChange={setVariables} />
						<p className="envs__hint">
							<KeyRound aria-hidden="true" size={14} strokeWidth={1.75} />
							<span>
								Plain values are stored as written. Anyone who can read this profile can see them. Secrets store only the alias;
								the server resolves the value at send time and never returns it to the browser.
								{secretCount > 0 && aliases.length === 0 && " No secret aliases are configured on the server yet."}
							</span>
						</p>
					</section>
					{error && <Notice tone="fail">{error}</Notice>}
				</div>
			</DialogBody>
			<DialogFooter
				start={
					canWrite ? (
						<Button disabled={busy} icon={Trash2} variant="ghost" onClick={() => setConfirmDelete(true)}>
							Delete environment
						</Button>
					) : null
				}
			>
				<Button disabled={busy} onClick={onCancel}>
					{canWrite ? "Cancel" : "Back"}
				</Button>
				{canWrite && (
					<Button disabled={!name.trim()} pending={busy && !confirmDelete} variant="primary" onClick={save}>
						Save environment
					</Button>
				)}
			</DialogFooter>
			{confirmDelete && (
				<ConfirmDialog
					confirmLabel="Delete environment"
					pending={busy}
					title={`Delete ${environment.name}?`}
					onCancel={() => setConfirmDelete(false)}
					onConfirm={remove}
				>
					This removes the environment and all of its variables. Requests that use these variables will no longer resolve them.
				</ConfirmDialog>
			)}
		</>
	);
}

export function EnvironmentsDrawer({ activeEnvironmentId, canWrite = false, onClose, onDeleted, onOpenVersions, onSaved, onSelect }) {
	const [environments, setEnvironments] = useState([]);
	const [aliases, setAliases] = useState([]);
	const [editing, setEditing] = useState(null);
	const [error, setError] = useState("");
	const [loading, setLoading] = useState(true);
	const [creating, setCreating] = useState(false);

	const load = async () => {
		setLoading(true);
		setError("");
		try {
			const [list, aliasList] = await Promise.all([environmentApi.list(), environmentApi.secretAliases()]);
			setEnvironments(list);
			setAliases(aliasList);
		} catch (caught) {
			setError(caught.message);
		} finally {
			setLoading(false);
		}
	};

	useEffect(() => {
		load();
	}, []);

	const open = async (summary) => {
		setError("");
		try {
			setEditing(await environmentApi.get(summary._id));
		} catch (caught) {
			setError(caught.message);
		}
	};

	const create = async () => {
		setCreating(true);
		setError("");
		try {
			const created = await environmentApi.create({ name: `Environment ${environments.length + 1}`, variables: [] });
			setEnvironments((current) => [...current, created]);
			setEditing(created);
		} catch (caught) {
			setError(caught.message);
		} finally {
			setCreating(false);
		}
	};

	const newButton = (
		<Button
			disabled={!canWrite}
			icon={Plus}
			pending={creating}
			size="sm"
			title={canWrite ? "Create an environment" : "Your role cannot change environments."}
			onClick={create}
		>
			New environment
		</Button>
	);

	return (
		<Sheet className="envs" size="md" onClose={onClose}>
			{editing ? (
				<EnvironmentEditor
					aliases={aliases}
					canWrite={canWrite}
					environment={editing}
					key={`${editing._id}-${editing.revision}`}
					onCancel={() => setEditing(null)}
					onDeleted={(id) => {
						setEnvironments((current) => current.filter((item) => item._id !== id));
						setEditing(null);
						onDeleted(id);
					}}
					onSaved={(updated) => {
						setEnvironments((current) =>
							current.map((item) => (item._id === updated._id ? { ...item, name: updated.name, revision: updated.revision } : item)),
						);
						setEditing(updated);
						onSaved(updated);
					}}
				/>
			) : (
				<>
					<DialogHeader
						actions={newButton}
						description="Variables resolve at send time from the active environment."
						icon={Layers}
						title="Environments"
					/>
					<DialogBody>
						<div className="envs__list-view">
							{!canWrite && <Notice tone="neutral">{READ_ONLY_NOTE}</Notice>}
							{error && (
								<Notice
									action={
										<Button size="sm" onClick={load}>
											Try again
										</Button>
									}
									tone="fail"
								>
									{error}
								</Notice>
							)}
							{loading ? (
								<Skeleton label="Loading environments" lines={4} />
							) : environments.length === 0 && !error ? (
								<EmptyState action={canWrite ? newButton : null} icon={Layers} title="No environments yet">
									Create one to keep hosts, tokens and IDs in variables.
								</EmptyState>
							) : (
								<ul aria-label="Environments" className="envs__list">
									{environments.map((environment) => {
										const active = activeEnvironmentId === environment._id;
										return (
											<li
												aria-current={active ? "true" : undefined}
												className={active ? "envs__row envs__row--active" : "envs__row"}
												data-testid="environment-row"
												key={environment._id}
											>
												<button className="envs__open" type="button" onClick={() => open(environment)}>
													<span className="envs__name">{environment.name}</span>
													<span className="envs__meta num">Revision {environment.revision}</span>
												</button>
												<div className="envs__actions">
													{onOpenVersions && (
														<IconButton
															icon={History}
															label={`Versions of ${environment.name}`}
															size="sm"
															onClick={() => onOpenVersions(environment)}
														/>
													)}
													{active && <Badge tone="ok">Active</Badge>}
													<Button
														aria-label={active ? `Stop using ${environment.name}` : `Use ${environment.name}`}
														size="sm"
														variant={active ? "ghost" : "secondary"}
														onClick={() => onSelect(active ? null : environment._id)}
													>
														{active ? "Stop using" : "Use"}
													</Button>
												</div>
											</li>
										);
									})}
								</ul>
							)}
						</div>
					</DialogBody>
					<DialogFooter>
						<Button variant="primary" onClick={onClose}>
							Done
						</Button>
					</DialogFooter>
				</>
			)}
		</Sheet>
	);
}
