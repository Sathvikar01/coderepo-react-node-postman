import { identityInitials } from "../../shared/utils/identity.js";

/** Initials on the profile color. Decorative: the name is always shown next to it. */
export function ProfileAvatar({ profile, size = "medium" }) {
	const className = size === "large" ? "avatar avatar--lg" : "avatar";
	return (
		<span aria-hidden="true" className={className} style={{ "--avatar": profile?.avatarColor || "var(--ink)" }}>
			{identityInitials(profile?.name ?? "")}
		</span>
	);
}
