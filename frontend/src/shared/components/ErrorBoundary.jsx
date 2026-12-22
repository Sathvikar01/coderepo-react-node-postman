import { Component } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "../ui/Button.jsx";
import { TracerMark } from "./TracerBrand.jsx";

export class ErrorBoundary extends Component {
	constructor(props) {
		super(props);
		this.state = { error: null };
	}

	static getDerivedStateFromError(error) {
		return { error };
	}

	componentDidCatch(error, info) {
		console.error("Workspace render failed", error, info?.componentStack);
	}

	render() {
		if (!this.state.error) return this.props.children;
		return (
			<main aria-label="Workspace error" className="crash" role="alert">
				<TracerMark size={32} />
				<h1 className="crash__title">This view stopped rendering</h1>
				<p className="crash__body">
					Your collections, environments and history are saved on the server. Reload to continue where you left off.
				</p>
				<div className="crash__actions">
					<Button icon={RotateCcw} variant="primary" onClick={() => window.location.reload()}>
						Reload Tracer
					</Button>
					<Button onClick={() => this.setState({ error: null })}>Try again</Button>
				</div>
			</main>
		);
	}
}
