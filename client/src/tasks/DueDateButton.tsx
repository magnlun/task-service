import { useState } from "react";
import { Popover, PopoverButton, PopoverPanel } from "@headlessui/react";
import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { Temporal } from "temporal-polyfill";

interface Props {
    value: Temporal.Instant | null;
    /** Names the picker for screen readers, e.g. the subtask's title */
    label: string;
    onChange: (date: Temporal.PlainDate | null) => void;
    disabled?: boolean;
}

const WEEKDAYS = ["Må", "Ti", "On", "To", "Fr", "Lö", "Sö"];
const LOCALE = "sv-SE";

// Format via the Temporal object itself: the polyfill doesn't patch Intl.DateTimeFormat
const formatLong = (d: Temporal.PlainDate) =>
    d.toLocaleString(LOCALE, { day: "numeric", month: "long", year: "numeric" });
const formatMonth = (d: Temporal.PlainDate) =>
    d.toLocaleString(LOCALE, { month: "long", year: "numeric" });

/** When a task is due: a small round button with the day of month, and a calendar popover. */
export default function DueDateButton({ value, label, onChange, disabled }: Props) {
    const date = value ? value.toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDate() : null;

    return (
        <Popover className="relative">
            <PopoverButton
                disabled={ disabled }
                aria-label={ `Förfallodatum för ${ label }: ${ date ? formatLong(date) : "inget" }` }
                title={ date ? `Förfaller: ${ formatLong(date) }` : "Välj datum" }
                className="flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-medium text-gray-400 outline-1 -outline-offset-1 outline-gray-300 hover:text-gray-600 focus-visible:outline-2 focus-visible:outline-indigo-600 data-disabled:opacity-50 dark:outline-white/10 dark:hover:text-white data-[assigned]:bg-indigo-50 data-[assigned]:text-indigo-700 data-[assigned]:outline-indigo-200 dark:data-[assigned]:bg-indigo-500/20 dark:data-[assigned]:text-indigo-300 dark:data-[assigned]:outline-indigo-400/30"
                data-assigned={ date ? "" : undefined }
            >
                <CalendarDaysIcon aria-hidden="true" className="size-4"/>
            </PopoverButton>
            <PopoverPanel
                anchor="bottom end"
                transition
                className="z-50 w-64 rounded-md bg-white p-3 text-sm shadow-lg outline-1 outline-black/5 [--anchor-gap:4px] data-leave:transition data-leave:duration-100 data-leave:ease-in data-closed:data-leave:opacity-0 dark:bg-gray-800 dark:shadow-none dark:-outline-offset-1 dark:outline-white/10"
            >
                { ({ close }) => (
                    <Calendar
                        selected={ date }
                        onSelect={ (d) => {
                            onChange(d ? d : null);
                            close();
                        } }
                    />
                ) }
            </PopoverPanel>
        </Popover>
    );
}

function Calendar({ selected, onSelect }: {
    selected: Temporal.PlainDate | null;
    onSelect: (d: Temporal.PlainDate | null) => void;
}) {
    // The panel unmounts when closed, so this starts on the selected month each time it opens.
    // `view` is always the first day of the month being shown.
    const [view, setView] = useState(() =>
        (selected ?? Temporal.Now.plainDateISO()).with({ day: 1 }));

    const today = Temporal.Now.plainDateISO();
    const offset = view.dayOfWeek - 1; // dayOfWeek is 1 (Monday) to 7 (Sunday)
    const days = Array.from({ length: 42 }, (_, i) => view.add({ days: i - offset }));

    return (
        <div>
            <div className="mb-2 flex items-center justify-between">
                <button type="button" onClick={ () => setView(view.subtract({ months: 1 })) }
                        aria-label="Föregående månad"
                        className="rounded-full p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/10">
                    <ChevronLeftIcon aria-hidden="true" className="size-4"/>
                </button>
                <span className="font-medium capitalize text-gray-900 dark:text-white">{ formatMonth(view) }</span>
                <button type="button" onClick={ () => setView(view.add({ months: 1 })) }
                        aria-label="Nästa månad"
                        className="rounded-full p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/10">
                    <ChevronRightIcon aria-hidden="true" className="size-4"/>
                </button>
            </div>

            <div className="grid grid-cols-7 text-center text-xs text-gray-500 dark:text-gray-400">
                { WEEKDAYS.map((d) => <span key={ d } className="py-1">{ d }</span>) }
            </div>

            <div className="grid grid-cols-7 gap-y-0.5">
                { days.map((d) => {
                    const inMonth = d.month === view.month; // the grid only spans adjacent months
                    const isSelected = selected !== null && d.equals(selected);
                    const isToday = d.equals(today);
                    return (
                        <button
                            key={ d.toString() }
                            type="button"
                            onClick={ () => onSelect(d) }
                            aria-label={ formatLong(d) }
                            aria-pressed={ isSelected }
                            className={ [
                                "mx-auto flex size-8 items-center justify-center rounded-full text-sm focus-visible:outline-2 focus-visible:outline-indigo-600",
                                isSelected
                                    ? "bg-indigo-600 font-semibold text-white dark:bg-indigo-500"
                                    : "hover:bg-gray-100 dark:hover:bg-white/10",
                                !isSelected && isToday ? "font-semibold text-indigo-600 dark:text-indigo-400" : "",
                                !isSelected && !isToday
                                    ? inMonth ? "text-gray-900 dark:text-white" : "text-gray-400 dark:text-gray-500"
                                    : "",
                            ].join(" ") }
                        >
                            { d.day }
                        </button>
                    );
                }) }
            </div>

            <div className="mt-2 flex justify-between border-t border-gray-100 pt-2 dark:border-white/10">
                <button type="button" onClick={ () => onSelect(today) }
                        className="text-sm font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                    Idag
                </button>
                <button type="button" onClick={ () => onSelect(null) } disabled={ !selected }
                        className="text-sm text-gray-500 hover:text-gray-700 disabled:opacity-40 dark:text-gray-400 dark:hover:text-white">
                    Rensa datum
                </button>
            </div>
        </div>
    );
}