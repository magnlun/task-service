import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import "./index.css";
import { registerServiceWorker } from "./notify";
import { router } from "./router";
import {TooltipProvider} from "./ui/Tooltip";

createRoot(document.getElementById("root")!).render(<TooltipProvider><RouterProvider router={router} /></TooltipProvider>);

registerServiceWorker();
