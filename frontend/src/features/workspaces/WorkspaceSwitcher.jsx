import { Check, History, MessageSquareText, Plus, Users } from "lucide-react";
import { Badge, Menu } from "../../shared/ui/index.js";
import { roleLabel } from "./workspace-permissions.js";

const ROLE_TONE = { OWNER: "info", EDITOR: "neutral", VIEWER: "warn" };

/**
 * Top-bar workspace switcher: shows the current workspace and the user's role.
 * Its menu lists every workspace and the collaboration actions.
 */
export function WorkspaceSwitcher({
	activeWorkspaceId,
	capabilities,
	onCreate,
	onManage,
	onOpenActivity,
	onOpenReviews,
	onSelectWorkspace,
	role,
	workspaces,
}) {
	const active = workspaces.find((workspace) => workspace._id === activeWorkspaceId) ?? null;
	const canManage = capabilities?.manageMembers === true || capabilities?.renameWorkspace === true;
	const canViewActivity = capabilities?.viewActivity === true;

	const workspaceItems = workspaces.map((workspace) => {
		const current = workspace._id === activeWorkspaceId;
		return {
			hint: current ? "Current" : `${roleLabel(workspace.role)}${workspace.isPersonal ? ", personal" : ""}`,
			icon: current ? Check : null,
			label: workspace.name,
			onSelect: () => {
				if (!current) onSelectWorkspace(workspace._id);
			},
		};
	});

	return (
		<Menu
			className="wsswitch"
			items={[
				...workspaceItems,
				{ separator: true },
				{ icon: Users, label: canManage ? "Manage members" : "View members", onSelect: onManage },
				{
					disabled: !canViewActivity,
					hint: canViewActivity ? null : "No access",
					icon: History,
					label: "Activity",
					onSelect: onOpenActivity,
				},
				{ icon: MessageSquareText, label: "Reviews", onSelect: onOpenReviews },
				{ separator: true },
				{ icon: Plus, label: "Create workspace", onSelect: onCreate },
			]}
			label={active ? `Workspace: ${active.name}` : "Workspace"}
			size="sm"
		>
			<span className="sr-only">Workspace: </span>
			<span className="wsswitch__name">{active?.name ?? "No workspace"}</span>
			{active && (
				<Badge className="wsswitch__role" tone={ROLE_TONE[role] ?? "neutral"}>
					{roleLabel(role)}
				</Badge>
			)}
		</Menu>
	);
}
