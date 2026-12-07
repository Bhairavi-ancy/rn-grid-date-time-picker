import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { DateTime } from 'luxon';
import { View } from 'react-native';
import { resolveAdapter } from '../adapters';
import {
  compareCalendarDates,
  daysBetween,
  isSameDay,
} from '../core/calendarDate';
import { createConstraints } from '../core/constraints';
import {
  createDraft,
  DEFAULT_TIME,
  draftToWire,
  sameDayRangeOk,
  setTime as applyTime,
  validateDraft,
  type Draft,
  type DraftOptions,
  type DraftTarget,
} from '../core/draft';
import {
  hijriDateText,
  hijriPeriods,
  isHijriSupported,
  resolveCalendarSystem,
  type CalendarSystem,
} from '../core/calendarSystem';
import {
  defaultLocale,
  deriveDateFormat,
  deriveFirstDayOfWeek,
  deriveTimeFormat,
  normalizeDateFormat,
} from '../core/locale';
import { arabicDigits, latinDigits, localeDigits } from '../core/numerals';
import { withSelectionRules } from '../core/selectionRules';
import type { ParsedSegments } from '../core/segments';
import { checkTime, type TimeEntryIssue } from '../core/timeEntry';
import type {
  CalendarDate,
  DateTimeValue,
  PickerValue,
  Time,
  ValueAdapter,
} from '../core/types';
import Calendar from './calendar/Calendar';
import CalendarSwitch from './calendar/CalendarSwitch';
import { localeNames } from './calendar/localeNames';
import { RtlContext } from './theme/direction';
import { NumeralsContext } from './theme/numerals';
import type { CalendarSelection } from './calendar/selection';
import PickerContainer from './container/PickerContainer';
import {
  formatDateText,
  formatMultipleText,
  formatRangeText,
  formatValueText,
  type DateTextFormatter,
} from './field/fieldText';
import FieldMessages from './field/FieldMessages';
import RangeFields, { type RangeEnd } from './field/RangeFields';
import ValueField from './field/ValueField';
import { useKeyboardFold } from './hooks/useKeyboardFold';
import { useOpenPicker } from './hooks/useOpenPicker';
import { useScrollToTime } from './hooks/useScrollToTime';
import { usePickerDraft } from './hooks/usePickerDraft';
import { useTodayTick } from './hooks/useTodayTick';
import TimeRows, { type PendingTimes } from './time/TimeRows';
import {
  DEFAULT_STRINGS,
  compactStrings,
  resolveStrings,
} from './theme/defaultStrings';
import { buildTokens } from './theme/tokens';
import {
  DEFAULT_YEAR_RANGE,
  type DateTimePickerProps,
  type PickerState,
} from './types';

/** Same day and time (or both without a time). */
const sameValue = (a: DateTimeValue, b: DateTimeValue): boolean =>
  isSameDay(a.date, b.date) &&
  (a.time?.hour ?? -1) === (b.time?.hour ?? -1) &&
  (a.time?.minute ?? -1) === (b.time?.minute ?? -1);

const ALL_SYSTEMS: CalendarSystem[] = ['gregory', 'hijri', 'dual'];
const RTL = { direction: 'rtl' } as const;

/** Minute steps that divide the hour. */
const MINUTE_STEPS = [1, 2, 3, 4, 5, 6, 10, 12, 15, 20, 30, 60];

/** A folded calendar stays mounted, so it comes back on the month and view it showed. */
const FOLDED = { display: 'none' } as const;

/** The later / earlier of a limit and a bound; the bound when there's no limit. */
const later = (a: CalendarDate | undefined, b: CalendarDate): CalendarDate =>
  a && compareCalendarDates(a, b) > 0 ? a : b;
const earlier = (a: CalendarDate | undefined, b: CalendarDate): CalendarDate =>
  a && compareCalendarDates(a, b) < 0 ? a : b;

/**
 * A date & time picker: a value field that opens a sheet (or an inline panel)
 * with a calendar and, for date-time values, a time row. Single, range and
 * multiple selection.
 * Everything comes in through props; the picker keeps no state of its own beyond
 * the draft being edited, and loads data only through `loadHolidays`.
 * onChange (then onBlur) fires once per Confirm, once per saved edit with
 * commitMode 'instant' or on-screen typing; onConfirm follows only a Confirm
 * press. Clearing fires onChange('') alone; closing, the backdrop and Android
 * back fire nothing (onClose only).
 */

const DateTimePicker: React.FC<DateTimePickerProps> = (props) => {
  const {
    type,
    mode = 'single',
    value,
    onChange,
    onBlur,
    commitMode = 'confirm',
    valueFormat,
    multiple,
    range,
    presentation = 'sheet',
    scrollToTimeRef,
    visible,
    onOpen,
    onClose,
    showField = true,
    renderSheet,
    sheet: sheetOptions,
    onBeforeOpen,
    label,
    placeholder,
    helperText,
    instruction,
    isMandatory,
    disabled = false,
    readOnly = false,
    allowTyping,
    hideCalendarOnKeyboard = true,
    allowFieldTyping,
    allowClear,
    errorMessage,
    dateFormat: dateFormatProp,
    renderLabel,
    renderInstruction,
    icons,
    iconProps,
    header,
    title,
    onReset,
    bodyTop,
    bodyBottom,
    footer,
    onConfirm,
    confirmDisabled,
    renderField,
    renderDay,
    renderWeekday,
    renderMonthChip,
    renderMonthChipFade,
    renderYearCell,
    renderMonthCell,
    renderEmptyState,
    emptyState,
    renderTimeRow,
    firstDayOfWeek: firstDayProp,
    showOutsideDays = true,
    initialView,
    precision: precisionProp = 'day',
    initialVisibleDate,
    enableMonthSwipe = true,
    calendarSystem,
    calendarSwitch,
    onCalendarSystemChange,
    onShownCalendarChange,
    dualDefaultTab = 'gregory',
    fieldCalendar = 'picked',
    hijriLocale = 'ar-SA',
    renderCalendarSwitch,
    showToday = false,
    showHolidays = true,
    onVisibleMonthChange,
    onTimeIssueChange,
    onError,
    validate,
    yearRange: yearRangeProp = DEFAULT_YEAR_RANGE,
    locale,
    numerals: numeralsProp,
    timeZone,
    now,
    timeFormat: timeFormatProp,
    minuteStep: minuteStepProp = 1,
    timeInput = 'typed',
    newDayTime,
    timeRowDate = false,
    renderTimeLabel,
    holidays: holidaysProp,
    loadHolidays,
    disableHolidays,
    disabledWeekdays,
    minDate,
    maxDate,
    disabledDates,
    enabledDates,
    timeBounds,
    getConstraints,
    theme,
    styles,
    strings: stringOverrides,
    hijriStrings: hijriOverrides,
    testID,
  } = props;

  const tokens = useMemo(
    () => buildTokens(theme),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- compared by content: screens often pass a new theme object on every render
    [JSON.stringify(theme ?? {})]
  );
  const strings = useMemo(
    () => resolveStrings(stringOverrides),
    [stringOverrides]
  );
  const loc = useMemo(() => locale ?? defaultLocale(), [locale]);
  const firstDayOfWeek = firstDayProp ?? deriveFirstDayOfWeek(loc);
  // Month and year picks are for single dates only.
  const precision =
    type === 'date' && mode === 'single' ? precisionProp : 'day';
  // The calendars the switch offers: none for month and year picks (always
  // Gregorian), or when the platform has no Hijri calendar.
  const switchKey = Array.isArray(calendarSwitch)
    ? calendarSwitch.join(',')
    : String(!!calendarSwitch);
  const switchSystems = useMemo((): CalendarSystem[] | null => {
    if (!calendarSwitch || precision !== 'day' || !isHijriSupported())
      return null;
    const list =
      calendarSwitch === true
        ? ALL_SYSTEMS
        : ALL_SYSTEMS.filter((x) => calendarSwitch.includes(x)).sort(
            (a, b) => calendarSwitch.indexOf(a) - calendarSwitch.indexOf(b)
          );
    return list.length > 1 ? list : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the list is compared by content
  }, [switchKey, precision]);
  const startSystem = (): CalendarSystem => {
    const wanted = calendarSystem ?? 'gregory';
    return switchSystems && !switchSystems.includes(wanted)
      ? (switchSystems[0] ?? wanted)
      : wanted;
  };
  // The switch changes this; a new calendarSystem prop starts over from it.
  const [chosenSystem, setChosenSystem] = useState(startSystem);
  // The calendar the props open on, which a value from outside counts as
  // picked in. The switch's own choice coming back as the calendarSystem prop
  // (onCalendarSystemChange={setSystem}) isn't a new one.
  const [openedOn, setOpenedOn] = useState(startSystem);
  const echo = useRef<CalendarSystem | null>(null);
  useEffect(
    () => {
      const next = startSystem();
      const own = echo.current === next;
      echo.current = null;
      if (own) return;
      setChosenSystem(next);
      setOpenedOn(next);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the props change
    [calendarSystem, switchKey]
  );
  // Month and year picks are Gregorian whatever the calendar system.
  const system =
    precision === 'day' ? resolveCalendarSystem(chosenSystem) : 'gregory';
  // A dual calendar shows one of its two tabs; each open starts on dualDefaultTab.
  const [dualTab, setDualTab] = useState(dualDefaultTab);
  /** The calendar on screen. */
  const shownSystem = system === 'dual' ? dualTab : system;
  const reportShown = useRef(onShownCalendarChange);
  reportShown.current = onShownCalendarChange;
  useEffect(() => reportShown.current?.(shownSystem), [shownSystem]);
  // A value from outside counts as picked in the calendar the props open on,
  // not the one the user has since chosen in the switch.
  const propSystem =
    precision === 'day' ? resolveCalendarSystem(openedOn) : 'gregory';
  const outsideSystem = propSystem === 'dual' ? dualDefaultTab : propSystem;
  // Picks say which calendar they were made in only when one can be Hijri.
  const hijriInPlay = switchSystems !== null || system !== 'gregory';
  /**
   * The digits for one calendar: a Hijri calendar (and a date picked in it)
   * shows Arabic digits (١٢٣) in any language; a Gregorian one shows 0–9.
   * `numerals` sets both.
   */
  const digitsFor = (sys: 'gregory' | 'hijri') => {
    const kind = numeralsProp ?? (sys === 'hijri' ? 'arabic' : 'latin');
    if (kind === 'arabic') return arabicDigits;
    if (kind === 'latin') return latinDigits;
    return localeDigits(sys === 'hijri' ? hijriLocale : loc);
  };
  /**
   * The strings for one calendar. A Hijri one takes `hijriStrings` first, then
   * AM / PM in `hijriLocale` (ص / م), then `strings`.
   */
  const hijriStrings = useMemo(
    () => ({
      ...strings,
      ...hijriPeriods(hijriLocale),
      ...compactStrings(hijriOverrides),
    }),
    [strings, hijriLocale, hijriOverrides]
  );
  const stringsFor = (sys: 'gregory' | 'hijri') =>
    sys === 'hijri' ? hijriStrings : strings;
  const monthNames = useMemo(() => localeNames(loc).monthsLong, [loc]);
  /** A month or year pick shown as text: "March 2026" or "2026". */
  const periodText = (v: DateTimeValue | null): string => {
    if (!v) return '';
    return precision === 'year'
      ? String(v.date.year)
      : `${monthNames[v.date.month - 1]} ${v.date.year}`;
  };
  const localeDateFormat = useMemo(() => deriveDateFormat(loc), [loc]);
  const dateFormat = useMemo(() => {
    if (dateFormatProp === undefined) return localeDateFormat;
    const normal = normalizeDateFormat(dateFormatProp);
    if (!normal && __DEV__)
      console.warn(
        `rn-grid-date-time-picker: dateFormat '${dateFormatProp}' isn't dd, MM and yyyy with one separator; using '${localeDateFormat}'.`
      );
    return normal ?? localeDateFormat;
  }, [dateFormatProp, localeDateFormat]);
  // A zone Luxon doesn't know would make every date invalid: use the device's.
  const zoneValid = useMemo(
    () => !timeZone || DateTime.local().setZone(timeZone).isValid,
    [timeZone]
  );
  const zone =
    (zoneValid ? timeZone : undefined) ?? DateTime.local().zoneName ?? 'UTC';
  // Minute steps divide the hour, so every hour starts on a step; anything
  // else would break the wheel and the rounding of a new day's time.
  const stepValid = MINUTE_STEPS.includes(minuteStepProp);
  const minuteStep = stepValid ? minuteStepProp : 1;
  // Years stay within 1–9999, the range dates can be written and read in.
  const yearRange = useMemo(
    () => ({
      first: Math.max(1, Math.min(yearRangeProp.first, yearRangeProp.last)),
      last: Math.min(9999, Math.max(yearRangeProp.first, yearRangeProp.last)),
    }),
    [yearRangeProp.first, yearRangeProp.last]
  );
  useEffect(() => {
    if (!__DEV__) return;
    if (!zoneValid)
      console.warn(
        `rn-grid-date-time-picker: timeZone '${timeZone}' isn't a known zone; using '${zone}'.`
      );
    if (!stepValid)
      console.warn(
        `rn-grid-date-time-picker: minuteStep ${minuteStepProp} doesn't divide 60 (${MINUTE_STEPS.join(', ')}); using 1.`
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- warns once per bad prop value
  }, [timeZone, minuteStepProp]);
  const isInline = presentation === 'inline';
  // Without a timeFormat prop, follow the locale's 12 / 24-hour clock.
  const localeTimeFormat = useMemo(() => deriveTimeFormat(loc), [loc]);
  const timeFormat = timeFormatProp ?? localeTimeFormat;

  // A custom adapter is read through a ref, so a new adapter object on every
  // render doesn't rebuild the draft being edited.
  const customAdapter = useRef<ValueAdapter | null>(null);
  customAdapter.current = typeof valueFormat === 'object' ? valueFormat : null;
  const adapterKey = typeof valueFormat === 'object' ? 'custom' : valueFormat;
  const adapter = useMemo((): ValueAdapter => {
    if (adapterKey !== 'custom') return resolveAdapter(adapterKey);
    return {
      // Stored values can be anything an API sends: a parse that throws reads as empty.
      parse: (raw, ctx) => {
        try {
          return customAdapter.current?.parse(raw, ctx) ?? null;
        } catch (e) {
          if (__DEV__)
            console.warn(
              `rn-grid-date-time-picker: valueFormat.parse threw for '${raw}'; reading it as empty.`,
              e
            );
          return null;
        }
      },
      format: (v, ctx) => customAdapter.current?.format(v, ctx) ?? '',
      formatUnchanged: (raw, ctx) => {
        const current = customAdapter.current;
        return current?.formatUnchanged
          ? current.formatUnchanged(raw, ctx)
          : raw;
      },
    };
  }, [adapterKey]);

  const {
    isOpen: sheetOpen,
    open,
    close: closePicker,
  } = useOpenPicker({
    disabled,
    readOnly,
    visible,
    onBeforeOpen,
    onOpen,
    onClose,
  });
  const isOpen = isInline || sheetOpen;
  const keyboardShown = useKeyboardFold(isOpen);
  const keyboardUp = keyboardShown && hideCalendarOnKeyboard;
  // The picker's own boxes that have focus. Inline, another field on the
  // screen can raise the keyboard, so the calendar folds only for these.
  const [focusedParts, setFocusedParts] = useState<Record<string, boolean>>({});
  const reportFocus = useCallback(
    (part: string, focused: boolean) =>
      setFocusedParts((prev) =>
        !!prev[part] === focused ? prev : { ...prev, [part]: focused }
      ),
    []
  );
  const ownFocus = Object.values(focusedParts).some(Boolean);
  const folded = keyboardUp && (!isInline || ownFocus);
  // Folded with no field above it, the first time row sits right under the title.
  const timeAtTop = folded && !isInline && sheetOptions?.showField === false;

  const rangeLayout = range?.layout ?? 'singleField';
  const multipleTimeMode = multiple?.timeMode ?? 'shared';
  const startsEmpty = newDayTime === 'empty';
  const draftOptions = useMemo((): DraftOptions => {
    return {
      type,
      zone,
      adapter,
      defaultTime: startsEmpty ? null : DEFAULT_TIME,
      multiple: {
        timeMode: multiple?.timeMode,
        maxSelections: multiple?.maxSelections,
      },
      range: {
        allowSameDay: range?.allowSameDay,
        reselect: range?.reselect,
        minDays: range?.minDays,
        maxDays: range?.maxDays,
      },
    };
  }, [
    type,
    zone,
    adapter,
    startsEmpty,
    multiple?.timeMode,
    multiple?.maxSelections,
    range?.allowSameDay,
    range?.reselect,
    range?.minDays,
    range?.maxDays,
  ]);
  const draft = usePickerDraft(mode, value, isOpen, draftOptions);
  const today = useTodayTick(zone, now);

  // Holidays for years not passed in are loaded once per year through `loadHolidays`.
  const [loadedHolidays, setLoadedHolidays] = useState<
    Record<number, string[]>
  >({});
  const requestedYears = useRef(new Set<number>());
  const loadHolidaysFor = useCallback(
    (year: number) => {
      const load = loadHolidays;
      if (!load || requestedYears.current.has(year)) return;
      requestedYears.current.add(year);
      load(year)
        .then((list) =>
          setLoadedHolidays((prev) => {
            return { ...prev, [year]: list };
          })
        )
        .catch(() => requestedYears.current.delete(year));
    },
    [loadHolidays]
  );
  // A month's grid also shows days of the months either side, and a Hijri
  // month can run from December into January, so a month at either end of a
  // year loads the year next to it too.
  const loadHolidaysAround = useCallback(
    (year: number, month: number) => {
      loadHolidaysFor(year);
      if (month >= 11 && year < yearRange.last) loadHolidaysFor(year + 1);
      if (month === 1 && year > yearRange.first) loadHolidaysFor(year - 1);
    },
    [loadHolidaysFor, yearRange.first, yearRange.last]
  );
  const holidays = useMemo(
    () => [...(holidaysProp ?? []), ...Object.values(loadedHolidays).flat()],
    [holidaysProp, loadedHolidays]
  );

  // Limits are worked out when the picker opens (the screen's own validation
  // after Confirm stays the final check).
  const weekdaysKey = disabledWeekdays?.join(',');
  // Limits built with `dependsOnNow` ("from now on") are rebuilt every minute
  // while the picker is open.
  const [minuteTick, setMinuteTick] = useState(0);
  const constraints = useMemo(() => {
    const nowDate = now?.() ?? new Date();
    // yearRange bounds the limits too, so days outside it are greyed.
    const limits = {
      minDate: later(minDate, { year: yearRange.first, month: 1, day: 1 }),
      maxDate: earlier(maxDate, { year: yearRange.last, month: 12, day: 31 }),
      disabledDates,
      enabledDates,
      timeBounds,
      disabledWeekdays,
      disableHolidays,
    };
    const zonedNow = DateTime.fromJSDate(nowDate).setZone(zone);
    return getConstraints
      ? getConstraints({
          type,
          timeZone: zone,
          now: nowDate,
          nowTime: { hour: zonedNow.hour, minute: zonedNow.minute },
          today,
          holidays,
          limits,
        })
      : createConstraints({
          type,
          timeZone: zone,
          now: nowDate,
          minDate: limits.minDate,
          maxDate: limits.maxDate,
          isDisabled: disabledDates,
          isEnabled: enabledDates,
          timeBounds,
          disabledWeekdays,
          holidays,
          disableHolidays,
        });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `isOpen`, `today` and `minuteTick` refresh the limits on open, at midnight and each minute; weekdays are compared by content
  }, [
    isOpen,
    today,
    minuteTick,
    type,
    zone,
    now,
    holidays,
    minDate,
    maxDate,
    disabledDates,
    enabledDates,
    timeBounds,
    weekdaysKey,
    disableHolidays,
    getConstraints,
    yearRange,
  ]);

  const followsClock = isOpen && constraints.dependsOnNow;
  useEffect(() => {
    if (!followsClock) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => {
      const ms = 60_000 - ((now?.() ?? new Date()).getTime() % 60_000);
      timer = setTimeout(() => {
        setMinuteTick((n) => n + 1);
        arm();
      }, ms);
      // Under Node (e.g. Jest) the timer must not keep the process alive.
      (timer as { unref?: () => void }).unref?.();
    };
    arm();
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- armed while open with a clock-bound limit
  }, [followsClock]);

  // A typed field that doesn't parse blocks Confirm, per field: one end of a
  // range can't hide the other end's problem.
  const [typingBlocks, setTypingBlocks] = useState<
    Partial<Record<'single' | RangeEnd, boolean>>
  >({});
  const typingBlocked = Object.values(typingBlocks).some(Boolean);
  const setTypingBlock = useCallback(
    (key: 'single' | RangeEnd, blocked: boolean) =>
      setTypingBlocks((prev) =>
        !!prev[key] === blocked ? prev : { ...prev, [key]: blocked }
      ),
    []
  );
  // Times typed before their day is picked; used when the day is tapped.
  const [pending, setPendingTimes] = useState<PendingTimes>({});
  const setPending = useCallback(
    (key: 'single' | RangeEnd, time: Time) =>
      setPendingTimes((prev) => {
        return { ...prev, [key]: time };
      }),
    []
  );
  const [timeIssue, setTimeIssue] = useState<TimeEntryIssue | null>(null);
  // Times are checked when Confirm is pressed, not while typing: each press
  // with a problem shows the time row's error.
  const [timeCheck, setTimeCheck] = useState(0);
  // The `validate` message and the value it was given for.
  const [validation, setValidation] = useState<{
    message: string;
    key: string;
  } | null>(null);
  const [wheelSpinning, setWheelSpinning] = useState(false);
  // From/To layout: the end that calendar taps fill. perDate: the day the time row edits.
  const [activeEnd, setActiveEnd] = useState<RangeEnd>('from');
  // From/To layout: a From or To field was tapped, so the next day tap edits that end only.
  const [endPicked, setEndPicked] = useState(false);
  const activateEnd = useCallback((end: RangeEnd) => {
    setActiveEnd(end);
    setEndPicked(true);
  }, []);
  const [activeDay, setActiveDay] = useState<CalendarDate | null>(null);
  const resetSelectionUi = useCallback(() => {
    // What was typed is gone with the selection, so nothing blocks Confirm.
    setTypingBlocks({});
    setPendingTimes({});
    setActiveEnd('from');
    setEndPicked(false);
    setActiveDay(null);
  }, []);
  // A day in the month the calendar last showed, so a switch to the other
  // calendar opens on the same days. Each open starts from the value again.
  const shownAnchor = useRef<CalendarDate | null>(null);
  const rememberAnchor = useCallback((day: CalendarDate) => {
    shownAnchor.current = day;
  }, []);
  // Opening or closing starts fresh: nothing edited, nothing blocked.
  useEffect(() => {
    shownAnchor.current = null;
    edited.current = false;
    setTypingBlocks({});
    setTimeCheck(0);
    setFocusedParts({});
    if (!isOpen) return;
    resetSelectionUi();
    setWheelSpinning(false);
    setRowPending({});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the picker opens or closes
  }, [isOpen]);

  // Times still being typed in a row (focus hasn't left the box): Confirm checks
  // and saves the draft with them applied, so the user needn't tap out first.
  const [rowPending, setRowPending] = useState<
    Record<string, { target: DraftTarget; time: Time } | undefined>
  >({});
  const onRowPending = useCallback(
    (rowKey: string, target: DraftTarget, time: Time | null) =>
      setRowPending((prev) => {
        if (!time && !prev[rowKey]) return prev;
        return { ...prev, [rowKey]: time ? { target, time } : undefined };
      }),
    []
  );
  const preview = useMemo(
    () =>
      Object.values(rowPending).reduce(
        (acc, p) => (p ? applyTime(acc, p.time, p.target) : acc),
        draft.draft
      ),
    [draft.draft, rowPending]
  );
  const previewIssue = validateDraft(preview, draftOptions);

  const d = draft.draft;
  // Once a calendar tap picks the date (both ends of a range), the sheet (or
  // the app's ScrollView around an inline picker) scrolls the time section
  // into view.
  const datePicked =
    d.mode === 'single'
      ? !!d.slot.value
      : d.mode === 'range'
        ? !!d.from.value && !!d.to.value
        : d.slots.length > 0;
  const {
    scrollRef,
    timeRef,
    request: revealTime,
  } = useScrollToTime(
    type !== 'datetime'
      ? false
      : isInline
        ? !!scrollToTimeRef
        : (sheetOptions?.scrollToTime ?? true),
    datePicked,
    isInline ? scrollToTimeRef : undefined
  );
  /** The values a draft would save, with a shared time applied. */
  const valuesOf = (dr: Draft): (DateTimeValue | null)[] => {
    if (dr.mode === 'single') return [dr.slot.value];
    if (dr.mode === 'range') return [dr.from.value, dr.to.value];
    const shared =
      type === 'datetime' && multipleTimeMode === 'shared'
        ? dr.sharedTime
        : null;
    return dr.slots.map((slot) =>
      slot.value && shared ? { ...slot.value, time: shared } : slot.value
    );
  };
  const draftValues = valuesOf(preview);
  // Reported to the parent: the time boxes' problem, else INCOMPLETE while a
  // date-time selection is started but can't be saved yet (a day with no time,
  // or a range with one end missing). 'instant' saves nothing then, so a
  // parent's own Apply would otherwise keep the last saved value.
  const unfinished =
    type === 'datetime' &&
    previewIssue === 'INCOMPLETE' &&
    draftValues.some((v) => v !== null);
  const reportedIssue = timeIssue ?? (unfinished ? 'INCOMPLETE' : null);
  const onTimeIssueRef = useRef(onTimeIssueChange);
  onTimeIssueRef.current = onTimeIssueChange;
  useEffect(() => {
    onTimeIssueRef.current?.(reportedIssue);
  }, [reportedIssue]);
  // A month or year pick stands for the whole period: it can be picked when any
  // day in it can (its saved first day may itself be outside the limits).
  const dayOff = (date: CalendarDate): boolean =>
    precision === 'month'
      ? !constraints.isMonthSelectable(date.year, date.month)
      : precision === 'year'
        ? !constraints.isYearSelectable(date.year)
        : constraints.dayStatus(date).disabled;
  const valueAllowed = (v: DateTimeValue): boolean =>
    precision === 'day' ? constraints.isValueAllowed(v) : !dayOff(v.date);
  // Days that can't be picked and time boxes left empty or half filled (a
  // saved time cleared, too) block Confirm; a time outside the day's limits
  // is only checked when Confirm is pressed, like the other time problems.
  const datesAllowed = draftValues.every((v) => !v || !dayOff(v.date));
  const timesAllowed = draftValues.every((v) => !v || valueAllowed(v));
  const timeBlocked = !!timeIssue || !timesAllowed;
  const canConfirm =
    !previewIssue &&
    datesAllowed &&
    timeIssue !== 'INCOMPLETE' &&
    !typingBlocked &&
    !wheelSpinning &&
    !confirmDisabled;

  const edited = useRef(false);
  // Read when Confirm is pressed or an edit is saved, so a new `validate` or
  // `onError` passed on a later render is the one that runs.
  const latest = useRef({ validate, onError, value });
  latest.current = { validate, onError, value };
  const valueKey = JSON.stringify(value ?? '');

  // A selection shows in both tabs (Gregorian and Hijri). It is saved with the
  // calendar on screen, and the on-screen field writes it in that calendar. A
  // saved value remembers its calendar; one from outside counts as picked in
  // the calendar the picker opens on.
  // The saved value as a draft, for the on-screen field and for comparing
  // values by what they hold.
  const saved = useMemo(
    () => createDraft(mode, value, draftOptions),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the value is compared by content (`valueKey`)
    [valueKey, mode, draftOptions]
  );
  /** A draft's days and times, so a value written another way ({to, from}) still matches. */
  const contentOf = (dr: Draft): string => JSON.stringify(valuesOf(dr));
  const savedContent = contentOf(saved);
  const savedSystemRef = useRef<{
    content: string;
    system: 'gregory' | 'hijri';
  } | null>(null);
  const savedSystem =
    savedSystemRef.current?.content === savedContent
      ? savedSystemRef.current.system
      : outsideSystem;
  const hasSaved = valuesOf(saved).some((v) => v !== null);
  // Each open starts on the tab the saved value was saved with; with no value,
  // on dualDefaultTab.
  useEffect(
    () => setDualTab(hasSaved ? savedSystem : dualDefaultTab),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- on open and on a new dualDefaultTab, not on every save
    [isOpen, dualDefaultTab]
  );
  /** Saves a value: with the calendar it was picked in, when one can be Hijri. */
  const emitChange = useCallback(
    (wire: PickerValue, picked: 'gregory' | 'hijri') => {
      savedSystemRef.current = {
        content: contentOf(createDraft(mode, wire, draftOptions)),
        system: picked,
      };
      if (hijriInPlay) onChange(wire, { calendarSystem: picked });
      else onChange(wire);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- contentOf reads only `type` and the options listed
    [hijriInPlay, onChange, mode, draftOptions]
  );

  /**
   * Whether a draft can be saved as it stands: complete, every day allowed,
   * every time allowed and on the minute step, and nothing being typed or
   * spun that doesn't parse yet.
   */
  const canSave = (dr: Draft): boolean =>
    !validateDraft(dr, draftOptions) &&
    valuesOf(dr).every(
      (v) =>
        !v ||
        (!dayOff(v.date) &&
          valueAllowed(v) &&
          (type !== 'datetime' ||
            !v.time ||
            checkTime(v.time, {
              minuteStep,
              bounds: constraints.timeBounds(v.date),
            }) === null))
    ) &&
    !typingBlocked &&
    !wheelSpinning &&
    !confirmDisabled;

  // Every save: Confirm, an 'instant' edit (onConfirm is added by `confirm`),
  // with the calendar on screen.
  const commit = useCallback(
    (wire: PickerValue) => {
      emitChange(wire, shownSystem);
      onBlur?.();
    },
    [emitChange, shownSystem, onBlur]
  );

  const confirm = useCallback(() => {
    if (!canConfirm) return;
    const { validate: check, onError: report, value: current } = latest.current;
    if (timeBlocked) {
      setTimeCheck((n) => n + 1);
      report?.(timeIssue ?? 'TIME_NOT_ALLOWED', current);
      return;
    }
    const wire = draftToWire(preview, draftOptions);
    const message = check?.(wire);
    if (message) {
      setValidation({ message, key: JSON.stringify(wire) });
      report?.('VALIDATION', wire);
      return;
    }
    commit(wire);
    onConfirm?.(wire);
    edited.current = false;
    if (!isInline) closePicker();
  }, [
    canConfirm,
    timeBlocked,
    timeIssue,
    commit,
    onConfirm,
    preview,
    draftOptions,
    isInline,
    closePicker,
  ]);

  const clearValue = useCallback(() => {
    draft.clear();
    resetSelectionUi();
    edited.current = false;
    emitChange('', shownSystem);
  }, [draft, emitChange, shownSystem, resetSelectionUi]);

  const clearDraft = useCallback(() => {
    edited.current = true;
    draft.clear();
    resetSelectionUi();
  }, [draft, resetSelectionUi]);

  // × in the field above the calendar. 'instant' saves every edit, so it
  // clears the saved value too (once; an empty value isn't saved again).
  const clearInSheet = useCallback(() => {
    if (commitMode === 'instant' && hasSaved) clearValue();
    else clearDraft();
  }, [commitMode, hasSaved, clearValue, clearDraft]);

  // Opening or closing starts without the last `validate` message.
  useEffect(() => setValidation(null), [isOpen]);

  // commitMode 'instant': every complete, allowed edit is saved without a
  // Confirm press, but only while open (closing discards, as with Confirm),
  // and only what the draft holds: a time still being typed isn't saved yet.
  // An edit equal to the saved value isn't saved again; one `validate`
  // rejected waits until the selection or the saved value changes. A tab
  // change the user makes saves the selection again with the new calendar.
  const lastRejected = useRef<string | null>(null);
  // The last value saved: not saved again while the parent's `value` catches
  // up (a slow store, a server round trip) or when it never does.
  const lastEmitted = useRef<string | null>(null);
  useEffect(() => {
    lastRejected.current = null;
    lastEmitted.current = null;
  }, [valueKey, isOpen]);
  // The field in the sheet saves once typing there is done (focus leaves it),
  // so 09:30 isn't saved as 09:00 and 09:03 on the way.
  const sheetTyping = !!(
    focusedParts.value ||
    focusedParts['value-from'] ||
    focusedParts['value-to']
  );
  /** Saves the draft in instant mode; `typingDone` once the sheet's field is left. */
  const saveInstant = (typingDone: boolean) => {
    if (commitMode !== 'instant' || !isOpen || !edited.current) return;
    if (!typingDone || timeIssue || !canSave(draft.draft)) return;
    const wire = draft.toWire();
    const key = JSON.stringify(wire);
    const sent = `${shownSystem} ${key}`;
    if (key === lastRejected.current || sent === lastEmitted.current) return;
    // The same dates in the same calendar aren't saved again; the same dates
    // with the other tab on screen are.
    const unchanged =
      key === valueKey || contentOf(draft.draft) === savedContent;
    if (unchanged && shownSystem === savedSystem) return;
    const message = latest.current.validate?.(wire);
    if (message) {
      lastRejected.current = key;
      setValidation({ message, key });
      latest.current.onError?.('VALIDATION', wire);
      return;
    }
    lastEmitted.current = sent;
    commit(wire);
  };
  // Only typing waits for the field to be left; a tap is a finished edit.
  const typedLast = useRef(false);
  useEffect(
    () => saveInstant(!sheetTyping || !typedLast.current),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- when the draft or what blocks it changes, not when callbacks are re-created
    [
      commitMode,
      isOpen,
      sheetTyping,
      draft.draft,
      shownSystem,
      timeIssue,
      typingBlocked,
      wheelSpinning,
      confirmDisabled,
      constraints,
    ]
  );
  // Closing while the sheet's field still has focus ends the typing: an
  // instant picker saves what was typed before it closes.
  const saveInstantRef = useRef(saveInstant);
  saveInstantRef.current = saveInstant;
  const close = useCallback(() => {
    saveInstantRef.current(true);
    closePicker();
  }, [closePicker]);

  // A typed date with no time yet gets one the way a tapped day does: the fixed
  // newDayTime, else a time already typed in the time row, else now (or none).
  const withFilledTime = (
    parsed: ParsedSegments,
    key: 'single' | RangeEnd
  ): DateTimeValue | null =>
    parsed.value ??
    (parsed.dateOnly
      ? {
          date: parsed.dateOnly,
          time: fixedTime ?? pending[key] ?? newTime(),
        }
      : null);

  const onSheetTyped = (parsed: ParsedSegments) => {
    edited.current = true;
    typedLast.current = true;
    const typed = withFilledTime(parsed, 'single');
    setTypingBlock('single', !parsed.isEmpty && !typed);
    if (typed) draft.setValue(typed, 'single');
    else if (parsed.isEmpty) draft.clear();
  };

  const onRangeTyped = (end: RangeEnd, parsed: ParsedSegments) => {
    edited.current = true;
    typedLast.current = true;
    const typed = withFilledTime(parsed, end);
    setTypingBlock(end, !parsed.isEmpty && !typed);
    if (typed || parsed.isEmpty) draft.setValue(typed, end);
  };

  // A fixed time for every newly picked day (wins over a typed time and over "now").
  const fixedTime = typeof newDayTime === 'object' ? newDayTime : null;

  // A day picked on an empty date-time starts at the current time, moved up to
  // the next allowed minute step. An existing time is kept.
  const nowTime = useCallback((): Time => {
    const current = DateTime.fromJSDate(now?.() ?? new Date()).setZone(zone);
    const step = Math.max(1, minuteStep);
    const minutes = current.hour * 60 + Math.ceil(current.minute / step) * step;
    const capped = Math.min(minutes, 23 * 60 + 60 - step);
    return { hour: Math.floor(capped / 60), minute: capped % 60 };
  }, [now, zone, minuteStep]);
  /** A new day's time when nothing fixed or typed: now, or none with newDayTime 'empty'. */
  const newTime = useCallback(
    (): Time | null => (startsEmpty ? null : nowTime()),
    [startsEmpty, nowTime]
  );

  // A range end picked on the start's day starts an hour after the start (at
  // most the day's latest allowed time, or its last step), so the range isn't
  // out of order before the user has touched the time.
  // A time typed for the end before its day is kept as typed.
  const endTimeFor = (
    from: DateTimeValue | null,
    day: CalendarDate,
    typed: Time | null | undefined
  ): Time | null => {
    if (!fixedTime && typed) return typed;
    const time = fixedTime ?? newTime();
    if (!time || !from?.time || !isSameDay(from.date, day)) return time;
    const start = from.time.hour * 60 + from.time.minute;
    if (time.hour * 60 + time.minute > start) return time;
    // Within the day's allowed hours when it has them.
    const max = constraints.timeBounds(day)?.max;
    const last = max
      ? max.hour * 60 + max.minute
      : 24 * 60 - Math.max(1, minuteStep);
    const end = Math.min(start + 60, last);
    return { hour: Math.floor(end / 60), minute: end % 60 };
  };

  const onSelectDay = useCallback(
    (day: CalendarDate) => {
      edited.current = true;
      typedLast.current = false;
      // A multiple picker scrolls for its first date only, so more can be picked.
      if (d.mode !== 'multiple' || d.slots.length === 0) revealTime();
      if (d.mode === 'range') {
        if (rangeLayout === 'fromTo') {
          setEndPicked(false);
          // A full range: the tap starts a new one (or moves the nearest end).
          if (!endPicked && d.from.value && d.to.value) {
            const moveNearest = range?.reselect === 'moveNearestEnd';
            const nearest: RangeEnd =
              Math.abs(daysBetween(d.from.value.date, day)) <
              Math.abs(daysBetween(d.to.value.date, day))
                ? 'from'
                : 'to';
            const end = moveNearest ? nearest : 'from';
            setTypingBlock('from', false);
            setTypingBlock('to', false);
            // A new range keeps the old end time for the end picked next.
            if (!moveNearest && d.to.value.time)
              setPending('to', d.to.value.time);
            draft.selectDay(day, fixedTime ?? pending[end] ?? newTime());
            setActiveEnd(moveNearest ? nearest : 'to');
            return;
          }
          // Choosing the end after a start tap: a day before the start moves the start.
          const end1: RangeEnd =
            activeEnd === 'to' &&
            !endPicked &&
            d.from.value &&
            compareCalendarDates(day, d.from.value.date) < 0
              ? 'from'
              : activeEnd;
          // The tapped day replaces whatever was typed in this end only.
          setTypingBlock(end1, false);
          draft.setRangeEnd(
            day,
            end1,
            end1 === 'to'
              ? endTimeFor(d.from.value, day, pending.to)
              : (fixedTime ?? pending.from ?? newTime())
          );
          // The start tapped again where a range can't be one day deselects
          // it, so the next tap picks the start again.
          const deselects =
            end1 === 'to' &&
            !sameDayRangeOk(draftOptions) &&
            isSameDay(d.from.value?.date, day);
          if (activeEnd === 'from') setActiveEnd('to');
          else if (deselects) setActiveEnd('from');
          return;
        }
        // The single field: the first tap is the start, the next one the end.
        const startsOver =
          !d.from.value ||
          (!!d.to.value && range?.reselect !== 'moveNearestEnd');
        const end: RangeEnd = startsOver ? 'from' : 'to';
        setTypingBlock('single', false);
        // A new range keeps the old end time for the end picked next.
        if (startsOver && d.to.value?.time) setPending('to', d.to.value.time);
        draft.selectDay(
          day,
          end === 'to' && !d.to.value
            ? endTimeFor(d.from.value, day, pending.to)
            : (fixedTime ?? pending[end] ?? newTime())
        );
        return;
      }
      if (d.mode === 'multiple') {
        const perDate = type === 'datetime' && multipleTimeMode === 'perDate';
        const picked = d.slots.some((slot) => isSameDay(slot.value?.date, day));
        // perDate: a tap on a picked day first makes it the one the time row edits.
        if (perDate && picked && !isSameDay(activeDay, day)) {
          setActiveDay(day);
          return;
        }
        draft.selectDay(day, fixedTime ?? newTime());
        if (perDate) setActiveDay(picked ? null : day);
        return;
      }
      setTypingBlock('single', false);
      draft.selectDay(day, fixedTime ?? pending.single ?? newTime());
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- valuesOf reads only `d` and props listed here
    [
      d,
      draft,
      newTime,
      rangeLayout,
      activeEnd,
      activeDay,
      fixedTime,
      pending,
      setPending,
      range?.reselect,
      type,
      multipleTimeMode,
      setTypingBlock,
      endPicked,
      draftOptions,
      minuteStep,
      constraints,
      revealTime,
    ]
  );

  // The calendar gets a tap handler that never changes, so its memoized day
  // cells don't all redraw on every tap; it calls the current one.
  const selectDayRef = useRef(onSelectDay);
  selectDayRef.current = onSelectDay;
  const onSelectDayStable = useCallback(
    (day: CalendarDate) => selectDayRef.current(day),
    []
  );

  // Greying that depends on what's picked: range length, From/To order, the multiple cap.
  const calendarConstraints = useMemo(() => {
    if (d.mode === 'range') {
      // A full From/To range greys nothing: the next tap starts a new one.
      const choosingEnd =
        rangeLayout === 'fromTo'
          ? activeEnd === 'to' && (endPicked || !d.to.value)
          : !!d.from.value && !d.to.value;
      return withSelectionRules(constraints, {
        rangeStart: choosingEnd ? d.from.value?.date : null,
        minDays: range?.minDays,
        maxDays: range?.maxDays,
        // Only an end chosen from the To field can't go before the start.
        blockBeforeStart: rangeLayout === 'fromTo' && endPicked,
      });
    }
    if (d.mode === 'multiple') {
      const max = multiple?.maxSelections;
      return withSelectionRules(constraints, {
        maxReached: max !== undefined && d.slots.length >= max,
        isSelected: (day) =>
          d.slots.some((slot) => isSameDay(slot.value?.date, day)),
      });
    }
    return constraints;
  }, [
    constraints,
    d,
    rangeLayout,
    activeEnd,
    endPicked,
    range?.minDays,
    range?.maxDays,
    multiple?.maxSelections,
  ]);

  const selection: CalendarSelection =
    draft.draft.mode === 'single'
      ? { kind: 'single', day: draft.draft.slot.value?.date ?? null }
      : draft.draft.mode === 'range'
        ? {
            kind: 'range',
            from: draft.draft.from.value?.date ?? null,
            to: draft.draft.to.value?.date ?? null,
          }
        : {
            kind: 'multiple',
            days: draft.draft.slots.flatMap((slot) =>
              slot.value ? [slot.value.date] : []
            ),
            joinConsecutive: multiple?.joinConsecutive,
          };

  // emptyState 'locked' with no day to pick: the time rows lock with the calendar.
  const lockedEmpty = useMemo(
    () =>
      emptyState === 'locked' && constraints.firstSelectable(today) === null,
    [emptyState, constraints, today]
  );

  // Tell the screen once per open when no day can be picked at all.
  const reportedEmpty = useRef(false);
  useEffect(() => {
    if (!isOpen) {
      reportedEmpty.current = false;
      return;
    }
    if (!reportedEmpty.current && constraints.firstSelectable(today) === null) {
      reportedEmpty.current = true;
      latest.current.onError?.('NOTHING_SELECTABLE', latest.current.value);
    }
  }, [isOpen, constraints, today]);

  const handleVisibleMonth = useCallback(
    (year: number, month: number) => {
      loadHolidaysAround(year, month);
      onVisibleMonthChange?.(year, month);
    },
    [loadHolidaysAround, onVisibleMonthChange]
  );
  useEffect(() => {
    if (!isOpen) return;
    const anchor =
      (selection.kind === 'single' ? selection.day : null) ?? today;
    loadHolidaysAround(anchor.year, anchor.month);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per open
  }, [isOpen]);

  // The on-screen field saves when typing pauses (focus leaves it, or its last
  // box fills, or AM/PM is switched after that), so 09:30 isn't saved as 09:03
  // on the way. It runs the same checks as Confirm and shows their message
  // under the field; an emptied field clears the value, and an unchanged one
  // saves nothing.
  const [triggerError, setTriggerError] = useState('');
  useEffect(() => setTriggerError(''), [valueKey]);
  const onTriggerTyped = (parsed: ParsedSegments) => {
    if (parsed.isEmpty) {
      setTriggerError('');
      if (savedSingle) clearValue();
      return;
    }
    const typed = parsed.value;
    // An unfinished entry shows the field's own error.
    if (!typed) return;
    if (savedSingle && sameValue(typed, savedSingle)) {
      setTriggerError('');
      return;
    }
    const typedDayOff = dayOff(typed.date);
    if (typedDayOff || !valueAllowed(typed)) {
      setTriggerError(
        typedDayOff ? strings.errorNotAllowed : strings.errorTimeNotAllowed
      );
      return;
    }
    if (type === 'datetime' && typed.time) {
      const issue = checkTime(typed.time, {
        minuteStep,
        bounds: constraints.timeBounds(typed.date),
      });
      if (issue) {
        setTriggerError(
          issue === 'OFF_STEP'
            ? strings.errorMinuteStep(minuteStep)
            : strings.errorTimeNotAllowed
        );
        return;
      }
    }
    const wire = adapter.format(typed, { type, timeZone: zone });
    if (!wire) return;
    const message = latest.current.validate?.(wire);
    if (message) {
      setTriggerError(message);
      latest.current.onError?.('VALIDATION', wire);
      return;
    }
    setTriggerError('');
    // Typing keeps the calendar the saved value was picked in.
    emitChange(wire, savedSystem);
    onBlur?.();
  };

  /** A value's date in the calendar it was picked in: Hijri text, or none for the dateFormat. */
  const dateTextFor = (
    picked: 'gregory' | 'hijri'
  ): DateTextFormatter | undefined =>
    picked === 'hijri'
      ? (v) =>
          hijriDateText(v.date, hijriLocale) ?? formatDateText(v, dateFormat)
      : undefined;
  // The calendar the on-screen field writes the saved value in.
  const fieldSystem = fieldCalendar === 'gregory' ? 'gregory' : savedSystem;
  const savedDateText = dateTextFor(fieldSystem);
  const draftDateText = dateTextFor(shownSystem);
  const savedStrings = stringsFor(fieldSystem);
  // The texts inside the picker, its error messages too, follow the tab on
  // screen; the on-screen field's keep `strings`.
  const shownStrings = stringsFor(shownSystem);
  const sheetPlaceholder =
    (shownSystem === 'hijri' && sheetOptions?.hijriFieldPlaceholder) ||
    sheetOptions?.fieldPlaceholder;

  // What the on-screen field shows: the saved value, never the draft.
  const savedSingle = saved.mode === 'single' ? saved.slot.value : null;
  const savedText =
    saved.mode === 'range'
      ? formatRangeText(
          saved.from.value,
          saved.to.value,
          type,
          dateFormat,
          timeFormat,
          strings.rangeSeparator,
          savedDateText,
          savedStrings
        )
      : saved.mode === 'multiple'
        ? formatMultipleText(
            saved.slots.map((slot) => slot.value),
            type,
            dateFormat,
            timeFormat,
            savedDateText,
            savedStrings
          )
        : precision !== 'day'
          ? periodText(savedSingle)
          : undefined;
  const periodPlaceholder =
    precision === 'year'
      ? strings.placeholderYear
      : precision === 'month'
        ? // 'MM-YYYY', with the date format's own separator ('MM/YYYY' for 'dd/MM/yyyy').
          `${strings.placeholderMonth}${dateFormat.replace(/dd|MM|yyyy/g, '').charAt(0) || '-'}${strings.placeholderYear}`
        : undefined;

  // The time a custom renderTimeRow edits, and how it sets it (the same
  // targets as the built-in rows).
  const multipleTarget: DraftTarget | null =
    d.mode !== 'multiple'
      ? null
      : multipleTimeMode === 'shared'
        ? 'shared'
        : activeDay
          ? { day: activeDay }
          : null;
  const draftTime: Time | null =
    d.mode === 'single'
      ? (d.slot.value?.time ?? pending.single ?? null)
      : d.mode === 'multiple'
        ? multipleTarget === 'shared'
          ? d.sharedTime
          : (d.slots.find((slot) => isSameDay(slot.value?.date, activeDay))
              ?.value?.time ?? null)
        : null;
  const setDraftTime = (time: Time, end?: RangeEnd) => {
    edited.current = true;
    if (d.mode === 'single') {
      if (d.slot.value) draft.setTime(time, 'single');
      else setPending('single', time);
      return;
    }
    if (d.mode === 'range') {
      const which =
        end ??
        (rangeLayout === 'fromTo' ? activeEnd : d.to.value ? 'to' : 'from');
      if (d[which].value) draft.setTime(time, which);
      else setPending(which, time);
      return;
    }
    if (multipleTarget) draft.setTime(time, multipleTarget);
  };

  const state: PickerState = {
    type,
    mode,
    value,
    displayText: digitsFor(fieldSystem)(
      savedText ??
        formatValueText(
          savedSingle,
          type,
          dateFormat,
          timeFormat,
          savedDateText,
          savedStrings
        )
    ),
    disabled,
    readOnly,
    isOpen,
    folded,
    canConfirm,
    open,
    close,
    confirm,
    clear: clearValue,
    time: type === 'datetime' ? draftTime : null,
    rangeTimes:
      type === 'datetime' && d.mode === 'range'
        ? {
            from: d.from.value?.time ?? pending.from ?? null,
            to: d.to.value?.time ?? pending.to ?? null,
          }
        : null,
    setTime: setDraftTime,
    tokens,
    strings,
  };
  const sheetValue =
    draft.draft.mode === 'single' ? draft.draft.slot.value : null;
  // A time outside the limits is explained under the time row, not here.
  const notAllowedError =
    sheetOptions?.showNotAllowedError === false
      ? ''
      : shownStrings.errorNotAllowed;
  const sheetValueError =
    sheetValue && dayOff(sheetValue.date) ? notAllowedError : '';

  let rangeError = '';
  if (d.mode === 'range' && d.from.value && d.to.value) {
    const length = daysBetween(d.from.value.date, d.to.value.date) + 1;
    if (
      constraints.dayStatus(d.from.value.date).disabled ||
      constraints.dayStatus(d.to.value.date).disabled
    )
      rangeError = notAllowedError;
    else if (previewIssue === 'RANGE_ORDER')
      rangeError = shownStrings.errorRangeOrder;
    else if (previewIssue === 'RANGE_LENGTH')
      rangeError =
        range?.minDays !== undefined && length < range.minDays
          ? shownStrings.errorRangeTooShort(range.minDays)
          : shownStrings.errorRangeTooLong(range?.maxDays ?? length);
  }

  const fieldCommon = {
    type,
    dateFormat,
    timeFormat,
    yearRange,
    renderLabel,
    icons,
    iconProps,
    tokens,
    styles,
    strings,
  };

  const trigger =
    !showField || isInline ? null : renderField ? (
      renderField(state)
    ) : (
      <ValueField
        {...fieldCommon}
        strings={savedStrings}
        errorStrings={strings}
        value={savedSingle}
        displayText={savedText}
        dateText={savedDateText}
        allowTyping={
          mode === 'single' && precision === 'day' && allowFieldTyping
        }
        onTypingDone={onTriggerTyped}
        onTyped={() => setTriggerError('')}
        onPress={open}
        allowClear={allowClear}
        onClear={clearValue}
        label={label}
        isMandatory={isMandatory}
        placeholder={placeholder ?? periodPlaceholder}
        helperText={helperText}
        instruction={instruction}
        renderInstruction={renderInstruction}
        errorMessage={triggerError || errorMessage}
        disabled={disabled}
        readOnly={readOnly}
        testID={testID ? `${testID}-trigger` : undefined}
      />
    );

  // With the field hidden, its error still shows above the calendar.
  const sheetFieldError =
    (mode === 'single'
      ? sheetValueError
      : d.mode === 'range'
        ? rangeError
        : undefined) || (isInline ? errorMessage : undefined);
  // The calendar icon at the end of the field above the calendar (sheet.fieldIcon).
  const sheetIcon = sheetOptions?.fieldIcon ? undefined : null;
  const sheetField =
    sheetOptions?.showField === false ? (
      <FieldMessages
        error={sheetFieldError || undefined}
        tokens={tokens}
        styles={styles}
        testID={testID ? `${testID}-value` : undefined}
      />
    ) : mode === 'single' ? (
      <ValueField
        {...fieldCommon}
        strings={shownStrings}
        errorStrings={shownStrings}
        value={sheetValue}
        displayText={precision !== 'day' ? periodText(sheetValue) : undefined}
        dateText={draftDateText}
        placeholder={sheetPlaceholder ?? periodPlaceholder}
        allowTyping={allowTyping && precision === 'day'}
        onTyped={onSheetTyped}
        onFocusChange={(f) => reportFocus('value', f)}
        allowClear={allowClear}
        onClear={clearInSheet}
        errorMessage={sheetValueError || (isInline ? errorMessage : undefined)}
        icon={sheetIcon}
        active
        testID={testID ? `${testID}-value` : undefined}
      />
    ) : d.mode === 'range' ? (
      <RangeFields
        {...fieldCommon}
        strings={shownStrings}
        errorStrings={shownStrings}
        layout={rangeLayout}
        dateText={draftDateText}
        showIcon={sheetOptions?.fieldIcon}
        from={d.from.value}
        to={d.to.value}
        placeholder={sheetPlaceholder}
        activeEnd={activeEnd}
        onActivate={activateEnd}
        allowTyping={allowTyping}
        onTyped={onRangeTyped}
        onFocusChange={(end, f) => reportFocus(`value-${end}`, f)}
        allowClear={allowClear}
        onClear={clearInSheet}
        errorMessage={rangeError || (isInline ? errorMessage : undefined)}
        disabled={disabled}
        testID={testID}
      />
    ) : d.mode === 'multiple' ? (
      <ValueField
        {...fieldCommon}
        strings={shownStrings}
        value={null}
        displayText={formatMultipleText(
          draftValues,
          type,
          dateFormat,
          timeFormat,
          draftDateText,
          shownStrings
        )}
        placeholder={sheetPlaceholder}
        allowClear={allowClear}
        onClear={clearInSheet}
        errorMessage={isInline ? errorMessage : undefined}
        icon={sheetIcon}
        active
        testID={testID ? `${testID}-value` : undefined}
      />
    ) : null;

  const systemLabels: Record<CalendarSystem, string> = {
    gregory: strings.calendarGregorian ?? DEFAULT_STRINGS.calendarGregorian,
    hijri: strings.calendarHijri ?? DEFAULT_STRINGS.calendarHijri,
    dual: strings.calendarDual ?? DEFAULT_STRINGS.calendarDual,
  };
  const systemA11yLabel =
    strings.a11yCalendarSystem ?? DEFAULT_STRINGS.a11yCalendarSystem;
  // A calendar or tab the user picks is an edit: 'instant' saves the selection
  // again with that calendar.
  const chooseSystem = (next: CalendarSystem) => {
    if (next === system) return;
    edited.current = true;
    setChosenSystem(next);
    if (next === 'dual') setDualTab(dualDefaultTab);
    echo.current = next;
    onCalendarSystemChange?.(next);
  };
  const chooseTab = (next: 'gregory' | 'hijri') => {
    edited.current = true;
    setDualTab(next);
  };
  const calendarSwitchNode = !switchSystems ? null : renderCalendarSwitch ? (
    renderCalendarSwitch({
      systems: switchSystems,
      selected: system,
      onSelect: chooseSystem,
      tokens,
      strings,
    })
  ) : (
    <CalendarSwitch
      variant="switch"
      options={switchSystems.map((v) => {
        return { value: v, label: systemLabels[v] };
      })}
      selected={system}
      onSelect={chooseSystem}
      accessibilityLabel={systemA11yLabel}
      tokens={tokens}
      styles={styles}
      testID={testID ? `${testID}-calendar-switch` : undefined}
    />
  );
  const dualTabs =
    system !== 'dual' ? null : (
      <CalendarSwitch
        variant="tabs"
        options={[
          { value: 'gregory', label: systemLabels.gregory },
          { value: 'hijri', label: systemLabels.hijri },
        ]}
        selected={dualTab}
        onSelect={chooseTab}
        accessibilityLabel={systemA11yLabel}
        tokens={tokens}
        styles={styles}
        testID={testID ? `${testID}-dual-tabs` : undefined}
      />
    );
  // The Hijri tab lays out its calendar and time rows right to left; the
  // wrapper always renders, so a tab change doesn't remount the time boxes.
  const hijriShown = shownSystem === 'hijri';
  const mirrored = (node: React.ReactNode) =>
    node == null ? null : (
      <RtlContext.Provider value={hijriShown || null}>
        <View style={hijriShown ? RTL : undefined}>{node}</View>
      </RtlContext.Provider>
    );
  // Another calendar opens on the days the last one showed, else where the
  // picker would open.
  const calendarAnchor = shownAnchor.current ?? initialVisibleDate;

  const calendar = (
    <View style={folded ? FOLDED : undefined}>
      {calendarSwitchNode}
      {dualTabs}
      {mirrored(
        <Calendar
          key={shownSystem}
          constraints={calendarConstraints}
          today={today}
          initialVisibleDate={calendarAnchor}
          selection={selection}
          onSelectDay={onSelectDayStable}
          firstDayOfWeek={firstDayOfWeek}
          showOutsideDays={showOutsideDays}
          showHolidays={showHolidays}
          yearRange={yearRange}
          locale={shownSystem === 'hijri' ? hijriLocale : loc}
          calendarSystem={shownSystem}
          initialView={initialView}
          precision={precision}
          enableMonthSwipe={enableMonthSwipe}
          showToday={showToday}
          onVisibleMonthChange={handleVisibleMonth}
          onAnchorChange={rememberAnchor}
          renderDay={renderDay}
          renderWeekday={renderWeekday}
          renderMonthChip={renderMonthChip}
          renderMonthChipFade={renderMonthChipFade}
          renderYearCell={renderYearCell}
          renderMonthCell={renderMonthCell}
          renderEmptyState={renderEmptyState}
          emptyState={emptyState}
          icons={icons}
          iconProps={iconProps}
          tokens={tokens}
          styles={styles}
          strings={stringsFor(shownSystem)}
          testID={testID}
        />
      )}
    </View>
  );

  const timeRow =
    type !== 'datetime' ? null : renderTimeRow ? (
      renderTimeRow(state)
    ) : (
      <TimeRows
        draft={d}
        setTime={draft.setTime}
        pending={pending}
        setPending={setPending}
        onEdit={() => {
          edited.current = true;
        }}
        rangeLayout={rangeLayout}
        activeEnd={activeEnd}
        multipleTimeMode={multipleTimeMode}
        activeDay={activeDay}
        constraints={constraints}
        input={timeInput}
        timeFormat={timeFormat}
        minuteStep={minuteStep}
        dateFormat={dateFormat}
        disabled={disabled || readOnly || lockedEmpty}
        onIssueChange={setTimeIssue}
        showError={sheetOptions?.showTimeErrors !== false}
        issueCheck={commitMode === 'instant' ? undefined : timeCheck}
        onSpinChange={setWheelSpinning}
        onFocusChange={(row, f) => reportFocus(`time-${row}`, f)}
        onPendingChange={onRowPending}
        timeRowDate={timeRowDate}
        renderTimeLabel={renderTimeLabel}
        dateText={draftDateText}
        tokens={tokens}
        styles={styles}
        strings={stringsFor(shownSystem)}
        testID={testID}
        atTop={timeAtTop}
        hideLines={keyboardShown}
      />
    );

  // Shown while the selection is still the one it was given for.
  const validationMessage =
    validation &&
    (validation.key === JSON.stringify(draft.toWire()) ||
      validation.key === JSON.stringify(draftToWire(preview, draftOptions)))
      ? validation.message
      : null;

  // The field, the calendar and the time rows follow the tab that shows.
  const sheetContent = (
    <>
      <NumeralsContext.Provider value={digitsFor(shownSystem)}>
        {sheetField}
        {calendar}
      </NumeralsContext.Provider>
      {timeRow == null ? null : (
        // Measured for the scroll to the time (sheet.scrollToTime).
        <View
          ref={timeRef}
          collapsable={false}
          testID={testID ? `${testID}-time-section` : undefined}
        >
          <NumeralsContext.Provider value={digitsFor(shownSystem)}>
            {mirrored(timeRow)}
          </NumeralsContext.Provider>
        </View>
      )}
      {validationMessage ? (
        <FieldMessages
          error={validationMessage}
          tokens={tokens}
          styles={{
            ...styles,
            errorText: [styles?.errorText, styles?.validationText],
          }}
          testID={testID ? `${testID}-validation` : undefined}
        />
      ) : null}
    </>
  );

  return (
    <NumeralsContext.Provider value={digitsFor(fieldSystem)}>
      {trigger}
      <PickerContainer
        presentation={presentation}
        isOpen={isOpen}
        onRequestClose={close}
        renderSheet={renderSheet}
        sheet={sheetOptions}
        scrollRef={scrollRef}
        state={state}
        header={header}
        title={title ?? (isInline ? undefined : strings.titleDate)}
        onReset={onReset}
        bodyTop={bodyTop}
        bodyBottom={bodyBottom}
        footer={footer}
        confirmLabel={stringsFor(shownSystem).confirm}
        confirmDisabled={!canConfirm}
        onConfirm={confirm}
        styles={styles}
        testID={testID}
      >
        {sheetContent}
      </PickerContainer>
    </NumeralsContext.Provider>
  );
};

export default DateTimePicker;
