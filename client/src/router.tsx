import { createRootRoute, createRoute, createRouter } from "@tanstack/react-router";
import GroupPage from "./components/GroupPage";
import Muted from "./components/Muted";
import NoGroupSelected from "./components/NoGroupSelected";
import Root from "./components/Root";
import SettingsPage from "./components/SettingsPage";

const rootRoute = createRootRoute({ component: Root });

const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: NoGroupSelected });

// The login and register pages have no components of their own: Root shows them when nobody is logged in
const loginRoute = createRoute({ getParentRoute: () => rootRoute, path: "/login" });
const registerRoute = createRoute({ getParentRoute: () => rootRoute, path: "/register" });
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/settings", component: SettingsPage });

const groupRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/groups/$groupId",
  component: GroupPage,
  // ?month=2026-12: which month of tasks is shown (this month if missing or malformed)
  // ?view=flow: the flow view instead of the month view
  validateSearch: (search: Record<string, unknown>): { month?: string; view?: "flow" } => ({
    ...(typeof search.month === "string" && /^\d{4}-\d{2}$/.test(search.month) ? { month: search.month } : {}),
    ...(search.view === "flow" ? { view: "flow" as const } : {}),
  }),
});

// Has no component of its own: GroupPage reads the taskId and shows the details panel
const taskRoute = createRoute({ getParentRoute: () => groupRoute, path: "tasks/$taskId" });

const forgotRoute = createRoute({ getParentRoute: () => rootRoute, path: "/forgot-password" });
const resetRoute = createRoute({ getParentRoute: () => rootRoute, path: "/reset-password/$uid/$token" });
// The link in the mail that confirms an email address. Root shows it, logged in or not.
const confirmRoute = createRoute({ getParentRoute: () => rootRoute, path: "/confirm-email/$uid/$token" });

export const router = createRouter({
  routeTree: rootRoute.addChildren([indexRoute, settingsRoute, loginRoute, registerRoute, forgotRoute, resetRoute, confirmRoute, groupRoute.addChildren([taskRoute])]),
  defaultNotFoundComponent: () => <Muted>Sidan finns inte.</Muted>,

});

// Makes links, params and navigation type-checked against the routes above
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
