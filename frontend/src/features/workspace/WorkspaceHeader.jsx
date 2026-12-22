import { CircleHelp, FileCheck2, Info, LogOut, Moon, Search, ShieldCheck, SlidersHorizontal, Sun, Users } from "lucide-react";
import { TracerMark } from "../../shared/components/TracerBrand.jsx";
import { Button, IconButton, Kbd, Menu, Select } from "../../shared/ui/index.js";
import { useMediaQuery } from "../../shared/hooks/useMediaQuery.js";
import { MOD_KEY } from "../../shared/utils/platform.js";
import { PRODUCT_SURFACES } from "../product/product-content.js";
import { ProfileAvatar } from "../profiles/ProfileAvatar.jsx";


/**
 * Top bar of the workbench. It holds what applies to the whole workspace:
 * the workspace, the command palette, the active environment, the change
 * check, help, theme and the signed-in profile.
 */
export function WorkspaceHeader({
	account,
	environments,
	activeEnvironmentId,
	onEnvironmentChange,
	onOpenEnvironments,
	onOpenChangeSafety,
	onOpenProof,
	onOpenProduct,
	onOpenCommand,
	onSwitchProfile,
	onSignOut,
	onToggleTheme,
	profile,
	theme,
	workspaceCommand = null,
}) {
	const environmentOptions = [
		{ value: "", label: "No environment" },
		...environments.map((environment) => ({
			value: environment._id,
			label: environment.name,
		})),
	];
	const helpItems = [
		...PRODUCT_SURFACES.map((surface) => ({
			label: surface.label,
			icon: surface.id === "about" ? Info : CircleHelp,
			onSelect: () => onOpenProduct(surface.id),
		})),
		{ separator: true },
		{ label: "Verification proof", icon: FileCheck2, onSelect: onOpenProof },
	];
	const compact = useMediaQuery("(max-width: 767px)");
	const displayName = profile?.name ?? account?.name ?? "Profile";
	const themeLabel = theme === "dark" ? "Use light theme" : "Use dark theme";
	const profileItems = [
		// On a phone the bar has no room for these; the environment is more important there.
		...(compact
			? [
					{ label: "Manage environments", icon: SlidersHorizontal, onSelect: onOpenEnvironments },
					{ label: "Verify a change", icon: ShieldCheck, onSelect: onOpenChangeSafety },
					{ label: themeLabel, icon: theme === "dark" ? Sun : Moon, onSelect: onToggleTheme },
					{ separator: true },
					...helpItems,
					{ separator: true },
				]
			: []),
		{ label: "Switch profile", icon: Users, onSelect: onSwitchProfile },
		{ label: "Sign out", icon: LogOut, onSelect: onSignOut },
	];
	return (
		<header aria-label="Workspace" className="topbar" data-testid="app-header">
			<div className="topbar__lead">
				<div className="topbar__brand">
					<TracerMark size={24} />
					<span className="topbar__name" translate="no">
						Tracer
					</span>
				</div>
				{workspaceCommand && <div className="topbar__workspace">{workspaceCommand}</div>}
			</div>
			<button
				aria-keyshortcuts="Control+K Meta+K"
				aria-label="Search requests or run a command"
				className="topbar__command" data-testid="command-open" type="button" onClick={onOpenCommand}>
				<Search aria-hidden="true" size={15} strokeWidth={1.75} />
				<span className="topbar__command-label">Search requests or run a command</span>
				<Kbd>{`${MOD_KEY}\u00a0K`}</Kbd>
			</button>
			<div className="topbar__end">
				<div className="topbar__env">
					<Select
						aria-label="Active environment"
						data-testid="environment-select"
						options={environmentOptions}
						size="sm"
						value={activeEnvironmentId ?? ""}
						onChange={(event) => onEnvironmentChange(event.target.value)}
					/>
					{!compact && <IconButton icon={SlidersHorizontal} label="Manage environments" size="sm" onClick={onOpenEnvironments} />}
				</div>
				<Button
					aria-label="Verify a change"
					className="topbar__hide-sm"
					data-testid="open-change-safety"
					icon={ShieldCheck}
					size="sm"
					variant="secondary"
					onClick={onOpenChangeSafety}
				>
					<span className="topbar__hide-md">Verify a change</span>
				</Button>
				<span aria-hidden="true" className="topbar__divider topbar__hide-sm" />
				{!compact && <Menu icon={CircleHelp} items={helpItems} label="Help and product information" />}
				{!compact && <button
					aria-label={theme === "dark" ? "Use light theme" : "Use dark theme"}
					className="icon-btn btn--ghost icon-btn--md theme-glyph"
					data-testid="theme-toggle"
					data-theme-now={theme}
					title={theme === "dark" ? "Use light theme" : "Use dark theme"}
					type="button"
					onClick={onToggleTheme}
				>
					<Sun aria-hidden="true" className="theme-glyph__icon theme-glyph__sun" size={16} strokeWidth={1.75} />
					<Moon aria-hidden="true" className="theme-glyph__icon theme-glyph__moon" size={16} strokeWidth={1.75} />
				</button>}
				<Menu className="topbar__profile" items={profileItems} label="Profile" variant="ghost">
					<ProfileAvatar profile={profile} size="small" />
					<span className="sr-only">Profile: </span>
					<span className="topbar__profile-name" data-testid="profile-name">
						{displayName}
					</span>
				</Menu>
			</div>
		</header>
	);
}
