import { render } from "solid-js/web";
import { App } from "./app/App";
import { quality } from "./perf/quality";
import { bootConsole } from "./state/store";
import "./styles/tokens.css";
import "./styles/panels.css";

// decide the budget before the first paint, so a small machine never pays for
// a full-resolution frame it will immediately downgrade
quality.start();
bootConsole();

const host = document.getElementById("root");
if (!host) throw new Error("#root missing");

render(() => <App />, host);
