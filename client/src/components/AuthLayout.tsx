import type { ReactNode } from "react";

interface Props {
  title: string;
  children: ReactNode;
  /** Small text under the form, e.g. a link to the other page */
  footer: ReactNode;
}

export default function AuthLayout({ title, children, footer }: Props) {
  return (
    <div className="w-full max-w-sm">
      <img alt="" src="/icon-192.png" className="mx-auto size-12 rounded-xl" />
      <h1 className="mt-6 text-center text-2xl/9 font-bold tracking-tight text-gray-900 dark:text-white">{title}</h1>
      {children}
      <p className="mt-6 text-center text-sm/6 text-gray-500 dark:text-gray-400">{footer}</p>
    </div>
  );
}
