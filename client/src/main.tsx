import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import "./index.css";
import { registerServiceWorker } from "./notify";
import { router } from "./router";

createRoot(document.getElementById("root")!).render(<RouterProvider router={router} />);

registerServiceWorker();
