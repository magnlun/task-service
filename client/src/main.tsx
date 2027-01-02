import { RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import "./index.css";
import { onNotificationClick, registerServiceWorker } from "./notify";
import { router } from "./router";
import {TooltipProvider} from "./ui/Tooltip";
import { StrictMode } from 'react';

createRoot(document.getElementById("root")!).render(<StrictMode>
    <TooltipProvider><RouterProvider router={router} /></TooltipProvider>
</StrictMode>);

registerServiceWorker();
onNotificationClick((url) => router.history.push(url));
