import { useState } from "react";
import { Popover, PopoverButton, PopoverPanel } from "@headlessui/react";
import { CalendarDaysIcon, ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/24/outline";
import { Temporal } from "temporal-polyfill";
import RoundButton from "./CircleButton";
import {toInstant} from "../dates";
import {toPlainDateTime} from "temporal-polyfill/fns/PlainDate";

interface Props {
    value: Temporal.Instant | null;
    /** Names the picker for screen readers, e.g. the subtask's title */
    label: string;
    onChange: (date: Temporal.Instant | null) => void;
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
    const date = value ? value.toZonedDateTimeISO(Temporal.Now.timeZoneId()).toPlainDateTime() : null;

    let title = date ? `Förfaller: ${ date.toString() }` : "Välj förfallodatum";
    return (
        <Popover className="relative">
            <RoundButton as={ PopoverButton } tooltip={ title } filled={ !!date } disabled={ disabled }
                         aria-label={ `Förfallodatum för ${ label }: ${ date ? date.toString() : "inget" }` }>
                <CalendarDaysIcon aria-hidden="true" className="size-4"/>
            </RoundButton>
            <PopoverPanel
                anchor="bottom end"
                transition
                className="z-50 w-64 rounded-md bg-white p-3 text-sm shadow-lg outline-1 outline-black/5 [--anchor-gap:4px] data-leave:transition data-leave:duration-100 data-leave:ease-in data-closed:data-leave:opacity-0 dark:bg-gray-800 dark:shadow-none dark:-outline-offset-1 dark:outline-white/10"
            >
                { ({ close }) => (
                    <Calendar
                        selected={ value }
                        onSelect={ (d) => {
                            onChange(d ? d : null);
                        } }
                        onDone={close}
                        withTime={true}
                    />
                ) }
            </PopoverPanel>
        </Popover>
    );
}

const DEFAULT_TIME = Temporal.PlainTime.from("09:00"); // used when a day is picked before any time is set

interface CalendarProps {
    /** The chosen date and time, or null. The time part is ignored unless `withTime` is set. */
    selected: Temporal.Instant | null;
    /** Called on every change. Without `withTime`, the time is midnight. */
    onSelect: (value: Temporal.Instant | null) => void;
    /** Show a time field. The calendar then stays open after a day is picked, until "Klar". */
    withTime?: boolean;
    /** Asks the parent to close the calendar */
    onDone?: () => void;
}

function Calendar({ selected, onSelect, withTime = false, onDone }: CalendarProps) {
    let zonedDateTime = selected?.toZonedDateTimeISO(Temporal.Now.timeZoneId());
    const selectedDate = zonedDateTime?.toPlainDate();

    // The panel unmounts when closed, so this starts on the selected month each time it opens.
    // `view` is always the first day of the month being shown.
    const [view, setView] = useState(() =>
        (selectedDate ?? Temporal.Now.plainDateISO()).with({ day: 1 }));
    const [time, setTime] = useState(() => zonedDateTime?.toPlainTime() ?? DEFAULT_TIME);

    const today = Temporal.Now.plainDateISO();
    const offset = view.dayOfWeek - 1; // dayOfWeek is 1 (Monday) to 7 (Sunday)
    const days = Array.from({ length: 42 }, (_, i) => view.add({ days: i - offset }));

    const pick = (d: Temporal.Instant) => {
        onSelect(d);
        if (!withTime) onDone?.();
    };

    const changeTime = (text: string) => {
        if (!text) return; // the field was cleared
        const next = Temporal.PlainTime.from(text); // "14:30"
        setTime(next);
        if (selectedDate) onSelect(selectedDate.toPlainDateTime(next).toZonedDateTime(Temporal.Now.timeZoneId()).toInstant());
    };

    const clear = () => {
        onSelect(null);
        onDone?.();
    };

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
                    const isSelected = selectedDate && d.equals(selectedDate);
                    const isToday = d.equals(today);
                    return (
                        <button
                            key={ d.toString() }
                            type="button"
                            onClick={ () => pick(toInstant(d.toPlainDateTime(time))) }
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

            { withTime && (
                <label className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 text-sm text-gray-500 dark:border-white/10 dark:text-gray-400">
                    Tid
                    <input
                        type="time"
                        value={ time.toString({ smallestUnit: "minute" }) }
                        onChange={ (e) => changeTime(e.target.value) }
                        className="rounded-md bg-white px-2 py-1 text-sm text-gray-900 outline-1 -outline-offset-1 outline-gray-300 [color-scheme:light] focus:outline-2 focus:outline-indigo-600 dark:bg-white/5 dark:text-white dark:outline-white/10 dark:[color-scheme:dark]"
                    />
                </label>
            ) }

            <div className="mt-2 flex items-center justify-between border-t border-gray-100 pt-2 dark:border-white/10">
                <button type="button" onClick={ () => pick(toInstant(today.toPlainDateTime(Temporal.Now.plainTimeISO()))) }
                        className="text-sm font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400">
                    Nu
                </button>
                <button type="button" onClick={ clear } disabled={ !selected }
                        className="text-sm text-gray-500 hover:text-gray-700 disabled:opacity-40 dark:text-gray-400 dark:hover:text-white">
                    Rensa datum
                </button>
                { withTime && (
                    <button type="button" onClick={ onDone }
                            className="rounded-md bg-indigo-600 px-2.5 py-1 text-sm font-semibold text-white hover:bg-indigo-500 dark:bg-indigo-500 dark:hover:bg-indigo-400">
                        Klar
                    </button>
                ) }
            </div>
        </div>
    );
}
