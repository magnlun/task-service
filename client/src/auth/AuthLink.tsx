import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

/** A link between the login and register pages, or from them into the app */
export default function AuthLink({ to, children }: { to: "/login" | "/register" | "/forgot-password" | "/settings"; children: ReactNode }) {
  return (
    <Link to={to} className="font-semibold text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
      {children}
    </Link>
  );
}
