import { useEffect, useId, useState } from "react";
import { RefreshCw, UserMinus, Users } from "lucide-react";
import {
	Badge,
	Button,
	ConfirmDialog,
	Dialog,
	DialogBody,
	DialogFooter,
	DialogHeader,
	Field,
	IconButton,
	Notice,
	Select,
	Sheet,
	Skeleton,
	Tab,
	TabList,
	TabPanel,
	Tabs,
	TextInput,
} from "../../shared/ui/index.js";
import { WorkspaceActivityPanel } from "./WorkspaceActivityPanel.jsx";
import { ROLE_HINTS, WORKSPACE_ROLES, roleLabel } from "./workspace-permissions.js";

const roleOptions = WORKSPACE_ROLES.map((role) => ({ value: role, label: roleLabel(role) }));

function CreateWorkspaceDialog({ busy, error, onCancel, onCreate }) {
	const formId = `create-workspace-${useId().replaceAll(":", "")}`;
	const [name, setName] = useState("");
	return (
		<Dialog size="sm" onClose={() => !busy && onCancel()}>
			<div className="wsdialog" data-testid="workspace-dialog">
				<DialogHeader title="Create workspace" />
				<DialogBody>
					<form
						className="stack"
						id={formId}
						onSubmit={(event) => {
							event.preventDefault();
							if (!busy && name.trim()) onCreate(name.trim());
						}}
					>
						<p className="muted">A workspace holds shared collections and environments. Invite other Tracer users by email.</p>
						<Field label="Workspace name">
							<TextInput
								data-autofocus
								maxLength={80}
								placeholder="API platform team"
								required
								value={name}
								onChange={(event) => setName(event.target.value)}
							/>
						</Field>
						{error && <Notice tone="fail">{error}</Notice>}
					</form>
				</DialogBody>
				<DialogFooter>
					<Button disabled={busy} onClick={onCancel}>
						Cancel
					</Button>
					<Button disabled={!name.trim()} form={formId} pending={busy} type="submit" variant="primary">
						Create workspace
					</Button>
				</DialogFooter>
			</div>
		</Dialog>
	);
}

function RenameWorkspace({ busy, canRename, detail, onRename }) {
	const [name, setName] = useState(detail?.name ?? "");
	useEffect(() => {
		setName(detail?.name ?? "");
	}, [detail?.name, detail?._id]);
	if (!canRename) return null;
	const trimmed = name.trim();
	return (
		<form
			className="wsdialog__rename"
			onSubmit={(event) => {
				event.preventDefault();
				if (trimmed && trimmed !== detail.name) onRename(trimmed);
			}}
		>
			<Field label="Workspace name">
				<TextInput maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
			</Field>
			<Button disabled={busy || !trimmed || trimmed === detail.name} type="submit">
				Rename workspace
			</Button>
		</form>
	);
}

function InviteForm({ busy, onAddMember }) {
	const [email, setEmail] = useState("");
	const [inviteRole, setInviteRole] = useState("EDITOR");
	return (
		<form
			className="wsdialog__invite"
			data-testid="member-invite"
			onSubmit={(event) => {
				event.preventDefault();
				const trimmed = email.trim();
				if (!trimmed) return;
				Promise.resolve(onAddMember(trimmed, inviteRole)).then((ok) => {
					if (ok) setEmail("");
				});
			}}
		>
			<h3 className="section-title">Add a member</h3>
			<div className="wsdialog__invite-fields">
				<Field className="wsdialog__invite-email" hint="They need a Tracer account with this email." label="Email">
					<TextInput
						autoComplete="off"
						placeholder="name@example.test"
						spellCheck="false"
						type="email"
						value={email}
						onChange={(event) => setEmail(event.target.value)}
					/>
				</Field>
				<Field hint={ROLE_HINTS[inviteRole]} label="Role">
					<Select options={roleOptions} value={inviteRole} onChange={(event) => setInviteRole(event.target.value)} />
				</Field>
			</div>
			<div>
				<Button disabled={!email.trim()} pending={busy} type="submit" variant="primary">
					Add member
				</Button>
			</div>
		</form>
	);
}

function MembersSection({ busy, capabilities, detail, onAddMember, onChangeRole, onAskRemove, onRename }) {
	const canManageMembers = capabilities?.manageMembers === true;
	const canRename = capabilities?.renameWorkspace === true;
	const members = detail?.members ?? [];

	return (
		<div className="stack" style={{ "--gap": "var(--space-6)" }}>
			<RenameWorkspace busy={busy} canRename={canRename} detail={detail} onRename={onRename} />
			<section className="stack" style={{ "--gap": "var(--space-3)" }}>
				<div className="row row--between row--wrap">
					<h3 className="section-title">Members</h3>
					<span className="muted num">
						{members.length} {members.length === 1 ? "member" : "members"}, revision {detail?.revision}
					</span>
				</div>
				{!canManageMembers && <p className="muted">You can see who has access. Only an owner can change members or roles.</p>}
				<div className="table-wrap">
					<table className="table wsdialog__members">
						<thead>
							<tr>
								<th scope="col">Member</th>
								<th scope="col">Role</th>
								{canManageMembers && (
									<th scope="col">
										<span className="sr-only">Actions</span>
									</th>
								)}
							</tr>
						</thead>
						<tbody>
							{members.map((member) => (
								<tr data-testid="member-row" key={member.profileId}>
									<td>
										<div className="wsdialog__who">
											<span className="wsdialog__who-name">
												{member.name}
												{member.isSelf && <span className="muted"> (you)</span>}
											</span>
											<span className="wsdialog__who-email">{member.email ?? "Email not shared"}</span>
										</div>
									</td>
									<td>
										{canManageMembers ? (
											<Select
												aria-label={`Role for ${member.name}`}
												data-testid="member-role"
												disabled={busy}
												options={roleOptions}
												size="sm"
												value={member.role}
												onChange={(event) => onChangeRole(member.profileId, event.target.value)}
											/>
										) : (
											<Badge data-testid="member-role">{roleLabel(member.role)}</Badge>
										)}
									</td>
									{canManageMembers && (
										<td className="wsdialog__cell-action">
											<IconButton disabled={busy} icon={UserMinus} label={`Remove ${member.name}`} size="sm" onClick={() => onAskRemove(member)} />
										</td>
									)}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</section>
			{canManageMembers && <InviteForm busy={busy} onAddMember={onAddMember} />}
		</div>
	);
}

// The Manage workspace surface: members and activity in one sheet.
// Permission state disables or hides controls and explains why once; the
// server re-checks every change.
export function WorkspaceDialog({
	activityRefreshToken = 0,
	busy,
	capabilities,
	detail,
	error,
	mode,
	role,
	onAddMember,
	onCancel,
	onChangeRole,
	onCreate,
	onReload,
	onRemoveMember,
	onRename,
	onOpenVersions,
}) {
	const [tab, setTab] = useState(mode === "activity" ? "activity" : "members");
	const [pendingRemove, setPendingRemove] = useState(null);

	useEffect(() => {
		setTab(mode === "activity" ? "activity" : "members");
	}, [mode, detail?._id]);

	if (mode === "create") {
		return <CreateWorkspaceDialog busy={busy} error={error} onCancel={onCancel} onCreate={onCreate} />;
	}

	const memberCount = detail?.members?.length ?? null;

	return (
		<>
			<Sheet size="md" onClose={onCancel}>
				<div className="wsdialog" data-testid="workspace-dialog">
					<DialogHeader
						icon={Users}
						meta={
							<>
								<span>Your role</span>
								<Badge>{roleLabel(role)}</Badge>
							</>
						}
						title={detail?.name ?? "Workspace"}
					/>
					<DialogBody>
						<div className="stack" style={{ "--gap": "var(--space-4)" }}>
							{error && <Notice tone="fail">{error}</Notice>}
							<Tabs idPrefix="workspace" value={tab} onChange={setTab}>
								<div data-testid="workspace-sections">
									<TabList label="Workspace sections">
										<Tab count={memberCount} value="members">
											Members
										</Tab>
										<Tab value="activity">Activity</Tab>
									</TabList>
								</div>
								<TabPanel value="members">
									{!detail ? (
										!error && <Skeleton label="Loading workspace" lines={5} />
									) : (
										<MembersSection
											busy={busy}
											capabilities={capabilities}
											detail={detail}
											onAddMember={onAddMember}
											onAskRemove={setPendingRemove}
											onChangeRole={onChangeRole}
											onRename={onRename}
										/>
									)}
								</TabPanel>
								<TabPanel value="activity">
									{!detail ? (
										!error && <Skeleton label="Loading workspace" lines={5} />
									) : (
										<WorkspaceActivityPanel refreshToken={activityRefreshToken} workspaceId={detail._id} onOpenVersions={onOpenVersions} />
									)}
								</TabPanel>
							</Tabs>
						</div>
					</DialogBody>
					<DialogFooter
						start={
							<Button disabled={busy} icon={RefreshCw} size="sm" variant="ghost" onClick={onReload}>
								Reload
							</Button>
						}
					>
						<Button variant="primary" onClick={onCancel}>
							Done
						</Button>
					</DialogFooter>
				</div>
			</Sheet>
			{pendingRemove && (
				<ConfirmDialog
					confirmLabel="Remove member"
					pending={busy}
					title={`Remove ${pendingRemove.name}?`}
					onCancel={() => setPendingRemove(null)}
					onConfirm={() => {
						const member = pendingRemove;
						setPendingRemove(null);
						onRemoveMember(member.profileId);
					}}
				>
					<p>
						{pendingRemove.name} loses access to {detail?.name ?? "this workspace"} at once. Their past changes stay in activity and version
						history.
					</p>
				</ConfirmDialog>
			)}
		</>
	);
}
