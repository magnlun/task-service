import { XMarkIcon } from "@heroicons/react/24/outline";
import { useEffect, type ReactNode } from "react";
import { classNames } from "../classNames";
import AssigneeButton from "../tasks/AssigneeButton";
import DueDateButton from "../tasks/DueDateButton";
import {TaskData} from "../types";
import { Temporal } from "temporal-polyfill";
import DeleteButton from "../tasks/DeleteButton";

interface Props {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  onAssign: (username: string | null) => void;
  onDueDateChange: (date: Temporal.Instant | null) => void;
  members: string[];
  task: TaskData | null;
  onDelete: () => void;
}

/**
 * Slides in from the right edge. On desktop the page content makes room for it
 * (AppShell watches data-detail-open); on small screens it covers the page.
 */
export default function DetailPanel({ open, onClose, children, onAssign, onDueDateChange, members, task, onDelete }: Props) {
  useEffect(() => {
    if (!open) return;
    // Escape closes a dialog on top of the panel (see ScopeDialog), not the panel under it
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("[role=dialog]") && onClose();    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <aside
      data-detail-open={open}
      inert={!open}
      aria-label="Uppgiftsdetaljer"
      className={classNames(
        "fixed inset-y-0 right-0 z-40 w-full overflow-y-auto border-l border-gray-200 bg-white px-6 py-6 shadow-xl transition-transform duration-300 ease-in-out lg:w-96 dark:border-white/10 dark:bg-gray-900",
        open ? "translate-x-0" : "translate-x-full",
      )}
    >
      <div className="mb-6 flex items-start justify-between gap-x-3">
        <h2 className="text-base/7 font-semibold break-words">{task?.title }</h2>
        <div className="flex items-center gap-x-3">
          <DueDateButton
            value={ task?.dueDate ?? null }
            label={ "Deadline" }
            onChange={ (date) => onDueDateChange(date ? date.toZonedDateTime("Europe/Stockholm").toInstant() : null) }
          />
          <AssigneeButton
            value={ task?.assignee ?? null }
            members={ members }
            label={ "Ansvarig" }
            onChange={ (username) => onAssign(username) }
          />
          <DeleteButton
              onClick={onDelete}
            />
          <button
            type="button"
            onClick={onClose}
            className="-m-1 rounded-md p-1 text-gray-400 hover:text-gray-600 dark:hover:text-white"
          >
            <span className="sr-only">Stäng</span>
            <XMarkIcon aria-hidden="true" className="size-6" />
          </button>
        </div>
      </div>
      {children}
    </aside>
  );
}
