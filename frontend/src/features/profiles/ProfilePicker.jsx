import { ChevronRight, LogOut, RotateCcw, UserRound } from "lucide-react";
import { Button, EmptyState, Notice, Skeleton } from "../../shared/ui/index.js";
import { ProfileAvatar } from "./ProfileAvatar.jsx";

/**
 * Full page after sign-in: the account can hold more than one profile.
 * The user picks one; nothing loads into the workspace until they do.
 */
export function ProfilePicker({ error = "", loading = false, onLogout, onRetry, onSelect, profiles = [], switchingFrom = null }) {
	return (
		<main className="profiles">
			<section aria-labelledby="profiles-title" className="profiles__sheet">
				<header className="profiles__head">
					<p className="profiles__brand">Tracer</p>
					<h1 className="profiles__title" id="profiles-title">
						Choose a profile
					</h1>
					<p className="profiles__lede">
						{switchingFrom ? `You are signed in as ${switchingFrom.name}.` : "Your work, history and evidence belong to one profile."}
					</p>
				</header>

				{loading ? (
					<Skeleton label="Loading profiles" lines={3} />
				) : error ? (
					<Notice
						action={
							<Button icon={RotateCcw} size="sm" onClick={onRetry}>
								Try again
							</Button>
						}
						title="Profiles could not be loaded"
						tone="fail"
					>
						{error}
					</Notice>
				) : profiles.length === 0 ? (
					<EmptyState icon={UserRound} size="sm" title="No profiles yet">
						This account has no profiles. Sign out and use an account that has one.
					</EmptyState>
				) : (
					<ul aria-label="Profiles" className="profiles__list rows">
						{profiles.map((profile) => (
							<li key={profile._id}>
								<button
									aria-label={`Continue as ${profile.name}`}
									className="profiles__choice"
									type="button"
									onClick={() => onSelect(profile)}
								>
									<ProfileAvatar profile={profile} size="large" />
									<span className="profiles__identity">
										<span className="profiles__name" data-testid="profile-name">
											{profile.name}
										</span>
										{profile.email && <span className="profiles__email">{profile.email}</span>}
									</span>
									<ChevronRight aria-hidden="true" className="profiles__chevron" size={16} strokeWidth={1.75} />
								</button>
							</li>
						))}
					</ul>
				)}

				<footer className="profiles__foot">
					<Button icon={LogOut} variant="ghost" onClick={onLogout}>
						Sign out
					</Button>
				</footer>
			</section>
		</main>
	);
}
