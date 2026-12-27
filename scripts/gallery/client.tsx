import { hydrateRoot } from "react-dom/client";
import { StaticPage } from "./page";

const root = document.getElementById("root")!;
hydrateRoot(root, <StaticPage {...JSON.parse(root.dataset.props!)} />);
