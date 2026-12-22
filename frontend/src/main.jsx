import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/instrument-sans/wdth.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import App from "./App.jsx";
import { ErrorBoundary } from "./shared/components/ErrorBoundary.jsx";
import { measureScrollbar } from "./shared/utils/scrollbar.js";
import "./styles/index.css";

measureScrollbar();

createRoot(document.getElementById("root")).render(
	<StrictMode>
		<ErrorBoundary>
			<App />
		</ErrorBoundary>
	</StrictMode>,
);
