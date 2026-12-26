/**
 * BunkMate — Smart Attendance & Bunk Planner
 * Pure vanilla JavaScript application logic
 * Total-Semester-Classes Based Attendance Model
 * Supports Independent Theory & Lab Attendance Components
 */

(function () {
  'use strict';

  /* ==========================================================================
     1. State Management & Storage
     ========================================================================== */
  const STORAGE_KEYS = {
    SUBJECTS: 'bunkmate_subjects',
    TIMETABLE: 'bunkmate_timetable',
    SETTINGS: 'bunkmate_settings',
    HISTORY: 'bunkmate_history',
    RECORDED_DATES: 'bunkmate_recorded_dates',
    READ_NOTIFICATIONS: 'bunkmate_read_notifications',
    CALENDAR_SESSIONS: 'bunkmate_calendar_sessions',
    ACADEMIC_EVENTS: 'bunkmate_academic_events',
    TIMETABLE_FINALIZED: 'bunkmate_timetable_finalized',
    TIMETABLE_SHOW_SUNDAY: 'bunkmate_timetable_show_sunday',
    SEMESTER_SETTINGS: 'bunkmate_semester_settings',
    SETUP_COMPLETED: 'bunkmate_setup_completed',
    APP_MODE: 'bunkmate_app_mode',
    SIDEBAR_STATE: 'bunkmate_sidebar_state',
    SENT_REMINDERS: 'bunkmate_sent_reminders',
    HOLIDAY_PREFS: 'bunkmate_holiday_prefs',
    HOLIDAY_WORKING_DAY_OVERRIDES: 'bunkmate_holiday_working_days'
  };

  const DEFAULT_HOLIDAY_PREFS = {
    includeIndiaNational: true,
    includeTamilNadu: true
  };

  const SIDEBAR_STATES = {
    EXPANDED: 'expanded',
    ICON_ONLY: 'icon-only',
    HIDDEN: 'hidden'
  };

  const APP_MODES = {
    SETUP: 'SETUP_MODE',
    DAILY: 'DAILY_MODE'
  };

  const DEFAULT_SETTINGS = {
    cautionMargin: 2.0,
    defaultTarget: 75,
    theme: 'dark',
    classRemindersEnabled: false,
    classReminderMinutes: 15,
    icsExportSequence: 0
  };

  const AppState = {
    subjects: [],
    timetable: [],
    settings: { ...DEFAULT_SETTINGS },
    history: [],
    recordedDates: [],
    readNotificationIds: new Set(),
    notificationTab: 'all',
    currentView: 'dashboard',
    sidebarState: 'expanded',
    selectedTimetableDay: 1, // 1 = Monday
    tomorrowSelectedMissIds: null,
    tomorrowSelectedDate: null,
    pendingSubjectDeleteId: null,
    pendingSlotDeleteId: null,
    activeEditSubjectId: null,
    activeEditSlotId: null,
    calendarSessions: {},
    academicEvents: [],
    timetableSubView: 'weekly', // 'weekly' (default) | 'calendar'
    isTimetableFinalized: false,
    isTimetableEditMode: false,
    timetableShowSunday: false,
    selectedWeeklyDay: (new Date().getDay() || 1),
    semesterSettings: null,
    isSetupCompleted: false,
    appMode: 'SETUP_MODE',
    quickAttendanceDate: '',
    quickAttendanceViewMode: 'queue', // 'queue' (oldest-first pending + today) | 'date'
    lastQuickUndoAction: null,
    timetableActiveView: 'month', // 'day' | 'week' | 'month' (within calendar)
    calendarCurrentDate: new Date(),
    calendarSelectedDate: '',
    calendarFilters: {
      subjectId: 'all',
      componentType: 'all',
      status: 'all',
      showHolidays: true,
      showEvents: true
    },
    activeSessionData: null,
    activeEditEventId: null,
    sentReminderKeys: new Set(),
    holidayPrefs: { ...DEFAULT_HOLIDAY_PREFS },
    holidayWorkingDayOverrides: new Set()
  };

  /**
   * Normalize an attendance component
   */
  function normalizeComponent(c, subjectId, defaultType = 'Theory', idx = 0) {
    const cType = (c.type === 'Lab' || (c.name && c.name.toLowerCase().includes('lab'))) ? 'Lab' : 'Theory';
    const totalClasses = Math.max(1, Math.floor(Number(c.totalClasses || c.totalSemesterClasses) || (cType === 'Lab' ? 8 : 40)));
    const attended = Math.max(0, Math.floor(Number(c.attended) || 0));
    let missed = 0;
    if (c.missed !== undefined) {
      missed = Math.max(0, Math.floor(Number(c.missed) || 0));
    } else if (c.conducted !== undefined) {
      missed = Math.max(0, Math.floor(Number(c.conducted) || 0) - attended);
    }
    const held = Math.min(totalClasses, attended + missed);
    const validAttended = Math.min(attended, held);
    const validMissed = held - validAttended;

    return {
      id: c.id || `${subjectId}_comp_${cType.toLowerCase()}_${idx}`,
      type: cType,
      name: c.name || cType,
      totalClasses,
      totalSemesterClasses: totalClasses,
      attended: validAttended,
      missed: validMissed,
      conducted: held,
      requiredPercentage: Math.min(100, Math.max(1, Number(c.requiredPercentage) || 75)),
      ...(c.trackingStartDate ? { trackingStartDate: String(c.trackingStartDate) } : {}),
      ...(c.trackingStartEndTime ? { trackingStartEndTime: String(c.trackingStartEndTime) } : {})
    };
  }

  /**
   * Migrate and normalize a subject to ensure independent components
   */
  function migrateSubject(s) {
    const subjectId = s.id || generateId();
    const name = s.name || 'Untitled Subject';
    const rawType = s.type || 'Theory';
    const lowerType = rawType.toLowerCase();

    let normalizedType = 'Theory';
    if (rawType === 'Theory + Lab' || rawType === 'Theory & Lab' || rawType === 'both') {
      normalizedType = 'Theory + Lab';
    } else if (lowerType.includes('lab') || lowerType.includes('practical')) {
      normalizedType = 'Lab';
    } else {
      normalizedType = 'Theory';
    }

    let components = [];
    if (Array.isArray(s.components) && s.components.length > 0) {
      components = s.components.map((c, idx) => normalizeComponent(c, subjectId, c.type, idx));
      if (components.length === 1) {
        normalizedType = components[0].type;
      } else if (components.length > 1) {
        normalizedType = 'Theory + Lab';
      }
    } else {
      // Legacy single-tracker subject migration
      const attended = Math.max(0, Math.floor(Number(s.attended) || 0));
      let missed = 0;
      if (s.missed !== undefined) {
        missed = Math.max(0, Math.floor(Number(s.missed) || 0));
      } else if (s.conducted !== undefined) {
        missed = Math.max(0, Math.floor(Number(s.conducted) || 0) - attended);
      }
      const totalClasses = Math.max(1, Math.floor(Number(s.totalClasses || s.totalSemesterClasses) || (s.conducted ? Math.max(s.conducted, 60) : 60)));
      const requiredPercentage = Math.min(100, Math.max(1, Number(s.requiredPercentage) || 75));

      const compType = normalizedType === 'Lab' ? 'Lab' : 'Theory';
      components = [
        {
          id: `${subjectId}_comp_${compType.toLowerCase()}`,
          type: compType,
          name: compType,
          totalClasses,
          totalSemesterClasses: totalClasses,
          attended,
          missed,
          conducted: attended + missed,
          requiredPercentage
        }
      ];
    }

    return {
      id: subjectId,
      name,
      type: normalizedType,
      components,
      createdAt: s.createdAt || new Date().toISOString()
    };
  }

  /**
   * Migrate and normalize timetable slots to reference exact component IDs
   */
  function normalizeTimetable(slots, subjects) {
    if (!Array.isArray(slots)) return [];
    return slots.map(slot => {
      const subject = subjects.find(s => s.id === slot.subjectId);
      let componentId = slot.componentId;
      let componentType = slot.componentType;

      if (subject && Array.isArray(subject.components) && subject.components.length > 0) {
        if (!componentId) {
          if (componentType) {
            const matched = subject.components.find(c => c.type.toLowerCase() === componentType.toLowerCase());
            if (matched) {
              componentId = matched.id;
              componentType = matched.type;
            }
          }
          if (!componentId) {
            componentId = subject.components[0].id;
            componentType = subject.components[0].type;
          }
        } else {
          const comp = subject.components.find(c => c.id === componentId);
          if (comp) {
            componentType = comp.type;
          } else {
            componentId = subject.components[0].id;
            componentType = subject.components[0].type;
          }
        }
      }

      return {
        id: slot.id || generateId(),
        subjectId: slot.subjectId,
        componentId: componentId || slot.subjectId,
        componentType: componentType || 'Theory',
        dayOfWeek: slot.dayOfWeek !== undefined ? Number(slot.dayOfWeek) : 1,
        startTime: slot.startTime || '09:00',
        endTime: slot.endTime || '10:00',
        label: slot.label || slot.venue || slot.room || '',
        ...(slot.effectiveFrom ? { effectiveFrom: String(slot.effectiveFrom) } : {}),
        ...(slot.venue ? { venue: String(slot.venue) } : {}),
        ...(slot.room ? { room: String(slot.room) } : {})
      };
    });
  }

  /**
   * Migrate history records
   */
  function normalizeHistory(history, subjects) {
    if (!Array.isArray(history)) return [];
    return history.map(item => {
      return {
        id: item.id || generateId(),
        dateKey: item.dateKey,
        displayDate: item.displayDate,
        recordedAt: item.recordedAt || new Date().toISOString(),
        entries: (item.entries || []).map(entry => {
          let compId = entry.componentId;
          let compType = entry.componentType || 'Theory';
          if (!compId) {
            const sub = subjects.find(s => s.id === entry.subjectId);
            if (sub && Array.isArray(sub.components) && sub.components.length > 0) {
              compId = sub.components[0].id;
              compType = sub.components[0].type;
            }
          }
          return {
            subjectId: entry.subjectId,
            componentId: compId,
            componentType: compType,
            subjectName: entry.subjectName,
            displayName: entry.displayName || entry.subjectName,
            attendedDelta: entry.attendedDelta || 0,
            missedDelta: entry.missedDelta || 0,
            conductedDelta: entry.conductedDelta || 0
          };
        })
      };
    });
  }

  /**
   * Safe local storage loader with JSON parsing & schema migration
   */
  function loadStateFromStorage() {
    try {
      const storedSubs = localStorage.getItem(STORAGE_KEYS.SUBJECTS);
      if (storedSubs) {
        const parsed = JSON.parse(storedSubs);
        if (Array.isArray(parsed)) {
          AppState.subjects = parsed.map(migrateSubject);
        } else {
          AppState.subjects = [];
        }
      } else {
        AppState.subjects = [];
      }
    } catch (e) {
      console.error('Error loading subjects from localStorage:', e);
      AppState.subjects = [];
    }

    try {
      const storedTT = localStorage.getItem(STORAGE_KEYS.TIMETABLE);
      if (storedTT) {
        AppState.timetable = normalizeTimetable(JSON.parse(storedTT), AppState.subjects);
      } else {
        AppState.timetable = [];
      }
    } catch (e) {
      console.error('Error loading timetable from localStorage:', e);
      AppState.timetable = [];
    }

    try {
      const storedSettings = localStorage.getItem(STORAGE_KEYS.SETTINGS);
      if (storedSettings) {
        AppState.settings = { ...DEFAULT_SETTINGS, ...JSON.parse(storedSettings) };
      }
    } catch (e) {
      console.error('Error loading settings from localStorage:', e);
      AppState.settings = { ...DEFAULT_SETTINGS };
    }

    try {
      const storedHist = localStorage.getItem(STORAGE_KEYS.HISTORY);
      if (storedHist) {
        AppState.history = normalizeHistory(JSON.parse(storedHist), AppState.subjects);
      } else {
        AppState.history = [];
      }
    } catch (e) {
      console.error('Error loading history from localStorage:', e);
      AppState.history = [];
    }

    try {
      const storedDates = localStorage.getItem(STORAGE_KEYS.RECORDED_DATES);
      if (storedDates) {
        AppState.recordedDates = JSON.parse(storedDates);
        if (!Array.isArray(AppState.recordedDates)) AppState.recordedDates = [];
      } else {
        AppState.recordedDates = [];
      }
    } catch (e) {
      console.error('Error loading recorded dates from localStorage:', e);
      AppState.recordedDates = [];
    }

    try {
      const storedReads = localStorage.getItem(STORAGE_KEYS.READ_NOTIFICATIONS);
      if (storedReads) {
        const parsed = JSON.parse(storedReads);
        if (Array.isArray(parsed)) {
          AppState.readNotificationIds = new Set(parsed);
        } else {
          AppState.readNotificationIds = new Set();
        }
      } else {
        AppState.readNotificationIds = new Set();
      }
    } catch (e) {
      console.error('Error loading read notifications from localStorage:', e);
      AppState.readNotificationIds = new Set();
    }

    try {
      const storedSessions = localStorage.getItem(STORAGE_KEYS.CALENDAR_SESSIONS);
      if (storedSessions) {
        const parsed = JSON.parse(storedSessions);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          AppState.calendarSessions = parsed;
        } else {
          AppState.calendarSessions = {};
        }
      } else {
        AppState.calendarSessions = {};
      }
    } catch (e) {
      console.error('Error loading calendar sessions from localStorage:', e);
      AppState.calendarSessions = {};
    }

    try {
      const storedEvents = localStorage.getItem(STORAGE_KEYS.ACADEMIC_EVENTS);
      if (storedEvents) {
        const parsed = JSON.parse(storedEvents);
        if (Array.isArray(parsed)) {
          AppState.academicEvents = parsed;
        } else {
          AppState.academicEvents = [];
        }
      } else {
        AppState.academicEvents = [];
      }
    } catch (e) {
      console.error('Error loading academic events from localStorage:', e);
      AppState.academicEvents = [];
    }

    try {
      AppState.isTimetableFinalized = localStorage.getItem(STORAGE_KEYS.TIMETABLE_FINALIZED) === 'true';
    } catch (e) {
      AppState.isTimetableFinalized = false;
    }
    // Authoritative edit mode is strictly transient; default to Normal View Mode on load/refresh
    AppState.isTimetableEditMode = false;

    try {
      AppState.timetableShowSunday = localStorage.getItem(STORAGE_KEYS.TIMETABLE_SHOW_SUNDAY) === 'true';
    } catch (e) {
      AppState.timetableShowSunday = false;
    }

    try {
      const storedSem = localStorage.getItem(STORAGE_KEYS.SEMESTER_SETTINGS);
      if (storedSem) {
        AppState.semesterSettings = JSON.parse(storedSem);
      } else {
        AppState.semesterSettings = null;
      }
    } catch (e) {
      AppState.semesterSettings = null;
    }

    try {
      const storedSetup = localStorage.getItem(STORAGE_KEYS.SETUP_COMPLETED);
      const storedMode = localStorage.getItem(STORAGE_KEYS.APP_MODE);
      if (storedSetup !== null || storedMode !== null) {
        AppState.isSetupCompleted = (storedSetup === 'true' || storedMode === APP_MODES.DAILY);
      } else {
        AppState.isSetupCompleted = isSetupConfigurationValid();
      }
    } catch (e) {
      AppState.isSetupCompleted = false;
      AppState.appMode = APP_MODES.SETUP;
    }
    AppState.appMode = getEffectiveAppMode();

    try {
      const storedSidebar = localStorage.getItem(STORAGE_KEYS.SIDEBAR_STATE);
      if (storedSidebar === SIDEBAR_STATES.ICON_ONLY) {
        AppState.sidebarState = SIDEBAR_STATES.ICON_ONLY;
      } else {
        AppState.sidebarState = SIDEBAR_STATES.EXPANDED;
      }
    } catch (e) {
      AppState.sidebarState = SIDEBAR_STATES.EXPANDED;
    }

    try {
      const storedReminders = localStorage.getItem(STORAGE_KEYS.SENT_REMINDERS);
      const todayKey = formatDateKey(new Date());
      if (storedReminders) {
        const parsed = JSON.parse(storedReminders);
        const pruned = pruneSentReminderKeys(parsed, todayKey);
        AppState.sentReminderKeys = new Set(pruned);
        if (!Array.isArray(parsed) || pruned.length !== parsed.length) {
          localStorage.setItem(STORAGE_KEYS.SENT_REMINDERS, JSON.stringify(pruned));
        }
      } else {
        AppState.sentReminderKeys = new Set();
      }
    } catch (e) {
      AppState.sentReminderKeys = new Set();
    }

    try {
      const storedHolidayPrefs = localStorage.getItem(STORAGE_KEYS.HOLIDAY_PREFS);
      if (storedHolidayPrefs) {
        const parsed = JSON.parse(storedHolidayPrefs);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          AppState.holidayPrefs = {
            includeIndiaNational: typeof parsed.includeIndiaNational === 'boolean' ? parsed.includeIndiaNational : true,
            includeTamilNadu: typeof parsed.includeTamilNadu === 'boolean' ? parsed.includeTamilNadu : true
          };
        } else {
          AppState.holidayPrefs = { ...DEFAULT_HOLIDAY_PREFS };
        }
      } else {
        AppState.holidayPrefs = { ...DEFAULT_HOLIDAY_PREFS };
      }
    } catch (e) {
      AppState.holidayPrefs = { ...DEFAULT_HOLIDAY_PREFS };
    }

    try {
      const storedWorkingDays = localStorage.getItem(STORAGE_KEYS.HOLIDAY_WORKING_DAY_OVERRIDES);
      if (storedWorkingDays) {
        const parsed = JSON.parse(storedWorkingDays);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d));
          AppState.holidayWorkingDayOverrides = new Set(valid);
        } else {
          AppState.holidayWorkingDayOverrides = new Set();
        }
      } else {
        AppState.holidayWorkingDayOverrides = new Set();
      }
    } catch (e) {
      AppState.holidayWorkingDayOverrides = new Set();
    }
  }

  /**
   * Validate that all mandatory setup configuration exists:
   * 1. At least one subject
   * 2. At least one weekly timetable slot
   * 3. Semester start and end dates configured
   */
  function isSetupConfigurationValid() {
    const hasSubjects = Array.isArray(AppState.subjects) && AppState.subjects.length > 0;
    const hasTimetable = Array.isArray(AppState.timetable) && AppState.timetable.length > 0;
    const hasSemester = !!(AppState.semesterSettings && AppState.semesterSettings.startDate && AppState.semesterSettings.endDate);
    return hasSubjects && hasTimetable && hasSemester;
  }

  /**
   * Authoritative Application Mode Resolver:
   * Distinguishes SETUP_MODE from DAILY_MODE persistently.
   */
  function getEffectiveAppMode() {
    if (!AppState.isSetupCompleted) {
      return APP_MODES.SETUP;
    }
    if (isSetupConfigurationValid()) {
      return APP_MODES.DAILY;
    }
    return APP_MODES.SETUP;
  }

  function getDefaultSemesterDates() {
    const now = new Date();
    const year = now.getFullYear();
    if (now.getMonth() >= 6) {
      return {
        startDate: `${year}-08-01`,
        endDate: `${year}-12-31`,
        semesterName: `Fall ${year}`
      };
    } else {
      return {
        startDate: `${year}-01-01`,
        endDate: `${year}-05-31`,
        semesterName: `Spring ${year}`
      };
    }
  }

  /**
   * Save state to localStorage and trigger visual indicator
   */
  function saveStateToStorage() {
    try {
      AppState.appMode = getEffectiveAppMode();
      localStorage.setItem(STORAGE_KEYS.SUBJECTS, JSON.stringify(AppState.subjects));
      localStorage.setItem(STORAGE_KEYS.TIMETABLE, JSON.stringify(AppState.timetable));
      localStorage.setItem(STORAGE_KEYS.SETTINGS, JSON.stringify(AppState.settings));
      localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(AppState.history));
      localStorage.setItem(STORAGE_KEYS.RECORDED_DATES, JSON.stringify(AppState.recordedDates));
      localStorage.setItem(STORAGE_KEYS.READ_NOTIFICATIONS, JSON.stringify(Array.from(AppState.readNotificationIds)));
      localStorage.setItem(STORAGE_KEYS.CALENDAR_SESSIONS, JSON.stringify(AppState.calendarSessions));
      localStorage.setItem(STORAGE_KEYS.ACADEMIC_EVENTS, JSON.stringify(AppState.academicEvents));
      localStorage.setItem(STORAGE_KEYS.TIMETABLE_FINALIZED, AppState.isTimetableFinalized ? 'true' : 'false');
      localStorage.setItem(STORAGE_KEYS.TIMETABLE_SHOW_SUNDAY, AppState.timetableShowSunday ? 'true' : 'false');
      localStorage.setItem(STORAGE_KEYS.SETUP_COMPLETED, AppState.isSetupCompleted ? 'true' : 'false');
      localStorage.setItem(STORAGE_KEYS.APP_MODE, AppState.appMode);
      if (AppState.semesterSettings) {
        localStorage.setItem(STORAGE_KEYS.SEMESTER_SETTINGS, JSON.stringify(AppState.semesterSettings));
      } else {
        localStorage.removeItem(STORAGE_KEYS.SEMESTER_SETTINGS);
      }
      saveSentReminderKeys();

      // Trigger sync pulse
      const syncText = document.getElementById('sync-status-text');
      if (syncText) {
        syncText.textContent = 'Saved just now';
        setTimeout(() => {
          syncText.textContent = 'Saved locally';
        }, 1500);
      }
    } catch (e) {
      console.error('Error saving state to localStorage:', e);
      showToast('Error saving data to browser storage', 'danger');
    }
  }

  /* ==========================================================================
     2. Utilities & Helper Functions
     ========================================================================== */
  function generateId() {
    return 'id_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 5);
  }

  function escapeHtml(text) {
    if (typeof text !== 'string') return '';
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const SHORT_DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  /**
   * Get tomorrow's date using browser's local timezone
   */
  function getTomorrowDate() {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  }

  function formatDateKey(d) {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function formatDisplayDate(d) {
    return `${DAY_NAMES[d.getDay()]}, ${MONTH_NAMES[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  }

  function parseDateKey(str) {
    if (!str || typeof str !== 'string') return new Date();
    const parts = str.split('-').map(Number);
    if (parts.length !== 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
      return new Date();
    }
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatMonthYear(d) {
    if (!d || !(d instanceof Date) || isNaN(d.getTime())) d = new Date();
    return `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
  }

  function formatShortDate(d) {
    if (!d || !(d instanceof Date) || isNaN(d.getTime())) d = new Date();
    return `${MONTH_NAMES[d.getMonth()].slice(0, 3)} ${d.getDate()}`;
  }

  function getBuiltInHolidayDataset() {
    if (typeof window !== 'undefined' && window.BunkMateHolidays2027) {
      return window.BunkMateHolidays2027;
    }
    if (typeof globalThis !== 'undefined' && globalThis.BunkMateHolidays2027) {
      return globalThis.BunkMateHolidays2027;
    }
    return null;
  }

  function getNormalizedHolidayPrefs() {
    const raw = AppState.holidayPrefs;
    return {
      includeIndiaNational: raw && typeof raw.includeIndiaNational === 'boolean' ? raw.includeIndiaNational : true,
      includeTamilNadu: raw && typeof raw.includeTamilNadu === 'boolean' ? raw.includeTamilNadu : true
    };
  }

  function saveHolidayPrefs() {
    try {
      localStorage.setItem(STORAGE_KEYS.HOLIDAY_PREFS, JSON.stringify(getNormalizedHolidayPrefs()));
    } catch (e) {
      console.error('Error saving holiday preferences:', e);
    }
  }

  function saveHolidayWorkingDayOverrides() {
    try {
      const list = AppState.holidayWorkingDayOverrides instanceof Set
        ? Array.from(AppState.holidayWorkingDayOverrides).sort()
        : [];
      localStorage.setItem(STORAGE_KEYS.HOLIDAY_WORKING_DAY_OVERRIDES, JSON.stringify(list));
    } catch (e) {
      console.error('Error saving working day overrides:', e);
    }
  }

  function isDateWorkingDayOverride(dateKey) {
    if (!dateKey || !(AppState.holidayWorkingDayOverrides instanceof Set)) return false;
    return AppState.holidayWorkingDayOverrides.has(dateKey);
  }

  function getEnabledBuiltInHolidays(startDate = null, endDate = null) {
    const dataset = getBuiltInHolidayDataset();
    if (!dataset || typeof dataset.getHolidays !== 'function') return [];
    const prefs = getNormalizedHolidayPrefs();
    // central_government_compulsory is strictly excluded from automatic college holidays.
    return dataset.getHolidays({
      includeIndiaNational: prefs.includeIndiaNational,
      includeCentralGovernmentCompulsory: false,
      includeTamilNadu: prefs.includeTamilNadu,
      startDate,
      endDate
    }).map(entry => ({
      ...entry,
      isBuiltIn: true,
      isAutoHoliday: true,
      readOnly: true
    }));
  }

  /**
   * Authoritative combined holiday resolver merging:
   * 1. Manual academic events (public_holiday / college_holiday)
   * 2. Enabled built-in holidays (india_national & tamil_nadu only; never central_government_compulsory)
   * 3. Per-date Working Day overrides (suppress automatic holidays only; never remove manual events)
   */
  function getEffectiveHolidayDetails(dateKey) {
    const manualHolidays = (Array.isArray(AppState.academicEvents) ? AppState.academicEvents : []).filter(e => {
      if (!e) return false;
      const isHol = e.category === 'public_holiday' || e.category === 'college_holiday';
      if (!isHol) return false;
      const start = e.date;
      const end = e.endDate || e.date;
      return dateKey >= start && dateKey <= end;
    });

    const builtInMatches = getEnabledBuiltInHolidays(dateKey, dateKey);
    const hasOverride = isDateWorkingDayOverride(dateKey);

    const autoHolidays = hasOverride ? [] : builtInMatches;
    const suppressedAutoHolidays = hasOverride ? builtInMatches : [];
    const isWorkingDayOverridden = hasOverride && builtInMatches.length > 0;
    const hasManualHoliday = manualHolidays.length > 0;
    const hasAutoHoliday = autoHolidays.length > 0;
    const isHoliday = hasManualHoliday || hasAutoHoliday;
    const event = manualHolidays[0] || autoHolidays[0] || null;

    return {
      isHoliday,
      event,
      manualHolidays,
      autoHolidays,
      suppressedAutoHolidays,
      isWorkingDayOverridden,
      hasManualHoliday,
      hasAutoHoliday,
      hasConflictWithManual: hasOverride && hasManualHoliday
    };
  }

  /**
   * Check if a specific dateKey falls within an effective holiday (manual or enabled built-in)
   */
  function isDateHoliday(dateKey) {
    return getEffectiveHolidayDetails(dateKey);
  }

  /**
   * Get all effective academic events active on a specific dateKey.
   * Built-in holidays are merged dynamically and never written into AppState.academicEvents.
   */
  function getDateAcademicEvents(dateKey, options = {}) {
    const includeBuiltIn = options.includeBuiltIn !== false;
    const manualEvents = (Array.isArray(AppState.academicEvents) ? AppState.academicEvents : []).filter(e => {
      if (!e) return false;
      const start = e.date;
      const end = e.endDate || e.date;
      return dateKey >= start && dateKey <= end;
    });

    if (!includeBuiltIn) return manualEvents;

    const details = getEffectiveHolidayDetails(dateKey);
    return [...manualEvents, ...details.autoHolidays];
  }

  /**
   * Toggle an automatic holiday preference ('includeIndiaNational' or 'includeTamilNadu').
   * Never modifies manual events or existing attendance records.
   */
  function toggleHolidayPreference(prefKey, enabled) {
    if (prefKey !== 'includeIndiaNational' && prefKey !== 'includeTamilNadu') return false;
    AppState.holidayPrefs = {
      ...getNormalizedHolidayPrefs(),
      [prefKey]: Boolean(enabled)
    };
    saveHolidayPrefs();
    reconcileDailySessions();
    saveStateToStorage();
    renderApp();
    renderHolidaySettings();
    if (typeof scheduleSessionTimingWatcher === 'function' && isSessionTimingWatcherActive) {
      scheduleSessionTimingWatcher(new Date());
    }
    return true;
  }

  /**
   * Mark or unmark a specific date as a Working Day override for automatic built-in holidays.
   * Suppresses all enabled built-in holiday sources on that single date only.
   * Never deletes or overrides manually created academic events.
   */
  function setWorkingDayOverride(dateKey, enabled) {
    if (!dateKey || !/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return false;
    if (!(AppState.holidayWorkingDayOverrides instanceof Set)) {
      AppState.holidayWorkingDayOverrides = new Set();
    }

    const beforeDetails = getEffectiveHolidayDetails(dateKey);

    if (enabled) {
      AppState.holidayWorkingDayOverrides.add(dateKey);
    } else {
      AppState.holidayWorkingDayOverrides.delete(dateKey);
    }

    saveHolidayWorkingDayOverrides();
    reconcileDailySessions();
    saveStateToStorage();
    renderApp();
    renderHolidaySettings();
    if (typeof scheduleSessionTimingWatcher === 'function' && isSessionTimingWatcherActive) {
      scheduleSessionTimingWatcher(new Date());
    }

    if (enabled) {
      if (beforeDetails.hasManualHoliday) {
        showToast(
          `Automatic holiday overridden on ${dateKey}, but manual holiday "${beforeDetails.manualHolidays[0].title}" still applies.`,
          'caution'
        );
      } else {
        showToast(`Marked ${dateKey} as a Working Day. Scheduled classes are eligible.`, 'safe');
      }
    } else {
      showToast(`Working Day override removed for ${dateKey}. Automatic holiday restored.`, 'info');
    }
    return true;
  }

  /**
   * Compute independent remaining schedule budget and tracking boundaries per component
   * without double-counting bulk prior counts and genuine dated attendance history.
   */
  function getComponentScheduleBudget(comp, datedStatsForComp, semStart, todayKey) {
    const plannedTotal = Math.max(1, Math.floor(Number(comp.totalClasses || comp.totalSemesterClasses) || (comp.type === 'Lab' ? 8 : 40)));
    const datedAttended = datedStatsForComp ? datedStatsForComp.attended : 0;
    const datedMissed = datedStatsForComp ? datedStatsForComp.missed : 0;
    const datedCompleted = datedAttended + datedMissed;

    const compAttended = Math.max(0, Math.floor(Number(comp.attended) || 0));
    const compMissed = Math.max(0, Math.floor(Number(comp.missed) || 0));
    const completedCount = Math.min(plannedTotal, compAttended + compMissed);

    const bulkPriorAttended = Math.max(0, compAttended - datedAttended);
    const bulkPriorMissed = Math.max(0, compMissed - datedMissed);
    const bulkPriorTotal = bulkPriorAttended + bulkPriorMissed;
    const remainingUnheld = Math.max(0, plannedTotal - completedCount);

    let effectiveStartDate = semStart;
    if (comp.trackingStartDate) {
      effectiveStartDate = comp.trackingStartDate > semStart ? comp.trackingStartDate : semStart;
    } else if (bulkPriorTotal > 0 && datedCompleted === 0 && todayKey > semStart) {
      effectiveStartDate = todayKey;
    }

    const trackingStartEndTime = (
      comp.trackingStartDate &&
      comp.trackingStartEndTime &&
      effectiveStartDate === comp.trackingStartDate
    ) ? String(comp.trackingStartEndTime).trim() : null;

    return {
      componentId: comp.id,
      plannedTotal,
      datedAttended,
      datedMissed,
      datedCompleted,
      bulkPriorAttended,
      bulkPriorMissed,
      bulkPriorTotal,
      completedCount,
      remainingUnheld,
      effectiveStartDate,
      trackingStartEndTime
    };
  }

  /**
   * Check whether a scheduled slot falls before a component's tracking cutoff
   * (either on an earlier date or on trackingStartDate with endTime <= trackingStartEndTime).
   */
  function isSlotBeforeTrackingCutoff(dateKey, slot, budget) {
    if (!budget || !budget.effectiveStartDate) return false;
    if (dateKey < budget.effectiveStartDate) return true;
    if (dateKey === budget.effectiveStartDate && budget.trackingStartEndTime) {
      const slotEnd = slot && (slot.endTime || slot.startTime)
        ? String(slot.endTime || slot.startTime).trim()
        : '';
      if (slotEnd && parseTimeToMinutes(slotEnd) <= parseTimeToMinutes(budget.trackingStartEndTime)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Authoritative per-component recurring timetable schedule planner.
   * Caps each component independently at planned totalClasses across [semStart, semEnd],
   * excludes holidays/cancelled sessions/disabled Sundays from planned budgets,
   * and respects genuine historical attendance without fabrication or double-counting.
   */
  function computeCappedComponentSchedules(options = {}) {
    const now = options.now instanceof Date ? options.now : new Date();
    const todayKey = formatDateKey(now);
    const subjectsList = Array.isArray(options.subjects) ? options.subjects : (AppState.subjects || []);
    const timetableList = Array.isArray(options.timetable) ? options.timetable : (AppState.timetable || []);
    const sessionsMap = (options.calendarSessions && typeof options.calendarSessions === 'object')
      ? options.calendarSessions
      : (AppState.calendarSessions || {});
    const defaultDates = getDefaultSemesterDates();
    const semSettings = options.semesterSettings || AppState.semesterSettings;
    const semStart = options.startDate || (semSettings && semSettings.startDate) || defaultDates.startDate;
    const semEnd = options.endDate || (semSettings && semSettings.endDate) || defaultDates.endDate;
    const timetableShowSunday = options.timetableShowSunday !== undefined
      ? Boolean(options.timetableShowSunday)
      : Boolean(AppState.timetableShowSunday);
    const hasSundaySlots = timetableList.some(s => Number(s.dayOfWeek) === 0);
    const allowSunday = timetableShowSunday || hasSundaySlots;

    const knownComponentIds = new Set();
    const componentBudgets = new Map();
    const datedStatsByComp = new Map();

    // Index existing genuine dated records once in O(calendarSessions)
    Object.values(sessionsMap).forEach(sess => {
      if (!sess || !sess.componentId) return;
      if (sess.status !== 'attended' && sess.status !== 'missed') return;
      if (!datedStatsByComp.has(sess.componentId)) {
        datedStatsByComp.set(sess.componentId, { attended: 0, missed: 0 });
      }
      const ds = datedStatsByComp.get(sess.componentId);
      if (sess.status === 'attended') ds.attended++;
      else if (sess.status === 'missed') ds.missed++;
    });

    subjectsList.forEach(sub => {
      if (!sub || !Array.isArray(sub.components)) return;
      sub.components.forEach(comp => {
        if (!comp || !comp.id) return;
        knownComponentIds.add(comp.id);
        const budget = getComponentScheduleBudget(comp, datedStatsByComp.get(comp.id), semStart, todayKey);
        componentBudgets.set(comp.id, {
          ...budget,
          allocatedUnheld: 0,
          completionCutoffDate: null
        });
      });
    });

    const allowedUnmarkedKeys = new Set();
    if (!semStart || !semEnd || semStart > semEnd || timetableList.length === 0 || knownComponentIds.size === 0) {
      return {
        semStart,
        semEnd,
        allowSunday,
        knownComponentIds,
        componentBudgets,
        allowedUnmarkedKeys
      };
    }

    // Group active slots by dayOfWeek in chronological order
    const slotsByDay = [[], [], [], [], [], [], []];
    timetableList.forEach(slot => {
      const dow = Number(slot.dayOfWeek);
      if (dow >= 0 && dow <= 6 && knownComponentIds.has(slot.componentId)) {
        slotsByDay[dow].push(slot);
      }
    });
    slotsByDay.forEach(list => {
      list.sort((a, b) => {
        const startCmp = (a.startTime || '').localeCompare(b.startTime || '');
        if (startCmp !== 0) return startCmp;
        const endCmp = (a.endTime || '').localeCompare(b.endTime || '');
        if (endCmp !== 0) return endCmp;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    });

    const startObj = parseDateKey(semStart);
    const endObj = parseDateKey(semEnd);
    const cursor = new Date(startObj.getFullYear(), startObj.getMonth(), startObj.getDate());

    while (cursor <= endObj) {
      const dateKey = formatDateKey(cursor);
      const dayOfWeek = cursor.getDay();

      if ((dayOfWeek !== 0 || allowSunday) && !isDateHoliday(dateKey).isHoliday) {
        const daySlots = slotsByDay[dayOfWeek];
        for (const slot of daySlots) {
          if (slot.effectiveFrom && dateKey < slot.effectiveFrom) continue;
          const budget = componentBudgets.get(slot.componentId);
          if (!budget || isSlotBeforeTrackingCutoff(dateKey, slot, budget)) continue;

          const sessionKey = `${dateKey}_${slot.id}`;
          const recorded = sessionsMap[sessionKey];
          if (
            recorded &&
            (recorded.status === 'attended' ||
              recorded.status === 'missed' ||
              recorded.status === 'cancelled')
          ) {
            continue;
          }

          if (budget.allocatedUnheld < budget.remainingUnheld) {
            allowedUnmarkedKeys.add(sessionKey);
            budget.allocatedUnheld++;
            if (budget.allocatedUnheld === budget.remainingUnheld) {
              budget.completionCutoffDate = dateKey;
            }
          }
        }
      }

      cursor.setDate(cursor.getDate() + 1);
    }

    return {
      semStart,
      semEnd,
      allowSunday,
      knownComponentIds,
      componentBudgets,
      allowedUnmarkedKeys
    };
  }

  /**
   * Determine whether a scheduled session's class endTime has passed in local time.
   * Past calendar dates are always eligible; future calendar dates are never eligible.
   */
  function isSessionEndTimePassed(dateKey, slotOrSession, referenceNow = new Date()) {
    const now = referenceNow instanceof Date ? referenceNow : new Date();
    const todayKey = formatDateKey(now);
    if (!dateKey) return false;
    if (dateKey < todayKey) return true;
    if (dateKey > todayKey) return false;

    const rawEnd = slotOrSession && (slotOrSession.endTime || slotOrSession.startTime)
      ? String(slotOrSession.endTime || slotOrSession.startTime).trim()
      : '';
    if (!rawEnd) return true;

    const nowMin = (now.getHours() * 60) + now.getMinutes();
    const endMin = parseTimeToMinutes(rawEnd);
    return nowMin >= endMin;
  }

  /**
   * Resolve effective display & marking status for a session using the user's local time.
   * Rules:
   * - Final saved states ('attended', 'missed', 'cancelled') are always preserved.
   * - Holidays resolve to 'holiday' (never markable).
   * - Future dates (> todayKey) resolve to 'upcoming'.
   * - Today (=== todayKey):
   *     * Before startTime -> 'upcoming' (buttons hidden)
   *     * [startTime, endTime) -> 'in_progress' (buttons hidden)
   *     * At/after endTime -> 'not_recorded' / Pending (buttons shown)
   * - Past dates (< todayKey) resolve to 'not_recorded' (available for marking).
   */
  function resolveSessionTimingStatus(dateKey, slotOrSession, recorded = null, referenceNow = new Date()) {
    const recStatus = recorded && recorded.status ? recorded.status : null;
    if (recStatus === 'attended' || recStatus === 'missed' || recStatus === 'cancelled') {
      return recStatus;
    }

    const holidayInfo = isDateHoliday(dateKey);
    if (holidayInfo.isHoliday || recStatus === 'holiday') {
      return 'holiday';
    }

    const now = referenceNow instanceof Date ? referenceNow : new Date();
    const todayKey = formatDateKey(now);

    if (dateKey > todayKey) {
      return 'upcoming';
    }

    if (dateKey === todayKey) {
      const startTime = slotOrSession && slotOrSession.startTime ? String(slotOrSession.startTime).trim() : '';
      const rawEndTime = slotOrSession && slotOrSession.endTime ? String(slotOrSession.endTime).trim() : '';
      const effectiveEndTime = rawEndTime || startTime;
      const nowMin = (now.getHours() * 60) + now.getMinutes();

      if (startTime && nowMin < parseTimeToMinutes(startTime)) {
        return 'upcoming';
      }
      if (effectiveEndTime && nowMin < parseTimeToMinutes(effectiveEndTime)) {
        return 'in_progress';
      }
    }

    return 'not_recorded';
  }

  /**
   * Resolve scheduled class sessions for any given dateKey
   */
  function getDateSessions(dateKey, referenceNow = new Date(), schedulePlan = null) {
    const plan = schedulePlan || computeCappedComponentSchedules({ now: referenceNow });
    const hasConfiguredSem = Boolean(AppState.semesterSettings && AppState.semesterSettings.startDate && AppState.semesterSettings.endDate);
    const isOutsideSemester = hasConfiguredSem
      ? (dateKey < AppState.semesterSettings.startDate || dateKey > AppState.semesterSettings.endDate)
      : false;

    const dateObj = parseDateKey(dateKey);
    const dayOfWeek = dateObj.getDay();
    const todayKey = formatDateKey(referenceNow);
    const currentTimeStr = `${String(referenceNow.getHours()).padStart(2, '0')}:${String(referenceNow.getMinutes()).padStart(2, '0')}`;
    const holidayInfo = isDateHoliday(dateKey);
    const allowIsolatedUnlinked = (AppState.subjects || []).length === 0;

    if (dayOfWeek === 0 && !plan.allowSunday) {
      // Only show Sunday if genuine recorded history exists on that Sunday
      const hasSundayHistory = AppState.timetable.some(s => {
        if (Number(s.dayOfWeek) !== 0) return false;
        const rec = AppState.calendarSessions[`${dateKey}_${s.id}`];
        return rec && (rec.status === 'attended' || rec.status === 'missed' || rec.status === 'cancelled');
      });
      if (!hasSundayHistory) return [];
    }

    const daySlots = AppState.timetable
      .filter(s => {
        if (Number(s.dayOfWeek) !== dayOfWeek) return false;
        const sessionKey = `${dateKey}_${s.id}`;
        const recorded = AppState.calendarSessions && AppState.calendarSessions[sessionKey];
        const isGenuineRecord = Boolean(
          recorded &&
          (recorded.status === 'attended' || recorded.status === 'missed' || recorded.status === 'cancelled')
        );

        // Preserve all genuine historical records across all dates
        if (isGenuineRecord) return true;

        // Outside semester end/start boundaries: never generate or display unrecorded/future sessions
        if (isOutsideSemester) return false;

        if (s.effectiveFrom && dateKey < s.effectiveFrom) {
          return false;
        }

        if (plan.knownComponentIds.has(s.componentId)) {
          const budget = plan.componentBudgets.get(s.componentId);
          if (!budget || budget.remainingUnheld <= 0 || isSlotBeforeTrackingCutoff(dateKey, s, budget)) {
            return false;
          }
          if (holidayInfo.isHoliday || (recorded && recorded.status === 'holiday')) {
            if (budget.completionCutoffDate && dateKey > budget.completionCutoffDate) {
              return false;
            }
            return true;
          }
          return plan.allowedUnmarkedKeys.has(sessionKey);
        }

        return allowIsolatedUnlinked;
      })
      .sort((a, b) => {
        const startCmp = (a.startTime || '').localeCompare(b.startTime || '');
        if (startCmp !== 0) return startCmp;
        const endCmp = (a.endTime || '').localeCompare(b.endTime || '');
        if (endCmp !== 0) return endCmp;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });

    return daySlots.map(slot => {
      const sessionKey = `${dateKey}_${slot.id}`;
      const recorded = AppState.calendarSessions[sessionKey] || null;
      const { subject, component } = findSubjectAndComponent(slot.componentId);
      const status = resolveSessionTimingStatus(dateKey, slot, recorded, referenceNow);

      return {
        sessionKey,
        dateKey,
        slotId: slot.id,
        subjectId: slot.subjectId,
        componentId: slot.componentId,
        componentType: slot.componentType || (component ? component.type : 'Theory'),
        startTime: slot.startTime || '',
        endTime: slot.endTime || '',
        label: slot.label || slot.venue || slot.room || '',
        status,
        recorded,
        subject,
        component,
        isHoliday: holidayInfo.isHoliday
      };
    });
  }

  /**
   * Detect all pending (unmarked past-due) scheduled lecture occurrences
   * from semester/tracking start up to referenceNow in chronological order (oldest first).
   */
  function getPendingAttendanceSessions(options = {}) {
    const now = options.now instanceof Date ? options.now : new Date();
    const todayKey = formatDateKey(now);
    const includeTodayUpcoming = Boolean(options.includeTodayUpcoming);

    if (!Array.isArray(AppState.timetable) || AppState.timetable.length === 0) {
      return { pending: [], pastPending: [], todayPending: [], dateGroups: [] };
    }

    const schedulePlan = computeCappedComponentSchedules({ now });
    const semStart = (AppState.semesterSettings && AppState.semesterSettings.startDate)
      ? AppState.semesterSettings.startDate
      : getDefaultSemesterDates().startDate;
    const semEnd = (AppState.semesterSettings && AppState.semesterSettings.endDate)
      ? AppState.semesterSettings.endDate
      : '';

    const scanStartKey = options.startDateKey || semStart;
    const scanEndKey = (semEnd && semEnd < todayKey) ? semEnd : todayKey;

    if (!scanStartKey || !scanEndKey || scanStartKey > scanEndKey) {
      return { pending: [], pastPending: [], todayPending: [], dateGroups: [] };
    }

    const currentTimeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const seenKeys = new Set();
    const pending = [];
    const pastPending = [];
    const todayPending = [];
    const groupMap = new Map();

    const startObj = parseDateKey(scanStartKey);
    const endObj = parseDateKey(scanEndKey);
    const cursor = new Date(startObj.getFullYear(), startObj.getMonth(), startObj.getDate());

    while (cursor <= endObj) {
      const dateKey = formatDateKey(cursor);
      if (dateKey > todayKey) break;

      const dayOfWeek = cursor.getDay();
      if ((dayOfWeek !== 0 || schedulePlan.allowSunday) && !isDateHoliday(dateKey).isHoliday) {
        const daySessions = getDateSessions(dateKey, now, schedulePlan);
        daySessions.forEach(session => {
          if (!session || !session.sessionKey || seenKeys.has(session.sessionKey)) return;
          if (!session.subject) return;

          // Exclude cancelled, holiday, already attended, and already absent sessions
          if (
            session.status === 'cancelled' ||
            session.status === 'holiday' ||
            session.status === 'attended' ||
            session.status === 'missed'
          ) {
            return;
          }

          // Exclude today's lectures whose endTime has not yet passed (Upcoming or In Progress)
          if (dateKey === todayKey && !includeTodayUpcoming) {
            if (session.status === 'upcoming' || session.status === 'in_progress') return;
            if (!isSessionEndTimePassed(dateKey, session, now)) return;
          }

          seenKeys.add(session.sessionKey);
          const isPast = dateKey < todayKey;
          const entry = {
            ...session,
            isPastPending: isPast,
            isToday: dateKey === todayKey,
            isPending: true
          };
          pending.push(entry);
          if (isPast) pastPending.push(entry);
          else todayPending.push(entry);

          if (!groupMap.has(dateKey)) {
            groupMap.set(dateKey, {
              dateKey,
              isToday: dateKey === todayKey,
              displayDate: formatDisplayDate(parseDateKey(dateKey)),
              sessions: []
            });
          }
          groupMap.get(dateKey).sessions.push(entry);
        });
      }

      cursor.setDate(cursor.getDate() + 1);
    }

    const dateGroups = Array.from(groupMap.values()).sort((a, b) => a.dateKey.localeCompare(b.dateKey));
    return { pending, pastPending, todayPending, dateGroups };
  }

  /**
   * Retrieve all scheduled, non-cancelled timetable classes for tomorrow (or a target date).
   * Excludes dates marked as holidays, cancelled classes, and components at/past their planned limit.
   */
  function getTomorrowScheduledClasses(targetDate) {
    const d = targetDate || getTomorrowDate();
    const dateKey = formatDateKey(d);

    const holidayInfo = isDateHoliday(dateKey);
    if (holidayInfo.isHoliday) {
      return [];
    }

    if (AppState.semesterSettings && AppState.semesterSettings.startDate && AppState.semesterSettings.endDate) {
      if (dateKey < AppState.semesterSettings.startDate || dateKey > AppState.semesterSettings.endDate) {
        return [];
      }
    }

    const sessions = getDateSessions(dateKey);
    return sessions
      .filter(s => s.status !== 'cancelled' && s.status !== 'holiday' && !s.isHoliday)
      .map(s => ({
        id: s.slotId,
        subjectId: s.subjectId,
        componentId: s.componentId,
        componentType: s.componentType,
        startTime: s.startTime,
        endTime: s.endTime,
        label: s.label
      }));
  }

  const TODAY_MARKED_HIDE_DELAY_MS = 15 * 60 * 1000;

  function getSessionMarkedTimestampMs(record) {
    if (!record || (record.status !== 'attended' && record.status !== 'missed')) return null;
    const raw = record.markedAt || record.updatedAt;
    if (!raw) return null;
    const ts = typeof raw === 'number' ? raw : Date.parse(raw);
    return Number.isFinite(ts) ? ts : null;
  }

  function isTodayScheduleCardHidden(record, referenceNow = new Date()) {
    if (!record || (record.status !== 'attended' && record.status !== 'missed')) return false;
    const markedMs = getSessionMarkedTimestampMs(record);
    if (markedMs === null) return false;
    const nowMs = (referenceNow instanceof Date ? referenceNow : new Date()).getTime();
    return (nowMs - markedMs) >= TODAY_MARKED_HIDE_DELAY_MS;
  }

  /**
   * Record or update session-level attendance from the calendar
   */
  function setSessionAttendance(sessionKey, dateKey, slotId, subjectId, componentId, newStatus, note = '', options = {}) {
    const existingRecord = AppState.calendarSessions[sessionKey] || null;
    const oldStatus = existingRecord ? existingRecord.status : 'not_recorded';
    const oldNote = existingRecord ? existingRecord.note : '';

    if (oldStatus === newStatus) return; // No change needed

    const isProtectedSession = oldStatus === 'cancelled' || oldStatus === 'holiday' || isDateHoliday(dateKey).isHoliday;
    if (isProtectedSession && (newStatus === 'attended' || newStatus === 'missed')) {
      showToast('Cancelled or holiday classes cannot be marked as attended or missed.', 'caution');
      return;
    }

    // Never allow holiday operations (or holiday-date cancellations unless explicitly overridden)
    // to overwrite previously recorded attended/missed attendance or decrement counts.
    const isHolidayProtectedRecorded =
      (oldStatus === 'attended' || oldStatus === 'missed') &&
      (newStatus === 'holiday' ||
        (newStatus === 'cancelled' &&
          (options.preserveRecorded ||
            (isDateHoliday(dateKey).isHoliday && !options.allowCancelRecordedOnHoliday))));
    if (isHolidayProtectedRecorded) {
      return;
    }

    let { subject, component } = findSubjectAndComponent(componentId);
    if (!component) {
      subject = findSubject(subjectId);
      if (subject && subject.components && subject.components.length > 0) {
        component = subject.components[0];
      }
    }

    if (component) {
      const deltaAttended = (newStatus === 'attended' ? 1 : 0) - (oldStatus === 'attended' ? 1 : 0);
      const deltaMissed = (newStatus === 'missed' ? 1 : 0) - (oldStatus === 'missed' ? 1 : 0);

      if (deltaAttended !== 0 || deltaMissed !== 0) {
        const total = Math.max(1, Math.floor(Number(component.totalClasses || component.totalSemesterClasses) || 40));
        const curAtt = Math.max(0, Math.floor(Number(component.attended) || 0));
        const curMiss = Math.max(0, Math.floor(Number(component.missed) || 0));
        const newAtt = Math.max(0, curAtt + deltaAttended);
        const newMiss = Math.max(0, curMiss + deltaMissed);
        const newHeld = newAtt + newMiss;

        if (newHeld > total) {
          showToast(`${subject.name} (${component.type}): All ${total} semester classes already recorded!`, 'caution');
          return;
        }

        // Lock mid-semester trackingStartDate before the first dated record is added
        // so pre-existing bulk prior counts never unlock fake historical pending slots.
        if (!component.trackingStartDate && (newStatus === 'attended' || newStatus === 'missed') && (curAtt + curMiss) > 0) {
          const datedCompleted = Object.values(AppState.calendarSessions || {}).filter(s =>
            s && s.componentId === component.id && (s.status === 'attended' || s.status === 'missed')
          ).length;
          if (datedCompleted === 0) {
            const semStart = (AppState.semesterSettings && AppState.semesterSettings.startDate) || getDefaultSemesterDates().startDate;
            const todayKey = formatDateKey(new Date());
            const anchorDate = dateKey < todayKey ? dateKey : todayKey;
            if (anchorDate > semStart) {
              component.trackingStartDate = anchorDate;
            }
          }
        }

        component.attended = newAtt;
        component.missed = newMiss;
        component.conducted = newHeld;
      }
    }

    if (newStatus === 'not_recorded' && !note) {
      delete AppState.calendarSessions[sessionKey];
    } else {
      const nowIso = new Date().toISOString();
      const nextRecord = {
        id: existingRecord ? existingRecord.id : generateId(),
        sessionKey,
        date: dateKey,
        slotId,
        subjectId: subject ? subject.id : subjectId,
        componentId: component ? component.id : componentId,
        componentType: component ? component.type : 'Theory',
        status: newStatus,
        note: note || (existingRecord ? existingRecord.note : ''),
        updatedAt: nowIso
      };
      if (newStatus === 'attended' || newStatus === 'missed') {
        nextRecord.markedAt = nowIso;
      }
      if (newStatus === 'cancelled' && options.cancelledByHolidayEventId) {
        nextRecord.cancelledByHolidayEventId = options.cancelledByHolidayEventId;
      }
      AppState.calendarSessions[sessionKey] = nextRecord;
    }

    const compLabel = (subject && subject.components && subject.components.length > 1)
      ? `${subject.name} (${component.type})`
      : (subject ? subject.name : 'Class');

    if (!options.skipUndo) {
      if (options.isUndo || (AppState.lastQuickUndoAction && AppState.lastQuickUndoAction.sessionKey === sessionKey && newStatus === 'not_recorded')) {
        AppState.lastQuickUndoAction = null;
      } else if (newStatus === 'attended' || newStatus === 'missed') {
        AppState.lastQuickUndoAction = {
          sessionKey,
          dateKey,
          slotId,
          subjectId: subject ? subject.id : subjectId,
          componentId: component ? component.id : componentId,
          previousStatus: oldStatus,
          previousNote: oldNote,
          newStatus,
          label: compLabel,
          dateLabel: formatShortDate(parseDateKey(dateKey))
        };
      }
    }

    if (!options.silent) {
      saveStateToStorage();
      renderApp();

      const statusLabels = {
        attended: 'Marked as Attended',
        missed: 'Marked as Missed',
        not_recorded: 'Reset to Not Recorded'
      };
      const undoCb = (!options.isUndo && (newStatus === 'attended' || newStatus === 'missed'))
        ? () => setSessionAttendance(sessionKey, dateKey, slotId, subject ? subject.id : subjectId, component ? component.id : componentId, oldStatus, oldNote, { isUndo: true })
        : null;
      showToast(`${compLabel}: ${statusLabels[newStatus] || newStatus}`, newStatus === 'missed' ? 'danger' : 'safe', undoCb);
    }
  }

  /**
   * Save (create or update) an academic event or holiday
   */
  function saveAcademicEvent(data) {
    const title = (data.title || '').trim();
    const date = (data.date || '').trim();
    if (!title || !date) return false;

    if (data.id) {
      const idx = AppState.academicEvents.findIndex(e => e.id === data.id);
      if (idx !== -1) {
        AppState.academicEvents[idx] = {
          ...AppState.academicEvents[idx],
          title,
          category: data.category || 'public_holiday',
          date,
          endDate: data.endDate || date,
          notes: (data.notes || '').trim()
        };
      }
    } else {
      AppState.academicEvents.push({
        id: generateId(),
        title,
        category: data.category || 'public_holiday',
        date,
        endDate: data.endDate || date,
        notes: (data.notes || '').trim()
      });
    }

    reconcileDailySessions();
    saveStateToStorage();
    renderApp();
    showToast(`Event "${title}" saved successfully`, 'safe');
    return true;
  }

  /**
   * Restore ONLY unrecorded sessions that were cancelled by removed unexpected-holiday event(s).
   * Strictly skips attended, missed, and individually cancelled sessions.
   */
  function restoreSessionsCancelledByHolidayEvents(removedEventIds, removedHolidayTitles, options = {}) {
    if (!removedEventIds || removedEventIds.size === 0) return 0;
    const targetDateKey = options.dateKey || null;
    const startDate = options.startDate || null;
    const endDate = options.endDate || null;
    let restoredSessionCount = 0;

    Object.keys(AppState.calendarSessions || {}).forEach(sKey => {
      const rec = AppState.calendarSessions[sKey];
      if (!rec || rec.status !== 'cancelled') return;
      if (targetDateKey && rec.date !== targetDateKey) return;
      if (!targetDateKey && startDate && endDate && (rec.date < startDate || rec.date > endDate)) return;

      const matchedById = Boolean(
        rec.cancelledByHolidayEventId && removedEventIds.has(rec.cancelledByHolidayEventId)
      );
      const matchedLegacyNote = Boolean(
        !rec.cancelledByHolidayEventId &&
        removedHolidayTitles &&
        removedHolidayTitles.size > 0 &&
        rec.note &&
        removedHolidayTitles.has(rec.note)
      );

      if (matchedById || matchedLegacyNote) {
        setSessionAttendance(
          sKey,
          rec.date,
          rec.slotId,
          rec.subjectId,
          rec.componentId,
          'not_recorded',
          '',
          { silent: true, skipUndo: true }
        );
        restoredSessionCount++;
      }
    });

    return restoredSessionCount;
  }

  /**
   * Delete an academic event or holiday
   */
  function deleteAcademicEvent(id) {
    const idx = AppState.academicEvents.findIndex(e => e.id === id);
    if (idx !== -1) {
      const event = AppState.academicEvents[idx];
      const title = event.title;
      const isUnexpectedHoliday = Boolean(
        event.holidayType === 'unexpected' && event.category === 'college_holiday'
      );
      const start = event.date;
      const end = event.endDate || event.date;

      AppState.academicEvents.splice(idx, 1);

      let restoredSessionCount = 0;
      if (isUnexpectedHoliday) {
        const removedEventIds = new Set(event.id ? [event.id] : []);
        const removedHolidayTitles = new Set(event.title ? [`Holiday: ${event.title}`] : []);
        restoredSessionCount = restoreSessionsCancelledByHolidayEvents(
          removedEventIds,
          removedHolidayTitles,
          start === end ? { dateKey: start } : { startDate: start, endDate: end }
        );
      }

      reconcileDailySessions();
      saveStateToStorage();
      renderApp();

      if (isUnexpectedHoliday && restoredSessionCount > 0) {
        const remainingHoliday = start ? isDateHoliday(start) : { isHoliday: false };
        if (remainingHoliday.isHoliday) {
          showToast(
            `Event "${title}" removed. "${remainingHoliday.event?.title || 'Holiday'}" still applies.`,
            'info'
          );
        } else {
          showToast(`Event "${title}" removed (${restoredSessionCount} suspended ${restoredSessionCount === 1 ? 'class' : 'classes'} restored)`, 'info');
        }
      } else {
        showToast(`Event "${title}" removed`, 'info');
      }
    }
  }

  /**
   * Lookup helpers
   */
  function findSubject(subjectId) {
    return AppState.subjects.find(s => s.id === subjectId) || null;
  }

  function findComponent(subjectId, componentId) {
    const sub = findSubject(subjectId);
    if (!sub || !Array.isArray(sub.components)) return null;
    if (!componentId) return sub.components[0] || null;
    return sub.components.find(c => c.id === componentId) || null;
  }

  function findSubjectAndComponent(componentIdOrCombined) {
    if (!componentIdOrCombined) return { subject: null, component: null };
    if (componentIdOrCombined.includes('::')) {
      const [sId, cId] = componentIdOrCombined.split('::');
      const sub = findSubject(sId);
      const comp = sub ? findComponent(sId, cId) : null;
      return { subject: sub, component: comp };
    }
    for (const sub of AppState.subjects) {
      if (Array.isArray(sub.components)) {
        for (const comp of sub.components) {
          if (comp.id === componentIdOrCombined) {
            return { subject: sub, component: comp };
          }
        }
      }
      if (sub.id === componentIdOrCombined) {
        return { subject: sub, component: sub.components ? sub.components[0] : null };
      }
    }
    return { subject: null, component: null };
  }

  /**
   * Anchor trackingStartDate on components that begin mid-semester with bulk prior counts
   * so historical slots before tracking started are never fabricated.
   */
  function applyMidSemesterTrackingDates(subjects, semStart, referenceNow = new Date(), sessionsMap = null, options = {}) {
    const nowObj = referenceNow instanceof Date ? referenceNow : new Date();
    const todayKey = formatDateKey(nowObj);
    const currentHHMM = `${pad2(nowObj.getHours())}:${pad2(nowObj.getMinutes())}`;
    const includesTodayCompleted = Boolean(options && options.includesTodayCompleted);
    const sessions = (sessionsMap && typeof sessionsMap === 'object') ? sessionsMap : (AppState.calendarSessions || {});
    const datedByComp = new Map();
    Object.values(sessions).forEach(sess => {
      if (!sess || !sess.componentId) return;
      if (sess.status !== 'attended' && sess.status !== 'missed') return;
      datedByComp.set(sess.componentId, (datedByComp.get(sess.componentId) || 0) + 1);
    });
    (subjects || []).forEach(sub => {
      (sub.components || []).forEach(comp => {
        if (!comp || comp.trackingStartDate) return;
        const datedCompleted = datedByComp.get(comp.id) || 0;
        const compCompleted = (Number(comp.attended) || 0) + (Number(comp.missed) || 0);
        const bulkPrior = Math.max(0, compCompleted - datedCompleted);
        if (bulkPrior > 0 && semStart) {
          if (includesTodayCompleted && todayKey >= semStart) {
            comp.trackingStartDate = todayKey;
            comp.trackingStartEndTime = currentHHMM;
          } else if (todayKey > semStart) {
            comp.trackingStartDate = todayKey;
          }
        }
      });
    });
  }

  /**
   * Reconcile persisted Daily Mode calendarSessions whenever timetable, subjects,
   * semester boundaries, holidays, or cancellations change.
   */
  function reconcileDailySessions(options = {}) {
    if (!AppState.isSetupCompleted && !options.force) return 0;
    const defaultDates = getDefaultSemesterDates();
    const semStart = (AppState.semesterSettings && AppState.semesterSettings.startDate) || defaultDates.startDate;
    const semEnd = (AppState.semesterSettings && AppState.semesterSettings.endDate) || defaultDates.endDate;
    applyMidSemesterTrackingDates(AppState.subjects, semStart, options.now);
    return generateSemesterTimetableSessions(semStart, semEnd, {
      skipSave: true,
      now: options.now
    });
  }

  /**
   * Automatic Semester-Wide Timetable Generation
   * Generates dated class sessions independently per component (Theory/Lab) capped at planned totalClasses.
   * Respects effective tracking start date, prior bulk counts, genuine history, holidays, and cancelled sessions.
   * Preserves existing session IDs & attendance records cleanly without duplicates.
   */
  function generateSemesterTimetableSessions(startDate, endDate, options = {}) {
    const semStart = startDate || (AppState.semesterSettings && AppState.semesterSettings.startDate) || getDefaultSemesterDates().startDate;
    const semEnd = endDate || (AppState.semesterSettings && AppState.semesterSettings.endDate) || getDefaultSemesterDates().endDate;

    if (!semStart || !semEnd || semStart > semEnd) {
      return 0;
    }

    const now = options.now instanceof Date ? options.now : new Date();
    const plan = computeCappedComponentSchedules({
      startDate: semStart,
      endDate: semEnd,
      now
    });

    // Clean up stale non-historical sessions (not_recorded / upcoming / holiday) beyond cap or outside semester
    // NEVER delete genuine 'attended', 'missed', or 'cancelled' history.
    if (!options.preserveExistingUnrecorded) {
      Object.keys(AppState.calendarSessions).forEach(sKey => {
        const rec = AppState.calendarSessions[sKey];
        if (!rec) return;
        const isHistory = rec.status === 'attended' || rec.status === 'missed' || rec.status === 'cancelled';
        if (isHistory) return;
        if (!plan.allowedUnmarkedKeys.has(sKey)) {
          delete AppState.calendarSessions[sKey];
        }
      });
    }

    // Slot lookup by id for fast generation
    const slotById = new Map();
    (AppState.timetable || []).forEach(slot => {
      if (slot && slot.id) slotById.set(slot.id, slot);
    });

    let generatedCount = 0;

    // Generate or preserve allowed recurring sessions in chronological order
    Array.from(plan.allowedUnmarkedKeys).sort().forEach(sessionKey => {
      const existing = AppState.calendarSessions[sessionKey];
      if (existing) {
        if (existing.status === 'holiday') {
          existing.status = 'not_recorded';
          existing.note = '';
          existing.updatedAt = new Date().toISOString();
        }
        generatedCount++;
        return;
      }

      const sepIdx = sessionKey.indexOf('_');
      const dateKey = sessionKey.slice(0, sepIdx);
      const slotId = sessionKey.slice(sepIdx + 1);
      const slot = slotById.get(slotId);
      if (!slot) return;

      const { component } = findSubjectAndComponent(slot.componentId);
      AppState.calendarSessions[sessionKey] = {
        id: generateId(),
        sessionKey,
        date: dateKey,
        slotId: slot.id,
        subjectId: slot.subjectId,
        componentId: slot.componentId,
        componentType: slot.componentType || (component ? component.type : 'Theory'),
        status: 'not_recorded',
        note: '',
        updatedAt: new Date().toISOString()
      };
      generatedCount++;
    });

    if (!options.skipSave) {
      saveStateToStorage();
    }
    return generatedCount;
  }

  /**
   * Apply changes to weekly timetable with an effective date.
   * Historical sessions before effective date remain intact.
   */
  function applyTimetableSlotWithEffectiveDate(slotData, action, effectiveDate = null) {
    const effDate = effectiveDate || formatDateKey(new Date());

    if (action === 'add') {
      slotData.effectiveFrom = effDate;
      AppState.timetable.push(slotData);
      const semStart = (AppState.semesterSettings && AppState.semesterSettings.startDate) || effDate;
      generateSemesterTimetableSessions(semStart, AppState.semesterSettings?.endDate, { skipSave: true });
    } else if (action === 'edit') {
      const idx = AppState.timetable.findIndex(s => s.id === slotData.id);
      if (idx !== -1) {
        AppState.timetable[idx] = { ...AppState.timetable[idx], ...slotData };
        Object.keys(AppState.calendarSessions).forEach(key => {
          const sess = AppState.calendarSessions[key];
          if (sess.slotId === slotData.id && sess.date >= effDate) {
            sess.subjectId = slotData.subjectId;
            sess.componentId = slotData.componentId;
            sess.componentType = slotData.componentType;
          }
        });
      }
      reconcileDailySessions();
    } else if (action === 'delete') {
      const slotId = slotData.id || slotData;
      AppState.timetable = AppState.timetable.filter(s => s.id !== slotId);
      Object.keys(AppState.calendarSessions).forEach(key => {
        const sess = AppState.calendarSessions[key];
        if (sess.slotId === slotId && sess.date >= effDate) {
          if (sess.status === 'not_recorded' || sess.status === 'upcoming') {
            delete AppState.calendarSessions[key];
          }
        }
      });
      reconcileDailySessions();
    }

    saveStateToStorage();
    renderApp();
  }

  function getAllComponents(subjects = AppState.subjects) {
    const result = [];
    for (const sub of subjects) {
      if (Array.isArray(sub.components)) {
        for (const comp of sub.components) {
          result.push({
            subject: sub,
            component: comp,
            subjectId: sub.id,
            componentId: comp.id,
            displayName: sub.components.length > 1 ? `${sub.name} — ${comp.type}` : sub.name
          });
        }
      }
    }
    return result;
  }

  /* ==========================================================================
     3. Core Attendance Mathematics Engine (Total Semester Model)
     ========================================================================== */

  /**
   * Calculate all statistics, bunk allowance, recovery requirements for a single
   * attendance component (or subject tracker) using the total-semester-classes model.
   *
   * Parameters:
   * Supports either an object { totalClasses, attended, missed, requiredPercentage }
   * or individual arguments (totalClasses, attended, missed, requiredPercentage, cautionMargin).
   */
  function calculateSubjectStats(subjectOrTotal, attendedArg, missedArg, requiredPercentageArg, cautionMarginArg) {
    let subject;
    let cautionMargin;

    if (subjectOrTotal && typeof subjectOrTotal === 'object') {
      subject = subjectOrTotal;
      cautionMargin = attendedArg !== undefined ? Number(attendedArg) : AppState.settings.cautionMargin;
    } else {
      subject = {
        totalClasses: subjectOrTotal,
        attended: attendedArg,
        missed: missedArg,
        requiredPercentage: requiredPercentageArg
      };
      cautionMargin = cautionMarginArg !== undefined ? Number(cautionMarginArg) : AppState.settings.cautionMargin;
    }

    const name = subject.name || subject.type || 'Component';
    const totalClasses = Math.max(1, Math.floor(Number(subject.totalClasses || subject.totalSemesterClasses) || (subject.conducted ? Math.max(subject.conducted, 40) : 40)));
    const attended = Math.max(0, Math.floor(Number(subject.attended) || 0));

    let missed = 0;
    if (subject.missed !== undefined) {
      missed = Math.max(0, Math.floor(Number(subject.missed) || 0));
    } else if (subject.conducted !== undefined) {
      missed = Math.max(0, Math.floor(Number(subject.conducted) || 0) - attended);
    }

    const requiredPercentage = Math.min(100, Math.max(1, Number(subject.requiredPercentage) || 75));
    cautionMargin = Math.max(0, Number(cautionMargin) || 2.0);

    // Classes held so far: H = attended + missed
    const held = Math.min(totalClasses, attended + missed);
    const validAttended = Math.min(attended, held);
    const validMissed = held - validAttended;

    // Remaining classes: R = T - H
    const remaining = Math.max(0, totalClasses - held);

    // A. Attendance percentage so far
    let currentPercentage = 0;
    let formattedCurrentPercentage = 'No classes recorded yet';
    let hasClassesHeld = held > 0;

    if (hasClassesHeld) {
      currentPercentage = (validAttended / held) * 100;
      formattedCurrentPercentage = currentPercentage.toFixed(1) + '%';
    }

    // B. Maximum total absences allowed across the semester:
    // floor(T * (100 - P) / 100)
    const maxTotalAbsencesAllowed = Math.floor(Math.round((totalClasses * (100 - requiredPercentage) / 100) * 1e8) / 1e8);

    // Minimum total attended required across the semester to finish >= P%:
    // ceil(T * P / 100)
    const minTotalAttendedRequired = Math.ceil(Math.round((totalClasses * requiredPercentage / 100) * 1e8) / 1e8);

    // Minimum remaining classes to attend to reach P% by end of semester:
    const minRemainingToAttend = Math.max(0, minTotalAttendedRequired - validAttended);

    // Is reaching P% by end of semester mathematically possible?
    const maxPossibleFinalAttended = validAttended + remaining;
    const isRecoverableBySemesterEnd = maxPossibleFinalAttended >= minTotalAttendedRequired;

    // Check if student currently meets the target percentage
    let isMeetingCurrentTarget = true;
    if (hasClassesHeld) {
      const roundedCurrent = Math.round(currentPercentage * 100) / 100;
      isMeetingCurrentTarget = roundedCurrent >= requiredPercentage;
    } else {
      isMeetingCurrentTarget = true; // No classes held yet
    }

    let additionalAbsencesAllowed = 0;
    let recoveryConsecutiveClasses = 0;
    let status = 'safe';
    let statusClass = 'status-safe';
    let statusText = 'On Track';
    let message = '';

    if (!isMeetingCurrentTarget) {
      // If student is already below required attendance percentage,
      // show zero safe additional absences and calculate recovery requirement
      additionalAbsencesAllowed = 0;
      status = 'danger';
      statusClass = 'status-danger';
      statusText = 'Below Target';

      if (requiredPercentage >= 100) {
        recoveryConsecutiveClasses = Infinity;
        message = 'Target 100% cannot be achieved because classes were already missed.';
      } else {
        // Consecutive classes needed right now to bring current attendance to P%:
        const diff = (requiredPercentage * held - 100 * validAttended) / (100 - requiredPercentage);
        recoveryConsecutiveClasses = Math.max(1, Math.ceil(Math.round(diff * 1e8) / 1e8));

        if (!isRecoverableBySemesterEnd) {
          message = `Shortage: ${formattedCurrentPercentage}. Even attending all ${remaining} remaining classes cannot reach ${requiredPercentage}% by semester end (max possible: ${((maxPossibleFinalAttended / totalClasses) * 100).toFixed(1)}%).`;
        } else {
          message = `Shortage: ${formattedCurrentPercentage}. Need next ${recoveryConsecutiveClasses} consecutive class${recoveryConsecutiveClasses === 1 ? '' : 'es'} to recover, and must attend at least ${minRemainingToAttend} of ${remaining} remaining classes.`;
        }
      }
    } else {
      // Meeting current target (or no classes held yet)
      const theoreticalAbsencesLeft = maxTotalAbsencesAllowed - validMissed;
      // Cannot bunk more than remaining classes, and cannot be negative
      additionalAbsencesAllowed = Math.max(0, Math.min(remaining, theoreticalAbsencesLeft));

      if (remaining === 0) {
        status = 'safe';
        statusClass = 'status-safe';
        statusText = 'Completed';
        message = `Semester completed! Final attendance: ${formattedCurrentPercentage}.`;
      } else if (additionalAbsencesAllowed === 0) {
        status = 'caution';
        statusClass = 'status-caution';
        statusText = 'Caution';
        message = `At limit: 0 additional absences allowed. Must attend all ${minRemainingToAttend} remaining classes.`;
      } else if (hasClassesHeld && (currentPercentage - requiredPercentage <= cautionMargin)) {
        status = 'caution';
        statusClass = 'status-caution';
        statusText = 'Caution';
        message = `Close to limit: ${additionalAbsencesAllowed} safe absence${additionalAbsencesAllowed === 1 ? '' : 's'} remaining out of ${remaining} classes left.`;
      } else {
        status = 'safe';
        statusClass = 'status-safe';
        statusText = 'On Track';
        message = `Safe buffer: can miss up to ${additionalAbsencesAllowed} of the ${remaining} remaining classes.`;
      }
    }

    // C. Projected final attendance metrics:
    const finalIfAllRemainingAttended = ((validAttended + remaining) / totalClasses) * 100;
    const finalIfMaxBunkUsed = ((validAttended + (remaining - additionalAbsencesAllowed)) / totalClasses) * 100;
    const finalIfAllRemainingMissed = (validAttended / totalClasses) * 100;

    return {
      name,
      totalClasses,
      totalSemesterClasses: totalClasses,
      attended: validAttended,
      missed: validMissed,
      conducted: held,
      held,
      remaining,
      requiredPercentage,
      currentPercentage,
      percentage: currentPercentage,
      formattedCurrentPercentage,
      formattedPercentage: hasClassesHeld ? currentPercentage.toFixed(1) + '%' : '0.0%',
      hasClassesHeld,
      maxTotalAbsencesAllowed,
      minTotalAttendedRequired,
      minRemainingToAttend,
      additionalAbsencesAllowed,
      safeBunks: additionalAbsencesAllowed,
      recoveryConsecutiveClasses,
      recoveryClasses: recoveryConsecutiveClasses,
      unrecoverable: !isRecoverableBySemesterEnd,
      isRecoverableBySemesterEnd,
      finalIfAllRemainingAttended,
      finalIfMaxBunkUsed,
      finalIfAllRemainingMissed,
      status,
      statusClass,
      statusText,
      message
    };
  }

  /**
   * Calculate parent subject compliance & aggregated summary.
   * High theory attendance NEVER compensates for low lab attendance.
   * If any component is in danger, parent subject is in danger.
   */
  function calculateParentSubjectStats(subject, cautionMarginArg) {
    const margin = cautionMarginArg !== undefined ? Number(cautionMarginArg) : AppState.settings.cautionMargin;
    const components = Array.isArray(subject.components) ? subject.components : [];
    const componentStats = components.map(c => calculateSubjectStats(c, margin));

    let overallStatus = 'safe';
    let statusClass = 'status-safe';
    let statusText = 'On Track';

    const hasDanger = componentStats.some(s => s.status === 'danger');
    const hasCaution = componentStats.some(s => s.status === 'caution');

    if (hasDanger) {
      overallStatus = 'danger';
      statusClass = 'status-danger';
      statusText = 'Below Target';
    } else if (hasCaution) {
      overallStatus = 'caution';
      statusClass = 'status-caution';
      statusText = 'Caution';
    }

    let totalAttended = 0;
    let totalMissed = 0;
    let totalHeld = 0;
    let totalSemesterClasses = 0;

    for (const s of componentStats) {
      totalAttended += s.attended;
      totalMissed += s.missed;
      totalHeld += s.held;
      totalSemesterClasses += s.totalClasses;
    }

    const informationalPercentage = totalHeld > 0 ? (totalAttended / totalHeld) * 100 : 0;
    const formattedInformationalPercentage = totalHeld > 0 ? informationalPercentage.toFixed(1) + '%' : '0.0%';

    return {
      subject,
      componentStats,
      overallStatus,
      statusClass,
      statusText,
      hasShortage: hasDanger,
      informationalOverall: {
        totalAttended,
        totalMissed,
        totalHeld,
        totalSemesterClasses,
        percentage: informationalPercentage,
        formattedPercentage: formattedInformationalPercentage
      }
    };
  }

  /**
   * Calculate overall attendance across all subjects and components.
   * Overall = sum(attended) / sum(held) * 100 (raw counts, never averaged percentages).
   */
  function calculateOverallAttendance(subjects) {
    if (!subjects || subjects.length === 0) {
      return {
        totalAttended: 0,
        totalMissed: 0,
        totalHeld: 0,
        totalSemesterClasses: 0,
        totalRemaining: 0,
        percentage: 0,
        formattedPercentage: '0.0%',
        hasData: false
      };
    }

    let totalAttended = 0;
    let totalMissed = 0;
    let totalHeld = 0;
    let totalSemesterClasses = 0;

    for (const s of subjects) {
      const components = Array.isArray(s.components) && s.components.length > 0 ? s.components : [s];
      for (const c of components) {
        const stats = calculateSubjectStats(c);
        totalAttended += stats.attended;
        totalMissed += stats.missed;
        totalHeld += stats.held;
        totalSemesterClasses += stats.totalClasses;
      }
    }

    const totalRemaining = Math.max(0, totalSemesterClasses - totalHeld);

    if (totalHeld === 0) {
      return {
        totalAttended: 0,
        totalMissed: 0,
        totalHeld: 0,
        totalSemesterClasses,
        totalRemaining,
        totalConducted: 0,
        percentage: 0,
        formattedPercentage: '0.0%',
        hasData: false
      };
    }

    const percentage = (totalAttended / totalHeld) * 100;
    return {
      totalAttended,
      totalMissed,
      totalHeld,
      totalConducted: totalHeld,
      totalSemesterClasses,
      totalRemaining,
      percentage,
      formattedPercentage: percentage.toFixed(1) + '%',
      hasData: true
    };
  }

  /**
   * Simulate consequences of tomorrow's schedule and absences
   * under the fixed total-semester-classes model, evaluated per component.
   * If selectedMissClassIds is omitted or null, assumes user will be absent
   * from every scheduled non-cancelled class.
   */
  function simulateTomorrowAttendance(subjects, scheduledClasses, selectedMissClassIds) {
    const missSet = (selectedMissClassIds !== undefined && selectedMissClassIds !== null)
      ? new Set(selectedMissClassIds)
      : new Set((scheduledClasses || []).map(sc => sc.id));

    if (!scheduledClasses || scheduledClasses.length === 0) {
      return {
        hasClassesTomorrow: false,
        outcome: 'No classes scheduled tomorrow.',
        outcomeType: 'info',
        subjectSimulations: [],
        alreadyBelowSubjects: [],
        newlyBelowSubjects: [],
        cautionSubjects: [],
        safeSubjects: [],
        totalPlanned: 0,
        totalMissed: 0,
        explanation: 'There are no timetable classes scheduled for tomorrow.'
      };
    }

    // Tally planned and missed classes per component
    const countsPerComponent = new Map();
    const subList = Array.isArray(subjects) && subjects.length > 0 ? subjects : AppState.subjects;

    for (const sc of scheduledClasses) {
      let subject = null;
      let component = null;
      for (const sub of subList) {
        if (Array.isArray(sub.components)) {
          for (const comp of sub.components) {
            if (comp.id === sc.componentId) {
              subject = sub;
              component = comp;
              break;
            }
          }
        }
        if (subject) break;
      }
      if (!subject || !component) {
        ({ subject, component } = findSubjectAndComponent(sc.componentId));
      }
      if (!subject || !component) continue;

      if (!countsPerComponent.has(component.id)) {
        countsPerComponent.set(component.id, {
          subject,
          component,
          planned: 0,
          missed: 0,
          classes: []
        });
      }
      const item = countsPerComponent.get(component.id);
      item.planned += 1;
      item.classes.push(sc);
      if (missSet.has(sc.id)) {
        item.missed += 1;
      }
    }

    const subjectSimulations = [];
    const alreadyBelowSubjects = [];
    const newlyBelowSubjects = [];
    const cautionSubjects = [];
    const safeSubjects = [];
    let totalPlanned = 0;
    let totalMissed = 0;

    for (const [componentId, item] of countsPerComponent.entries()) {
      const { subject, component, planned, missed } = item;
      totalPlanned += planned;
      totalMissed += missed;

      const currentStats = calculateSubjectStats(component, AppState.settings.cautionMargin);
      const attendedTomorrow = planned - missed;
      const missedTomorrow = missed;

      // Calculation rules:
      // A = Current attended classes
      // M = Current missed classes
      // N = Tomorrow's scheduled, non-cancelled classes
      const A = currentStats.attended;
      const M = currentStats.missed;
      const N = planned;

      // Simulated figures:
      const projectedAttended = A + attendedTomorrow;
      const projectedMissed = M + missedTomorrow;
      const projectedHeld = projectedAttended + projectedMissed;
      // Handle zero denominators safely
      const projectedPercentage = projectedHeld > 0 ? (projectedAttended / projectedHeld) * 100 : 0;

      const totalSemesterClasses = Math.max(
        currentStats.totalClasses || 40,
        projectedHeld
      );

      const projectedStats = calculateSubjectStats({
        name: `${subject.name} (${component.type})`,
        totalClasses: totalSemesterClasses,
        attended: projectedAttended,
        missed: projectedMissed,
        requiredPercentage: component.requiredPercentage
      }, AppState.settings.cautionMargin);

      // Verify projected percentage matches mathematical definition
      if (projectedHeld > 0) {
        projectedStats.percentage = projectedPercentage;
        projectedStats.formattedPercentage = projectedPercentage.toFixed(1) + '%';
      }

      const wasBelow = currentStats.status === 'danger' || (currentStats.held > 0 && currentStats.percentage < component.requiredPercentage);
      const isBelow = projectedStats.status === 'danger' || (projectedHeld > 0 && projectedStats.percentage < component.requiredPercentage);

      const displayName = (subject.components && subject.components.length > 1)
        ? `${subject.name} — ${component.type}`
        : `${subject.name} (${component.type})`;

      const simItem = {
        subject,
        subjectId: subject.id,
        component,
        componentId: component.id,
        name: subject.name,
        componentType: component.type,
        displayName,
        totalClasses: currentStats.totalClasses,
        plannedTomorrow: planned,
        missedTomorrow,
        attendedTomorrow,
        currentStats,
        projectedStats,
        wasBelow,
        isBelow,
        changeInPercentage: projectedStats.percentage - currentStats.percentage
      };

      subjectSimulations.push(simItem);

      if (wasBelow) {
        alreadyBelowSubjects.push(simItem);
      } else if (isBelow) {
        newlyBelowSubjects.push(simItem);
      } else if (projectedStats.status === 'caution') {
        cautionSubjects.push(simItem);
      } else {
        safeSubjects.push(simItem);
      }
    }

    // Determine official outcome (independent component checks)
    let outcome = '';
    let outcomeType = 'safe'; // 'safe', 'caution', 'danger', 'info'
    let explanation = '';

    const anyAbsenceInAlreadyBelow = alreadyBelowSubjects.some(s => s.missedTomorrow > 0);

    if (newlyBelowSubjects.length > 0 || anyAbsenceInAlreadyBelow) {
      outcome = 'Not safe: Your selected day off takes one or more subjects below their required attendance.';
      outcomeType = 'danger';

      const reasons = [];
      if (newlyBelowSubjects.length > 0) {
        const names = newlyBelowSubjects.map(s => `${s.displayName} (drops from ${s.currentStats.formattedPercentage} to ${s.projectedStats.formattedPercentage}, below required ${s.component.requiredPercentage}%)`).join(', ');
        reasons.push(`Causes ${names}.`);
      }
      if (anyAbsenceInAlreadyBelow) {
        const missingExisting = alreadyBelowSubjects.filter(s => s.missedTomorrow > 0);
        const names = missingExisting.map(s => `${s.displayName} (already at ${s.currentStats.formattedPercentage}, drops further to ${s.projectedStats.formattedPercentage})`).join(', ');
        reasons.push(`${names} is already in attendance shortage; missing tomorrow will deepen the deficit.`);
      }
      explanation = reasons.join(' ');
    } else if (alreadyBelowSubjects.length > 0) {
      outcome = 'Caution: Your selected day off puts one or more subjects close to their attendance limits.';
      outcomeType = 'caution';
      explanation = `Notice: ${alreadyBelowSubjects.map(s => s.displayName).join(', ')} is currently below target (${alreadyBelowSubjects.map(s => s.currentStats.formattedPercentage).join(', ')}), although you plan to attend all tomorrow's classes for it to recover.`;
    } else if (cautionSubjects.length > 0) {
      outcome = 'Caution: Your selected day off puts one or more subjects close to their attendance limits.';
      outcomeType = 'caution';
      const names = cautionSubjects.map(s => {
        if (s.projectedStats.safeBunks === 0) {
          return `${s.displayName} (leaves 0 safe bunks remaining at ${s.projectedStats.formattedPercentage})`;
        } else {
          return `${s.displayName} (projected at ${s.projectedStats.formattedPercentage}, within ${AppState.settings.cautionMargin}% caution margin of target ${s.component.requiredPercentage}%)`;
        }
      }).join(', ');
      explanation = `Tomorrow's absences will leave ${names}. Any further absences will risk falling below target.`;
    } else {
      outcome = 'Your selected day off stays within all configured attendance targets.';
      outcomeType = 'safe';
      explanation = 'All scheduled components remain safely above their required attendance thresholds with buffer remaining.';
    }

    return {
      hasClassesTomorrow: true,
      outcome,
      outcomeType,
      subjectSimulations,
      alreadyBelowSubjects,
      newlyBelowSubjects,
      cautionSubjects,
      safeSubjects,
      totalPlanned,
      totalMissed,
      explanation
    };
  }

  /* ==========================================================================
     4. UI Rendering Functions
     ========================================================================== */

  function updateSidebarSummary() {
    const overall = calculateOverallAttendance(AppState.subjects);
    const sidebarOverallVal = document.getElementById('sidebar-overall-val');
    const sidebarOverallSub = document.getElementById('sidebar-overall-sub');
    const sidebarSubCount = document.getElementById('sidebar-subject-count');
    if (sidebarOverallVal) sidebarOverallVal.textContent = overall.formattedPercentage;
    if (sidebarOverallSub) sidebarOverallSub.textContent = `${overall.totalAttended} attended • ${overall.totalRemaining} left`;
    if (sidebarSubCount) sidebarSubCount.textContent = AppState.subjects.length;
  }

  /**
   * Render Dashboard View
   */
  function renderDashboard() {
    const effectiveMode = getEffectiveAppMode();
    AppState.appMode = effectiveMode;

    // 0. Update Mode Indicator Badge in header (No Daily Mode badge on dashboard)
    const welcomeInfo = document.getElementById('dash-welcome-info');
    const modeBadge = document.getElementById('dash-mode-indicator-badge');
    if (welcomeInfo) {
      welcomeInfo.style.display = effectiveMode === APP_MODES.SETUP ? 'block' : 'none';
    }
    if (modeBadge) {
      if (effectiveMode === APP_MODES.SETUP) {
        modeBadge.textContent = 'SETUP IN PROGRESS';
        modeBadge.className = 'badge badge-caution dash-mode-badge';
        modeBadge.style.display = 'inline-flex';
      } else {
        modeBadge.style.display = 'none';
        modeBadge.textContent = '';
      }
    }

    const setupContainer = document.getElementById('dash-setup-mode-container');
    const dailyContainer = document.getElementById('dash-daily-mode-container');

    if (effectiveMode === APP_MODES.SETUP) {
      if (setupContainer) setupContainer.style.display = 'block';
      if (dailyContainer) dailyContainer.style.display = 'none';
      renderSetupModeDashboard();
      return;
    }

    // DAILY_MODE:
    if (setupContainer) setupContainer.style.display = 'none';
    if (dailyContainer) dailyContainer.style.display = 'block';

    const overall = calculateOverallAttendance(AppState.subjects);
    const overallPercentEl = document.getElementById('dash-overall-percent');
    const overallBarEl = document.getElementById('dash-overall-bar');
    const overallClassesEl = document.getElementById('dash-overall-classes');

    if (overallPercentEl) overallPercentEl.textContent = overall.formattedPercentage;
    if (overallBarEl) {
      overallBarEl.style.width = Math.min(100, overall.percentage) + '%';
      overallBarEl.style.backgroundColor = overall.percentage >= AppState.settings.defaultTarget ? 'var(--color-safe)' : 'var(--color-danger)';
    }
    if (overallClassesEl) {
      overallClassesEl.textContent = `${overall.totalAttended} attended • ${overall.totalMissed} missed (${overall.totalHeld} held / ${overall.totalSemesterClasses} semester classes)`;
    }

    // Sidebar overall indicator
    const sidebarOverallVal = document.getElementById('sidebar-overall-val');
    const sidebarOverallSub = document.getElementById('sidebar-overall-sub');
    if (sidebarOverallVal) sidebarOverallVal.textContent = overall.formattedPercentage;
    if (sidebarOverallSub) sidebarOverallSub.textContent = `${overall.totalAttended} attended • ${overall.totalRemaining} left`;

    // Counts across components
    let dangerComponentCount = 0;
    let dangerComponentNames = [];
    let theoryCount = 0;
    let labCount = 0;

    const allComps = getAllComponents(AppState.subjects);
    allComps.forEach(item => {
      const stats = calculateSubjectStats(item.component);
      if (stats.status === 'danger') {
        dangerComponentCount++;
        dangerComponentNames.push(item.displayName);
      }

      if (item.component.type === 'Lab') labCount++;
      else theoryCount++;
    });

    // Treat whole subjects as the target unit (not Theory and Lab separately)
    let safeSubjectCount = 0;
    let dangerSubjectCount = 0;
    AppState.subjects.forEach(sub => {
      const parentStats = calculateParentSubjectStats(sub);
      if (parentStats.overallStatus === 'danger') {
        dangerSubjectCount++;
      } else {
        safeSubjectCount++;
      }
    });

    const totalSubjectsEl = document.getElementById('dash-total-subjects');
    const subjectTypesEl = document.getElementById('dash-subject-types');
    const safeSubjectsEl = document.getElementById('dash-safe-subjects');
    const dangerSubjectsEl = document.getElementById('dash-danger-subjects');
    const dangerSummaryEl = document.getElementById('dash-danger-summary');
    const sidebarSubCount = document.getElementById('sidebar-subject-count');

    if (totalSubjectsEl) totalSubjectsEl.textContent = AppState.subjects.length;
    if (subjectTypesEl) subjectTypesEl.textContent = `${allComps.length} components (${theoryCount} Theory • ${labCount} Lab)`;
    if (safeSubjectsEl) safeSubjectsEl.textContent = safeSubjectCount;
    if (dangerSubjectsEl) dangerSubjectsEl.textContent = dangerSubjectCount;
    if (dangerSummaryEl) {
      dangerSummaryEl.textContent = dangerSubjectCount === 1 ? '1 subject below target' : `${dangerSubjectCount} subjects below target`;
    }
    if (sidebarSubCount) sidebarSubCount.textContent = AppState.subjects.length;

    // 1. Large Circular Progress Ring
    const overallCircle = document.getElementById('dash-overall-circle');
    const overallStatusPill = document.getElementById('dash-overall-status-pill');
    const overallStatusText = document.getElementById('dash-overall-status-text');
    const overallTargetText = document.getElementById('dash-overall-target-text');
    const ringAttended = document.getElementById('dash-ring-attended');
    const ringMissed = document.getElementById('dash-ring-missed');
    const ringBunks = document.getElementById('dash-ring-bunks');

    const defaultTarget = (AppState.settings && AppState.settings.defaultTarget) ? AppState.settings.defaultTarget : 75;
    if (overallTargetText) overallTargetText.textContent = `Target: ${defaultTarget}%`;
    if (ringAttended) ringAttended.textContent = overall.totalAttended;
    if (ringMissed) ringMissed.textContent = overall.totalMissed;

    let totalSafeBunks = 0;
    allComps.forEach(item => {
      const stats = calculateSubjectStats(item.component);
      if (stats.safeBunks > 0) totalSafeBunks += stats.safeBunks;
    });
    if (ringBunks) ringBunks.textContent = totalSafeBunks;

    if (overallCircle) {
      const radius = (overallCircle.getAttribute && parseFloat(overallCircle.getAttribute('r'))) || 74;
      const circumference = 2 * Math.PI * radius;
      overallCircle.style.strokeDasharray = circumference;
      const safePercent = Math.min(100, Math.max(0, overall.percentage));
      const offset = circumference - (safePercent / 100) * circumference;
      overallCircle.style.strokeDashoffset = offset;

      let ringColor = 'var(--color-safe)';
      let ringGlow = 'rgba(16, 185, 129, 0.35)';
      let statusLabel = 'On Track';
      let pillClass = 'badge badge-safe';

      if (overall.totalHeld === 0) {
        ringColor = 'var(--text-muted)';
        ringGlow = 'none';
        statusLabel = 'No Classes Yet';
        pillClass = 'badge badge-subtle';
      } else if (overall.percentage < defaultTarget) {
        ringColor = 'var(--color-danger)';
        ringGlow = 'rgba(239, 68, 68, 0.4)';
        statusLabel = 'Below Target';
        pillClass = 'badge badge-danger';
      } else if (overall.percentage < defaultTarget + (AppState.settings.cautionMargin || 2)) {
        ringColor = 'var(--color-caution)';
        ringGlow = 'rgba(245, 158, 11, 0.4)';
        statusLabel = 'Near Margin';
        pillClass = 'badge badge-caution';
      }

      overallCircle.style.stroke = ringColor;
      overallCircle.style.filter = `drop-shadow(0 0 8px ${ringGlow})`;

      if (overallStatusText) overallStatusText.textContent = statusLabel;
      if (overallStatusPill) {
        overallStatusPill.textContent = statusLabel;
        overallStatusPill.className = pillClass;
      }
      const overallStatusBadge = document.getElementById('dash-overall-status-badge');
      if (overallStatusBadge) {
        overallStatusBadge.textContent = statusLabel;
        overallStatusBadge.className = pillClass;
      }
    }

    // 2. Today's Schedule Card
    const today = new Date();
    const todayDayOfWeek = today.getDay();
    const todayDateKey = formatDateKey(today);
    const dayLabelEl = document.getElementById('dash-today-day-label');
    const dateTitleEl = document.getElementById('dash-today-date-title');
    const countBadgeEl = document.getElementById('dash-today-count-badge');
    const scheduleListEl = document.getElementById('dash-today-schedule-list');

    if (dayLabelEl) dayLabelEl.textContent = `${DAY_NAMES[todayDayOfWeek]} Schedule`;
    if (dateTitleEl) dateTitleEl.textContent = `${MONTH_NAMES[today.getMonth()]} ${today.getDate()}, ${today.getFullYear()}`;

    const holidayInfo = isDateHoliday(todayDateKey);
    const todaySessions = holidayInfo.isHoliday ? [] : getDateSessions(todayDateKey, today);
    const scheduledToday = todaySessions.map(s => ({
      ...s,
      id: s.slotId
    }));
    const visibleTodaySlots = scheduledToday.filter((slot) => {
      const sessionKey = `${todayDateKey}_${slot.id}`;
      const recorded = AppState.calendarSessions[sessionKey] || null;
      return !isTodayScheduleCardHidden(recorded, today);
    });

    if (countBadgeEl) {
      if (holidayInfo.isHoliday) {
        countBadgeEl.textContent = 'Holiday';
        countBadgeEl.className = 'badge badge-subtle';
      } else {
        countBadgeEl.textContent = `${scheduledToday.length} ${scheduledToday.length === 1 ? 'Class' : 'Classes'}`;
        countBadgeEl.className = 'badge badge-primary';
      }
    }

    if (scheduleListEl) {
      if (holidayInfo.isHoliday) {
        scheduleListEl.innerHTML = `
          <div class="empty-state-today">
            <span class="empty-today-emoji">🎉</span>
            <h4>${escapeHtml(holidayInfo.event ? holidayInfo.event.title : 'Academic Holiday')}</h4>
            <p>Classes are suspended today. Enjoy your break!</p>
          </div>
        `;
      } else if (scheduledToday.length === 0) {
        scheduleListEl.innerHTML = `
          <div class="empty-state-today">
            <span class="empty-today-emoji">☕</span>
            <h4>No classes. Enjoy the silence.</h4>
            <p>Enjoy the silence or catch up on coursework.</p>
          </div>
        `;
      } else if (visibleTodaySlots.length === 0) {
        scheduleListEl.innerHTML = `
          <div class="empty-state-today">
            <span class="empty-today-emoji">✅</span>
            <h4>All caught up for today!</h4>
            <p>${scheduledToday.length} ${scheduledToday.length === 1 ? 'class' : 'classes'} recorded. View history in Quick Attendance or Calendar.</p>
          </div>
        `;
      } else {
        scheduleListEl.innerHTML = visibleTodaySlots.map((slot) => {
          const sessionKey = `${todayDateKey}_${slot.id}`;
          const recorded = AppState.calendarSessions[sessionKey] || null;
          const status = slot.status || resolveSessionTimingStatus(todayDateKey, slot, recorded, today);
          const { subject, component } = findSubjectAndComponent(slot.componentId);
          const subName = subject ? subject.name : 'Unknown Subject';
          const compType = slot.componentType || (component ? component.type : 'Theory');

          const isAttended = status === 'attended';
          const isMissed = status === 'missed';
          const isInProgress = status === 'in_progress';
          const isUpcoming = status === 'upcoming';
          const cardStateClass = isAttended
            ? 'is-attended'
            : (isMissed ? 'is-absent' : (isInProgress ? 'is-in-progress' : (isUpcoming ? 'is-upcoming' : '')));
          const statusDotHtml = isAttended
            ? `<span class="att-status-dot is-attended" aria-label="Attended"></span>`
            : (isMissed
              ? `<span class="att-status-dot is-absent" aria-label="Absent"></span>`
              : (isInProgress
                ? `<span class="att-status-dot is-in-progress" aria-label="In Progress"></span>`
                : (isUpcoming ? `<span class="att-status-dot is-upcoming" aria-label="Upcoming"></span>` : '')));
          const undoBtnHtml = (isAttended || isMissed) ? `
            <button type="button" class="att-undo-pill" data-action="today-undo-att" data-session-key="${escapeHtml(sessionKey)}" data-slot-id="${escapeHtml(slot.id)}" data-sub-id="${escapeHtml(slot.subjectId)}" data-comp-id="${escapeHtml(slot.componentId)}" title="Undo attendance marking">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
              <span>Undo</span>
            </button>
          ` : '';
          const checkSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;
          const crossSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
          const clockSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;

          let actionsHtml = '';
          let headerStatusHtml = '';
          if (status === 'cancelled') {
            headerStatusHtml = `<span class="badge badge-caution">Cancelled</span>`;
          } else if (status === 'holiday') {
            headerStatusHtml = `<span class="badge badge-primary">Holiday</span>`;
          } else if (status === 'upcoming') {
            headerStatusHtml = `<span class="badge badge-subtle today-status-pill att-state-pill is-upcoming" data-status="upcoming">Upcoming</span>`;
          } else if (status === 'in_progress') {
            headerStatusHtml = `<span class="badge badge-caution today-status-pill att-state-pill is-in-progress" data-status="in_progress">In Progress</span>`;
          } else if (isAttended) {
            actionsHtml = `
              <div class="today-class-actions is-marked att-split-bar" role="group" aria-label="Attendance status">
                <button type="button" class="att-split-half is-attend is-selected" data-action="today-mark-attended" data-session-key="${escapeHtml(sessionKey)}" data-slot-id="${escapeHtml(slot.id)}" data-sub-id="${escapeHtml(slot.subjectId)}" data-comp-id="${escapeHtml(slot.componentId)}" aria-pressed="true" title="Marked Attended">
                  ${checkSvg}<span>Attended</span>
                </button>
                <button type="button" class="att-split-half is-absent is-muted" data-action="today-mark-absent" data-session-key="${escapeHtml(sessionKey)}" data-slot-id="${escapeHtml(slot.id)}" data-sub-id="${escapeHtml(slot.subjectId)}" data-comp-id="${escapeHtml(slot.componentId)}" aria-pressed="false" title="Change to Absent">
                  <span>Absent</span>
                </button>
              </div>
            `;
          } else if (isMissed) {
            actionsHtml = `
              <div class="today-class-actions is-marked att-split-bar" role="group" aria-label="Attendance status">
                <button type="button" class="att-split-half is-attend is-muted" data-action="today-mark-attended" data-session-key="${escapeHtml(sessionKey)}" data-slot-id="${escapeHtml(slot.id)}" data-sub-id="${escapeHtml(slot.subjectId)}" data-comp-id="${escapeHtml(slot.componentId)}" aria-pressed="false" title="Change to Attended">
                  <span>Attended</span>
                </button>
                <button type="button" class="att-split-half is-absent is-selected" data-action="today-mark-absent" data-session-key="${escapeHtml(sessionKey)}" data-slot-id="${escapeHtml(slot.id)}" data-sub-id="${escapeHtml(slot.subjectId)}" data-comp-id="${escapeHtml(slot.componentId)}" aria-pressed="true" title="Marked Absent">
                  ${crossSvg}<span>Absent</span>
                </button>
              </div>
            `;
          } else {
            actionsHtml = `
              <div class="today-class-actions att-split-bar" role="group" aria-label="Mark attendance">
                <button type="button" class="att-split-half is-attend" data-action="today-mark-attended" data-session-key="${escapeHtml(sessionKey)}" data-slot-id="${escapeHtml(slot.id)}" data-sub-id="${escapeHtml(slot.subjectId)}" data-comp-id="${escapeHtml(slot.componentId)}" aria-pressed="false" title="Mark as Attended">
                  ${checkSvg}<span>Attended</span>
                </button>
                <button type="button" class="att-split-half is-absent" data-action="today-mark-absent" data-session-key="${escapeHtml(sessionKey)}" data-slot-id="${escapeHtml(slot.id)}" data-sub-id="${escapeHtml(slot.subjectId)}" data-comp-id="${escapeHtml(slot.componentId)}" aria-pressed="false" title="Mark as Absent">
                  ${crossSvg}<span>Absent</span>
                </button>
              </div>
            `;
          }

          const renderTitleTail = (text, dotHtml, cls, tag = 'span') => {
            const safeText = String(text || '');
            if (!dotHtml) return `<${tag} class="${cls}">${escapeHtml(safeText)}</${tag}>`;
            const parts = safeText.match(/^(.*\s)(\S+)$/);
            if (parts) {
              return `<${tag} class="${cls}">${escapeHtml(parts[1])}<span class="att-title-tail">${escapeHtml(parts[2])}${dotHtml}</span></${tag}>`;
            }
            return `<${tag} class="${cls} att-title-tail">${escapeHtml(safeText)}${dotHtml}</${tag}>`;
          };

          return `
            <div class="today-class-item att-card-modern ${cardStateClass}">
              <div class="today-class-left">
                <div class="today-class-meta">
                  <div class="today-class-header-row att-header-grid">
                    <div class="att-title-with-dot">${renderTitleTail(subName, statusDotHtml, 'today-class-name', 'span')}</div>
                    <span class="badge ${compType === 'Lab' ? 'badge-safe' : 'badge-primary'} today-comp-badge att-type-pill">${escapeHtml(compType)}</span>
                    <div class="att-header-slot-end">
                      ${undoBtnHtml}
                      ${headerStatusHtml}
                    </div>
                  </div>
                  <div class="today-class-details">
                    <div class="today-class-sub today-class-sub-primary att-time-row">
                      <span class="today-time-badge att-time-inline">${clockSvg}<span>${escapeHtml(slot.startTime)} - ${escapeHtml(slot.endTime)}</span></span>
                      ${isUpcoming && String(slot.label || slot.venue || slot.room || '').trim() ? `<span class="att-venue-inline"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><span>${escapeHtml(String(slot.label || slot.venue || slot.room || '').trim())}</span></span>` : ''}
                    </div>
                  </div>
                </div>
              </div>
              ${actionsHtml ? `<div class="today-class-right">${actionsHtml}</div>` : ''}
            </div>
          `;
        }).join('');

        scheduleListEl.querySelectorAll('[data-action="today-mark-attended"]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            const b = e.currentTarget;
            const slotId = b.getAttribute('data-slot-id');
            const sessionKey = b.getAttribute('data-session-key');
            const slotObj = AppState.timetable.find(s => s.id === slotId);
            const liveStatus = resolveSessionTimingStatus(todayDateKey, slotObj, AppState.calendarSessions[sessionKey] || null, new Date());
            if (liveStatus === 'upcoming' || liveStatus === 'in_progress') {
              renderDashboard();
              return;
            }
            setSessionAttendance(
              sessionKey,
              todayDateKey,
              slotId,
              b.getAttribute('data-sub-id'),
              b.getAttribute('data-comp-id'),
              'attended'
            );
          });
        });

        scheduleListEl.querySelectorAll('[data-action="today-mark-absent"]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            const b = e.currentTarget;
            const slotId = b.getAttribute('data-slot-id');
            const sessionKey = b.getAttribute('data-session-key');
            const slotObj = AppState.timetable.find(s => s.id === slotId);
            const liveStatus = resolveSessionTimingStatus(todayDateKey, slotObj, AppState.calendarSessions[sessionKey] || null, new Date());
            if (liveStatus === 'upcoming' || liveStatus === 'in_progress') {
              renderDashboard();
              return;
            }
            setSessionAttendance(
              sessionKey,
              todayDateKey,
              slotId,
              b.getAttribute('data-sub-id'),
              b.getAttribute('data-comp-id'),
              'missed'
            );
          });
        });

        scheduleListEl.querySelectorAll('[data-action="today-undo-att"]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            const b = e.currentTarget;
            setSessionAttendance(
              b.getAttribute('data-session-key'),
              todayDateKey,
              b.getAttribute('data-slot-id'),
              b.getAttribute('data-sub-id'),
              b.getAttribute('data-comp-id'),
              'not_recorded'
            );
          });
        });
      }
    }

    // 3. Attention Needed Section
    const attentionSection = document.getElementById('dash-attention-section');
    const attentionCountBadge = document.getElementById('dash-attention-count-badge');
    const attentionGrid = document.getElementById('dash-attention-cards-grid');

    const attentionItems = [];
    allComps.forEach(item => {
      const stats = calculateSubjectStats(item.component);
      if (stats.status === 'danger' || stats.status === 'caution') {
        attentionItems.push({
          subject: item.subject,
          component: item.component,
          stats
        });
      }
    });

    if (attentionSection && attentionGrid) {
      if (attentionItems.length > 0) {
        attentionSection.style.display = 'block';
        if (attentionCountBadge) {
          attentionCountBadge.textContent = `${attentionItems.length} ${attentionItems.length === 1 ? 'Subject' : 'Subjects'}`;
        }
        attentionGrid.innerHTML = attentionItems.map(({ subject, component, stats }) => {
          const isCaution = stats.status === 'caution';
          const cardClass = isCaution ? 'attention-card is-caution' : 'attention-card';
          const statusText = isCaution ? 'Near Margin' : 'Shortage Alert';
          const badgeClass = isCaution ? 'badge badge-caution' : 'badge badge-danger';
          const urgentMsg = !stats.hasClassesHeld
            ? 'No classes recorded yet'
            : (stats.status === 'danger'
              ? (stats.unrecoverable ? `Unrecoverable: max ${stats.finalIfAllRemainingAttended.toFixed(1)}%` : `Need to attend next ${stats.recoveryConsecutiveClasses} consecutive classes`)
              : `Only ${stats.safeBunks} safe bunks left before dropping below target`);

          const subName = (subject && subject.name) ? subject.name : 'Subject';
          const subId = (subject && subject.id) ? subject.id : '';

          return `
            <div class="${cardClass}">
              <div class="attention-card-header">
                <div>
                  <span class="attention-subject-name">${escapeHtml(subName)}</span>
                  <span class="badge ${component.type === 'Lab' ? 'badge-safe' : 'badge-primary'}" style="font-size: 0.65rem; margin-left: 0.35rem;">${escapeHtml(component.type)}</span>
                </div>
                <span class="${badgeClass}">${statusText}</span>
              </div>
              <div class="attention-stats-row">
                <span>Current: <strong class="attention-percent text-${isCaution ? 'caution' : 'danger'}">${stats.formattedPercentage}</strong></span>
                <span>Target: <strong>${component.requiredPercentage || 75}%</strong></span>
              </div>
              <div style="display: flex; gap: 0.5rem; margin-top: 0.25rem;">
                <button type="button" class="btn btn-outline btn-xs btn-stepper-safe" data-action="quick-attend" data-sub-id="${escapeHtml(subId)}" data-comp-id="${escapeHtml(component.id)}" style="flex: 1;">+ Attended</button>
                <button type="button" class="btn btn-outline btn-xs btn-stepper-danger" data-action="quick-miss" data-sub-id="${escapeHtml(subId)}" data-comp-id="${escapeHtml(component.id)}" style="flex: 1;">+ Missed</button>
              </div>
            </div>
          `;
        }).join('');

        bindSubjectCardEvents(attentionGrid);
      } else {
        attentionSection.style.display = 'none';
      }
    }

    // 4. Student Quote Pill
    const quoteTextEl = document.getElementById('dash-quote-text');
    if (quoteTextEl && (!quoteTextEl.getAttribute || !quoteTextEl.getAttribute('data-quote-set'))) {
      const STUDENT_QUOTES = [
        "80% of success is showing up. The other 20% is lab reports.",
        "Bunk with precision, not with intuition.",
        "Calculated risks only. Check your margin before sleeping in.",
        "Attendance is high, stress is low. Keep the streak alive.",
        "Never bunk a lab when your margin is in single digits.",
        "A calculated bunk in time saves nine hours of exam panic.",
        "Your future self will thank you for attending that 8 AM lecture."
      ];
      quoteTextEl.textContent = STUDENT_QUOTES[Math.floor(Math.random() * STUDENT_QUOTES.length)];
      if (quoteTextEl.setAttribute) quoteTextEl.setAttribute('data-quote-set', 'true');
    }

    // Global Alert Banner
    const warningBanner = document.getElementById('global-warning-banner');
    if (warningBanner) {
      if (dangerComponentCount > 0) {
        warningBanner.style.display = 'flex';
      } else {
        warningBanner.style.display = 'none';
      }
    }

    // Tomorrow Hero Card Preview
    const tomorrow = getTomorrowDate();
    const tomorrowDayOfWeek = tomorrow.getDay();
    const scheduledTomorrow = AppState.timetable.filter(s => Number(s.dayOfWeek) === tomorrowDayOfWeek);

    const heroTomorrowCount = document.getElementById('hero-tomorrow-count');
    const heroTomorrowDate = document.getElementById('hero-tomorrow-date-short');
    const heroTomorrowDay = document.getElementById('hero-tomorrow-day-name');
    const headerTomorrowPill = document.getElementById('header-tomorrow-text');

    if (heroTomorrowCount) heroTomorrowCount.textContent = scheduledTomorrow.length;
    if (heroTomorrowDate) heroTomorrowDate.textContent = `${MONTH_NAMES[tomorrow.getMonth()].substr(0, 3)} ${tomorrow.getDate()}`;
    if (heroTomorrowDay) heroTomorrowDay.textContent = `${DAY_NAMES[tomorrowDayOfWeek]}`;
    if (headerTomorrowPill) {
      headerTomorrowPill.textContent = `Tomorrow (${DAY_NAMES[tomorrowDayOfWeek].substr(0, 3)}): ${scheduledTomorrow.length} classes`;
    }

    renderDashboardSubjectCards();
  }

  function getSubjectsGridColumnCount(gridEl) {
    if (isMobileViewport()) return 1;
    let width = (gridEl && gridEl.clientWidth > 0) ? gridEl.clientWidth : 0;
    if (!width && typeof window !== 'undefined' && typeof window.innerWidth === 'number') {
      const sidebarWidth = AppState.sidebarState === SIDEBAR_STATES.EXPANDED
        ? 260
        : (AppState.sidebarState === SIDEBAR_STATES.ICON_ONLY ? 76 : 0);
      width = Math.max(300, window.innerWidth - sidebarWidth - 64);
    }
    if (!width) width = 1100;
    if (width >= 940) return 3;
    if (width >= 600) return 2;
    return 1;
  }

  /**
   * Render subject cards into independent masonry columns so each card
   * keeps its natural content height without row vertical stretching.
   */
  function renderSubjectsGridCards(grid, subjectsList, isDashboardView) {
    if (!grid) return;
    const colCount = getSubjectsGridColumnCount(grid);

    if (grid.classList) {
      grid.classList.remove('subjects-grid-cols-1', 'subjects-grid-cols-2', 'subjects-grid-cols-3');
      grid.classList.add(`subjects-grid-cols-${colCount}`);
    }
    grid.setAttribute('data-masonry-cols', String(colCount));
    grid._masonryRenderMeta = { colCount, subjectsList, isDashboardView };

    if (colCount === 1) {
      grid.innerHTML = `<div class="subjects-masonry-col">${subjectsList.map(sub => createSubjectCardHtml(sub, isDashboardView)).join('')}</div>`;
    } else {
      const colHeights = new Array(colCount).fill(0);
      const colCards = Array.from({ length: colCount }, () => []);

      subjectsList.forEach(sub => {
        let bestCol = 0;
        for (let i = 1; i < colCount; i++) {
          if (colHeights[i] < colHeights[bestCol]) {
            bestCol = i;
          }
        }
        colCards[bestCol].push(createSubjectCardHtml(sub, isDashboardView));
        const isMulti = sub.type === 'Theory + Lab' && Array.isArray(sub.components) && sub.components.length > 1;
        colHeights[bestCol] += (isMulti ? 1.85 : 1.0) + 0.08;
      });

      grid.innerHTML = colCards.map(cards => `<div class="subjects-masonry-col">${cards.join('')}</div>`).join('');
    }

    bindSubjectCardEvents(grid);
  }

  function refreshSubjectsGridLayouts() {
    ['dash-subjects-grid', 'full-subjects-grid'].forEach(gridId => {
      const grid = document.getElementById(gridId);
      if (!grid || !grid._masonryRenderMeta || !grid._masonryRenderMeta.subjectsList || grid._masonryRenderMeta.subjectsList.length === 0) {
        return;
      }
      const meta = grid._masonryRenderMeta;
      const nextColCount = getSubjectsGridColumnCount(grid);
      if (nextColCount !== meta.colCount) {
        renderSubjectsGridCards(grid, meta.subjectsList, meta.isDashboardView);
      }
    });
  }

  /**
   * Render subject cards on Dashboard
   */
  function renderDashboardSubjectCards() {
    const grid = document.getElementById('dash-subjects-grid');
    if (!grid) return;

    if (AppState.subjects.length === 0) {
      grid._masonryRenderMeta = null;
      if (grid.classList) {
        grid.classList.remove('subjects-grid-cols-1', 'subjects-grid-cols-2', 'subjects-grid-cols-3');
      }
      grid.innerHTML = `
        <div class="empty-state-card" style="grid-column: 1 / -1;">
          <div class="empty-icon-circle">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/>
              <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
            </svg>
          </div>
          <h3>Welcome to BunkMate!</h3>
          <p>No subjects added yet. Add your courses and attendance counts to start calculating safe bunks and planning days off.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btn-dash-empty-add">+ Add Your First Subject</button>
        </div>
      `;

      const emptyBtn = document.getElementById('btn-dash-empty-add');
      if (emptyBtn) {
        emptyBtn.addEventListener('click', openAddSubjectModal);
      }
      return;
    }

    renderSubjectsGridCards(grid, AppState.subjects, true);
  }

  /**
   * Render Setup Mode Dashboard View
   */
  function renderSetupModeDashboard() {
    const subCount = AppState.subjects.length;
    const slotCount = AppState.timetable.length;
    const hasSemester = !!(AppState.semesterSettings && AppState.semesterSettings.startDate && AppState.semesterSettings.endDate);

    // Step 1: Subjects
    const step1Badge = document.getElementById('setup-step1-badge');
    const step1Desc = document.getElementById('setup-step1-desc');
    if (step1Badge) {
      if (subCount > 0) {
        step1Badge.textContent = `${subCount} Configured`;
        step1Badge.className = 'badge badge-safe';
      } else {
        step1Badge.textContent = 'Action Required';
        step1Badge.className = 'badge badge-caution';
      }
    }
    if (step1Desc) {
      if (subCount > 0) {
        const allComps = getAllComponents(AppState.subjects);
        step1Desc.textContent = `${subCount} subject(s) added with ${allComps.length} component(s) configured.`;
      } else {
        step1Desc.textContent = 'Add your Theory, Lab, or Theory + Lab subjects with attendance targets and any prior attendance.';
      }
    }

    // Step 2: Timetable
    const step2Badge = document.getElementById('setup-step2-badge');
    const step2Desc = document.getElementById('setup-step2-desc');
    if (step2Badge) {
      if (slotCount > 0) {
        step2Badge.textContent = `${slotCount} Slots Set`;
        step2Badge.className = 'badge badge-safe';
      } else {
        step2Badge.textContent = 'Action Required';
        step2Badge.className = 'badge badge-caution';
      }
    }
    if (step2Desc) {
      if (slotCount > 0) {
        const daysWithSlots = new Set(AppState.timetable.map(s => Number(s.dayOfWeek))).size;
        step2Desc.textContent = `${slotCount} weekly class slot(s) mapped across ${daysWithSlots} teaching day(s).`;
      } else {
        step2Desc.textContent = 'Map your recurring class schedule Monday through Saturday with timings and component types.';
      }
    }

    // Step 3: Semester Dates
    const step3Badge = document.getElementById('setup-step3-badge');
    const step3Desc = document.getElementById('setup-step3-desc');
    if (step3Badge) {
      if (hasSemester) {
        step3Badge.textContent = 'Configured';
        step3Badge.className = 'badge badge-safe';
      } else {
        step3Badge.textContent = 'Action Required';
        step3Badge.className = 'badge badge-caution';
      }
    }
    if (step3Desc) {
      if (hasSemester) {
        step3Desc.textContent = `Semester duration: ${AppState.semesterSettings.startDate} to ${AppState.semesterSettings.endDate}.`;
      } else {
        step3Desc.textContent = 'Set start and end dates used to automatically schedule classes and exclude holiday breaks.';
      }
    }

    // Overview Content
    const reviewEl = document.getElementById('setup-mode-review-content');
    if (reviewEl) {
      let subjectsListHtml = '';
      if (subCount > 0) {
        subjectsListHtml = `
          <div style="margin-bottom: 0.75rem;">
            <strong style="color: var(--text-primary);">Configured Subjects (${subCount}):</strong>
            <div style="display: flex; gap: 0.5rem; flex-wrap: wrap; margin-top: 0.35rem;">
              ${AppState.subjects.map(s => `
                <span class="badge badge-subtle" style="font-size: 0.78rem;">
                  ${escapeHtml(s.name)} (${escapeHtml(s.type)})
                </span>
              `).join('')}
            </div>
          </div>
        `;
      } else {
        subjectsListHtml = `
          <div style="margin-bottom: 0.75rem; color: var(--color-caution);">
            ⚠️ No subjects added yet. Add at least one course to continue.
          </div>
        `;
      }

      let timetableHtml = '';
      if (slotCount > 0) {
        timetableHtml = `
          <div style="margin-bottom: 0.75rem;">
            <strong style="color: var(--text-primary);">Weekly Timetable:</strong>
            <span> ${slotCount} recurring slots configured.</span>
          </div>
        `;
      } else {
        timetableHtml = `
          <div style="margin-bottom: 0.75rem; color: var(--color-caution);">
            ⚠️ No weekly timetable slots added yet. Map at least one class slot.
          </div>
        `;
      }

      let semesterHtml = '';
      if (hasSemester) {
        semesterHtml = `
          <div>
            <strong style="color: var(--text-primary);">Active Semester:</strong>
            <span> ${AppState.semesterSettings.semesterName || 'Semester'} (${AppState.semesterSettings.startDate} to ${AppState.semesterSettings.endDate})</span>
          </div>
        `;
      } else {
        semesterHtml = `
          <div style="color: var(--color-caution);">
            ⚠️ Semester dates not configured.
          </div>
        `;
      }

      reviewEl.innerHTML = subjectsListHtml + timetableHtml + semesterHtml;
    }

    // Attach listeners
    const btnAddSub = document.getElementById('btn-setup-mode-add-subject');
    if (btnAddSub && (!btnAddSub.getAttribute || !btnAddSub.getAttribute('data-bound'))) {
      if (btnAddSub.setAttribute) btnAddSub.setAttribute('data-bound', 'true');
      if (btnAddSub.addEventListener) btnAddSub.addEventListener('click', openAddSubjectModal);
    }

    const btnAddSlot = document.getElementById('btn-setup-mode-add-slot');
    if (btnAddSlot && (!btnAddSlot.getAttribute || !btnAddSlot.getAttribute('data-bound'))) {
      if (btnAddSlot.setAttribute) btnAddSlot.setAttribute('data-bound', 'true');
      if (btnAddSlot.addEventListener) btnAddSlot.addEventListener('click', openAddSlotModal);
    }

    const btnConfigDates = document.getElementById('btn-setup-mode-config-dates');
    if (btnConfigDates && (!btnConfigDates.getAttribute || !btnConfigDates.getAttribute('data-bound'))) {
      if (btnConfigDates.setAttribute) btnConfigDates.setAttribute('data-bound', 'true');
      if (btnConfigDates.addEventListener) btnConfigDates.addEventListener('click', openSemesterModal);
    }

    const btnLaunchWizard = document.getElementById('btn-setup-mode-launch-wizard');
    if (btnLaunchWizard && (!btnLaunchWizard.getAttribute || !btnLaunchWizard.getAttribute('data-bound'))) {
      if (btnLaunchWizard.setAttribute) btnLaunchWizard.setAttribute('data-bound', 'true');
      if (btnLaunchWizard.addEventListener) btnLaunchWizard.addEventListener('click', openSetupWizard);
    }

    const btnComplete = document.getElementById('btn-dash-complete-setup');
    if (btnComplete && (!btnComplete.getAttribute || !btnComplete.getAttribute('data-bound'))) {
      if (btnComplete.setAttribute) btnComplete.setAttribute('data-bound', 'true');
      if (btnComplete.addEventListener) btnComplete.addEventListener('click', handleCompleteSetupFromDashboard);
    }
  }

  /**
   * Complete Setup from Dashboard Action
   */
  function handleCompleteSetupFromDashboard() {
    if (!AppState.subjects || AppState.subjects.length === 0) {
      showToast('Please add at least one subject before completing setup.', 'caution');
      openAddSubjectModal();
      return;
    }

    if (!AppState.timetable || AppState.timetable.length === 0) {
      showToast('Please configure at least one weekly class slot before completing setup.', 'caution');
      openAddSlotModal();
      return;
    }

    if (!AppState.semesterSettings || !AppState.semesterSettings.startDate || !AppState.semesterSettings.endDate) {
      AppState.semesterSettings = getDefaultSemesterDates();
    }

    // 1. Set mode to DAILY_MODE and mark completed
    AppState.isSetupCompleted = true;
    AppState.isTimetableFinalized = true;
    AppState.appMode = APP_MODES.DAILY;

    // 2. Anchor mid-semester tracking start dates for components with bulk prior counts & generate sessions
    applyMidSemesterTrackingDates(AppState.subjects, AppState.semesterSettings.startDate);
    generateSemesterTimetableSessions(AppState.semesterSettings.startDate, AppState.semesterSettings.endDate, { skipSave: true });

    // 3. Persist to storage
    saveStateToStorage();

    // 4. Immediately refresh dashboard (switches seamlessly to DAILY_MODE)
    renderDashboard();
    showToast('Setup complete! Welcome to Daily Mode.', 'safe');
  }

  /**
   * Render full subjects management view
   */
  function renderFullSubjects() {
    const grid = document.getElementById('full-subjects-grid');
    const emptyState = document.getElementById('subjects-empty-state');
    const searchInput = document.getElementById('filter-subject-search') || document.getElementById('subjects-search-input');
    const statusFilter = document.getElementById('filter-subject-status');
    const typeFilter = document.getElementById('filter-subject-type');
    const sortFilter = document.getElementById('filter-subject-sort');

    // Update Overview Summary Pills (Treat whole subject as unit)
    const totalSummaryEl = document.getElementById('sub-stat-total') || document.getElementById('subjects-summary-total');
    const compSummaryEl = document.getElementById('sub-stat-components') || document.getElementById('subjects-summary-components');
    const safeSummaryEl = document.getElementById('sub-stat-safe') || document.getElementById('subjects-summary-safe');
    const cautionSummaryEl = document.getElementById('sub-stat-caution') || document.getElementById('subjects-summary-caution');
    const dangerSummaryEl = document.getElementById('sub-stat-danger') || document.getElementById('subjects-summary-danger');

    let totalSafeSubjects = 0;
    let totalDangerSubjects = 0;
    AppState.subjects.forEach(sub => {
      const parentStats = calculateParentSubjectStats(sub);
      if (parentStats.overallStatus === 'danger') {
        totalDangerSubjects++;
      } else {
        totalSafeSubjects++;
      }
    });

    const allComponentsList = getAllComponents(AppState.subjects);

    if (totalSummaryEl) totalSummaryEl.textContent = AppState.subjects.length;
    if (compSummaryEl) compSummaryEl.textContent = `${allComponentsList.length} components`;
    if (safeSummaryEl) safeSummaryEl.textContent = totalSafeSubjects;
    if (cautionSummaryEl) cautionSummaryEl.textContent = 0;
    if (dangerSummaryEl) dangerSummaryEl.textContent = totalDangerSubjects;

    if (!grid) return;

    if (AppState.subjects.length === 0) {
      grid.innerHTML = '';
      if (emptyState) emptyState.style.display = 'flex';
      return;
    }

    if (emptyState) emptyState.style.display = 'none';

    const query = searchInput ? searchInput.value.trim().toLowerCase() : '';
    const statusVal = statusFilter ? statusFilter.value : 'all';
    const typeVal = typeFilter ? typeFilter.value : 'all';

    let filtered = AppState.subjects.filter(sub => {
      const parentStats = calculateParentSubjectStats(sub);

      // Search match
      if (query) {
        const nameMatch = sub.name.toLowerCase().includes(query);
        const typeMatch = (sub.type || '').toLowerCase().includes(query);
        const compMatch = (sub.components || []).some(c => c.type.toLowerCase().includes(query));
        if (!nameMatch && !typeMatch && !compMatch) return false;
      }

      // Status filter
      if (statusVal !== 'all') {
        if (statusVal === 'safe' && parentStats.overallStatus === 'danger') return false;
        if (statusVal === 'caution' && parentStats.overallStatus !== 'caution') return false;
        if (statusVal === 'danger' && parentStats.overallStatus !== 'danger') return false;
      }

      // Type filter
      if (typeVal !== 'all') {
        if (typeVal === 'Theory' && sub.type !== 'Theory') return false;
        if (typeVal === 'Lab' && sub.type !== 'Lab') return false;
        if (typeVal === 'Theory + Lab' && sub.type !== 'Theory + Lab') return false;
      }

      return true;
    });

    // Sorting
    const sortVal = sortFilter ? sortFilter.value : 'default';
    if (sortVal !== 'default') {
      filtered.sort((a, b) => {
        if (sortVal === 'pct-desc' || sortVal === 'attendance-desc') {
          const statsA = calculateParentSubjectStats(a);
          const statsB = calculateParentSubjectStats(b);
          const diff = statsB.informationalOverall.percentage - statsA.informationalOverall.percentage;
          return diff !== 0 ? diff : a.name.localeCompare(b.name);
        } else if (sortVal === 'pct-asc' || sortVal === 'attendance-asc') {
          const statsA = calculateParentSubjectStats(a);
          const statsB = calculateParentSubjectStats(b);
          const diff = statsA.informationalOverall.percentage - statsB.informationalOverall.percentage;
          return diff !== 0 ? diff : a.name.localeCompare(b.name);
        } else if (sortVal === 'bunks-asc') {
          const getMinBunks = (sub) => {
            const comps = sub.components || [];
            if (comps.length === 0) return 999;
            return Math.min(...comps.map(c => calculateSubjectStats(c).safeBunks));
          };
          return getMinBunks(a) - getMinBunks(b);
        } else if (sortVal === 'name') {
          return a.name.localeCompare(b.name);
        }
        return 0;
      });
    }

    // Sync segmented status bar & filter toggle indicator
    const segBar = document.getElementById('subjects-segment-bar');
    if (segBar && segBar.querySelectorAll) {
      segBar.querySelectorAll('.subjects-seg-btn').forEach(btn => {
        const isActive = btn.getAttribute('data-status') === statusVal;
        if (btn.classList) btn.classList.toggle('active', isActive);
        if (btn.setAttribute) btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
      });
    }
    const filterActiveDot = document.getElementById('subjects-filter-active-dot');
    const filterResetBtn = document.getElementById('btn-subjects-filter-reset');
    const sortFilterEl = document.getElementById('filter-subject-sort');
    const hasExtraFilters = typeVal !== 'all' || (sortFilterEl ? sortFilterEl.value !== 'default' : false);
    if (filterActiveDot && filterActiveDot.classList) {
      filterActiveDot.classList.toggle('visible', hasExtraFilters);
    }
    if (filterResetBtn) {
      filterResetBtn.hidden = !hasExtraFilters;
    }

    if (filtered.length === 0) {
      grid._masonryRenderMeta = null;
      if (grid.classList) {
        grid.classList.remove('subjects-grid-cols-1', 'subjects-grid-cols-2', 'subjects-grid-cols-3');
      }
      grid.innerHTML = `
        <div class="empty-state-box" style="grid-column: 1 / -1;">
          <h4>No matching subjects found</h4>
          <p>Try adjusting your search query or filter criteria.</p>
        </div>
      `;
      return;
    }

    renderSubjectsGridCards(grid, filtered, false);
  }

  /**
   * Helper to render one component card block (purely informational: marking is centralized in Quick Attendance)
   */
  function createComponentBlockHtml(sub, comp) {
    const stats = calculateSubjectStats(comp);
    const targetPercent = comp.requiredPercentage || 75;

    let progressColor = 'var(--color-safe)';
    if (stats.status === 'caution') progressColor = 'var(--color-caution)';
    else if (stats.status === 'danger') progressColor = 'var(--color-danger)';
    else if (!stats.hasClassesHeld) progressColor = 'var(--text-muted)';

    let statusPillHtml = '';
    if (stats.status === 'safe') {
      statusPillHtml = `<span class="badge badge-safe">Safe (+${stats.safeBunks} bunks)</span>`;
    } else if (stats.status === 'caution') {
      statusPillHtml = `<span class="badge badge-caution">Caution (${stats.safeBunks} bunks left)</span>`;
    } else if (stats.status === 'danger') {
      statusPillHtml = stats.unrecoverable
        ? `<span class="badge badge-danger">Unrecoverable (${stats.finalIfAllRemainingAttended.toFixed(1)}% max)</span>`
        : `<span class="badge badge-danger">Shortage (Need +${stats.recoveryConsecutiveClasses})</span>`;
    } else {
      statusPillHtml = `<span class="badge badge-subtle">No classes yet</span>`;
    }

    const roundedPercent = Math.min(100, Math.max(0, Math.round(stats.percentage)));
    const circularIndicatorHtml = `
      <div class="circular-indicator-wrap" title="${stats.formattedPercentage} Attendance">
        <svg class="circular-indicator-svg" viewBox="0 0 36 36">
          <path class="circular-indicator-track" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke-width="3.5" />
          <path class="circular-indicator-fill" stroke-dasharray="${roundedPercent}, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="${progressColor}" stroke-width="3.5" stroke-linecap="round" />
        </svg>
        <span class="circular-indicator-text">${roundedPercent}%</span>
      </div>
    `;

    return `
      <div class="component-card-section" data-component-id="${escapeHtml(comp.id)}">
        <div class="component-card-header">
          <div class="component-card-title-group">
            <span class="badge ${comp.type === 'Lab' ? 'badge-safe' : 'badge-primary'} component-type-badge">${escapeHtml(comp.type)} Component</span>
          </div>
          <div class="component-card-percent-block">
            ${circularIndicatorHtml}
          </div>
        </div>

        <div class="component-card-body">
          <div class="subject-progress-container">
            <div class="progress-track" title="${comp.type} Attendance Progress: ${stats.formattedPercentage}">
              <div class="progress-threshold-line" style="left: ${targetPercent}%;" title="Target: ${targetPercent}%"></div>
              <div class="progress-fill" style="width: ${Math.min(100, stats.percentage)}%; background-color: ${progressColor};"></div>
            </div>
            <div class="progress-meta-row">
              <span class="progress-meta-counts"><strong>${stats.attended}</strong> attended • <strong>${stats.missed}</strong> missed (${stats.held}/${stats.totalClasses}&nbsp;held)</span>
              <span class="progress-meta-pill">${statusPillHtml}</span>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Compact single-line status message for Subjects cards
   */
  function getCompactSubjectStatusMeta(stats, targetPercent) {
    if (!stats.hasClassesHeld) {
      return { text: 'No classes yet', toneClass: 'is-muted', color: 'var(--text-muted)' };
    }
    if (stats.status === 'danger') {
      return {
        text: stats.unrecoverable
          ? `Max ${stats.finalIfAllRemainingAttended.toFixed(1)}% possible`
          : `Need ${stats.recoveryConsecutiveClasses} ${stats.recoveryConsecutiveClasses === 1 ? 'class' : 'classes'} for ${targetPercent}%`,
        toneClass: 'is-danger',
        color: 'var(--color-danger)'
      };
    }
    if (stats.status === 'caution') {
      return {
        text: stats.safeBunks > 0
          ? `Can skip ${stats.safeBunks} ${stats.safeBunks === 1 ? 'class' : 'classes'}`
          : `On target (${targetPercent}%+)`,
        toneClass: 'is-caution',
        color: 'var(--color-caution)'
      };
    }
    return {
      text: stats.safeBunks > 0
        ? `Can skip ${stats.safeBunks} ${stats.safeBunks === 1 ? 'class' : 'classes'}`
        : `On target (${targetPercent}%+)`,
      toneClass: 'is-safe',
      color: 'var(--color-safe)'
    };
  }

  /**
   * Compact subject card HTML for the Subjects section (isDashboardView=false).
   * Retains Edit & Delete only (marking stays centralized in Quick Attendance).
   */
  function createCompactSubjectCardHtml(sub) {
    const parentStats = calculateParentSubjectStats(sub);
    const normalizedType = String(sub.type || '').replace(/\s+/g, '');
    const isTheoryAndLab = (normalizedType === 'Theory+Lab' || (Array.isArray(sub.components) && sub.components.length > 1)) && Array.isArray(sub.components) && sub.components.length > 1;
    const statusClass = parentStats.overallStatus === 'danger'
      ? 'is-danger'
      : (parentStats.overallStatus === 'caution' ? 'is-caution' : '');

    const editIconSvg = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="M12 20h9"/>
        <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
      </svg>`;
    const deleteIconSvg = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <polyline points="3 6 5 6 21 6"/>
        <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
      </svg>`;

    const buildRing = (stats, targetPercent, sizeClass = '') => {
      const rounded = Math.min(100, Math.max(0, Math.round(stats.percentage)));
      const meta = getCompactSubjectStatusMeta(stats, targetPercent);
      return `
        <div class="circular-indicator-wrap sub-compact-ring ${sizeClass}" title="${stats.formattedPercentage} Attendance (Target: ${targetPercent}%)">
          <svg class="circular-indicator-svg" viewBox="0 0 36 36">
            <path class="circular-indicator-track" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke-width="3.6" />
            <path class="circular-indicator-fill" stroke-dasharray="${rounded}, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="${meta.color}" stroke-width="3.6" stroke-linecap="round" />
          </svg>
          <span class="circular-indicator-text">${rounded}%</span>
        </div>`;
    };

    if (isTheoryAndLab) {
      const compRowsHtml = sub.components.map(comp => {
        const stats = calculateSubjectStats(comp);
        const targetPercent = comp.requiredPercentage || 75;
        const meta = getCompactSubjectStatusMeta(stats, targetPercent);
        return `
          <div class="sub-compact-comp-row" data-component-id="${escapeHtml(comp.id)}">
            <div class="sub-compact-comp-info">
              <div class="sub-compact-comp-top">
                <span class="sub-compact-pill ${comp.type === 'Lab' ? 'pill-lab' : 'pill-theory'}">${escapeHtml(comp.type)}</span>
                <span class="sub-compact-target">Target ${targetPercent}%</span>
              </div>
              <div class="sub-compact-meta-line">
                <strong class="sub-compact-ratio">${stats.attended}/${stats.held}</strong>
                <span class="sub-compact-sep">&bull;</span>
                <span class="sub-compact-status ${meta.toneClass}">${escapeHtml(meta.text)}</span>
              </div>
            </div>
            ${buildRing(stats, targetPercent, 'sub-compact-ring-sm')}
          </div>`;
      }).join('');

      return `
        <div class="subject-card sub-compact-card sub-compact-multi ${statusClass}" data-subject-id="${escapeHtml(sub.id)}">
          <div class="sub-compact-multi-header">
            <div class="sub-compact-title-row">
              <h4 class="sub-compact-name" title="${escapeHtml(sub.name)}">${escapeHtml(sub.name)}</h4>
              <span class="sub-compact-pill">Theory + Lab</span>
            </div>
            <div class="card-action-icons">
              <button type="button" class="btn-icon-subtle" data-action="edit-subject" data-id="${escapeHtml(sub.id)}" title="Edit Subject" aria-label="Edit Subject">${editIconSvg}</button>
              <button type="button" class="btn-icon-subtle btn-icon-danger" data-action="delete-subject" data-id="${escapeHtml(sub.id)}" title="Delete Subject" aria-label="Delete Subject">${deleteIconSvg}</button>
            </div>
          </div>
          <div class="sub-compact-comp-list">
            ${compRowsHtml}
          </div>
        </div>`;
    }

    const singleComp = (sub.components && sub.components[0]) || {
      id: sub.id,
      type: sub.type || 'Theory',
      totalClasses: 40,
      attended: 0,
      missed: 0,
      requiredPercentage: 75
    };
    const stats = calculateSubjectStats(singleComp);
    const targetPercent = singleComp.requiredPercentage || 75;
    const meta = getCompactSubjectStatusMeta(stats, targetPercent);
    const compTypeLabel = singleComp.type || sub.type || 'Theory';

    return `
      <div class="subject-card sub-compact-card sub-compact-single ${statusClass}" data-subject-id="${escapeHtml(sub.id)}">
        <div class="sub-compact-main">
          <div class="sub-compact-info">
            <div class="sub-compact-title-row">
              <h4 class="sub-compact-name" title="${escapeHtml(sub.name)}">${escapeHtml(sub.name)}</h4>
              <span class="sub-compact-pill ${compTypeLabel === 'Lab' ? 'pill-lab' : 'pill-theory'}">${escapeHtml(compTypeLabel)}</span>
            </div>
            <div class="sub-compact-meta-line">
              <strong class="sub-compact-ratio">${stats.attended}/${stats.held}</strong>
              <span class="sub-compact-sep">&bull;</span>
              <span class="sub-compact-status ${meta.toneClass}">${escapeHtml(meta.text)}</span>
            </div>
            <div class="sub-compact-actions-row">
              <button type="button" class="sub-compact-action-btn" data-action="edit-subject" data-id="${escapeHtml(sub.id)}" title="Edit Subject" aria-label="Edit Subject">${editIconSvg}<span>Edit</span></button>
              <button type="button" class="sub-compact-action-btn is-danger" data-action="delete-subject" data-id="${escapeHtml(sub.id)}" title="Delete Subject" aria-label="Delete Subject">${deleteIconSvg}<span>Delete</span></button>
              <span class="sub-compact-target">Target ${targetPercent}%</span>
            </div>
          </div>
          ${buildRing(stats, targetPercent)}
        </div>
      </div>`;
  }

  /**
   * Create HTML for a subject card under the total-semester-classes model.
   * Dashboard Overview cards (isDashboardView=true) are purely informational (no + Attended/+ Missed/Edit/Delete controls).
   * Manage All cards (isDashboardView=false) use the compact layout with Edit and Delete only (marking stays in Quick Attendance).
   */
  function createSubjectCardHtml(sub, isDashboardView = true) {
    if (!isDashboardView) {
      return createCompactSubjectCardHtml(sub);
    }
    const parentStats = calculateParentSubjectStats(sub);
    const normalizedType = String(sub.type || '').replace(/\s+/g, '');
    const isTheoryAndLab = (normalizedType === 'Theory+Lab' || (Array.isArray(sub.components) && sub.components.length > 1)) && Array.isArray(sub.components) && sub.components.length > 1;
    const manageIconsHtml = !isDashboardView ? `
      <div class="card-action-icons">
        <button type="button" class="btn-icon-subtle" data-action="edit-subject" data-id="${escapeHtml(sub.id)}" title="Edit Subject" aria-label="Edit Subject">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <path d="M12 20h9"/>
            <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
          </svg>
        </button>
        <button type="button" class="btn-icon-subtle btn-icon-danger" data-action="delete-subject" data-id="${escapeHtml(sub.id)}" title="Delete Subject" aria-label="Delete Subject">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <polyline points="3 6 5 6 21 6"/>
            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
          </svg>
        </button>
      </div>
    ` : '';

    if (isTheoryAndLab) {
      // Dual component subject card
      return `
        <div class="subject-card subject-card-multi ${isDashboardView ? 'subject-card-info-only' : ''}" data-subject-id="${escapeHtml(sub.id)}">
          <div class="subject-card-header subject-card-multi-header">
            <div class="subject-card-title-group">
              <h4 class="subject-card-name" title="${escapeHtml(sub.name)}">${escapeHtml(sub.name)}</h4>
            </div>
            ${manageIconsHtml}
          </div>

          <div class="subject-card-body">
            <div class="subject-components-container">
              ${sub.components.map(comp => createComponentBlockHtml(sub, comp)).join('')}
            </div>
          </div>
        </div>
      `;
    }

    // Single component subject card (Theory only or Lab only)
    const singleComp = (sub.components && sub.components[0]) || {
      id: sub.id,
      type: sub.type || 'Theory',
      totalClasses: 40,
      attended: 0,
      missed: 0,
      requiredPercentage: 75
    };
    const stats = calculateSubjectStats(singleComp);
    const targetPercent = singleComp.requiredPercentage || 75;

    let progressColor = 'var(--color-safe)';
    if (stats.status === 'caution') progressColor = 'var(--color-caution)';
    else if (stats.status === 'danger') progressColor = 'var(--color-danger)';
    else if (!stats.hasClassesHeld) progressColor = 'var(--text-muted)';

    let statusPillHtml = '';
    if (stats.status === 'safe') {
      statusPillHtml = `<span class="badge badge-safe">Safe (+${stats.safeBunks} bunks)</span>`;
    } else if (stats.status === 'caution') {
      statusPillHtml = `<span class="badge badge-caution">Caution (${stats.safeBunks} bunks left)</span>`;
    } else if (stats.status === 'danger') {
      statusPillHtml = stats.unrecoverable
        ? `<span class="badge badge-danger">Unrecoverable (${stats.finalIfAllRemainingAttended.toFixed(1)}% max)</span>`
        : `<span class="badge badge-danger">Shortage (Need +${stats.recoveryConsecutiveClasses})</span>`;
    } else {
      statusPillHtml = `<span class="badge badge-subtle">No classes yet</span>`;
    }

    const roundedPercent = Math.min(100, Math.max(0, Math.round(stats.percentage)));
    const circularIndicatorHtml = `
      <div class="circular-indicator-wrap" title="${stats.formattedPercentage} Attendance (Target: ${targetPercent}%)">
        <svg class="circular-indicator-svg" viewBox="0 0 36 36">
          <path class="circular-indicator-track" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke-width="3.5" />
          <path class="circular-indicator-fill" stroke-dasharray="${roundedPercent}, 100" d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831" fill="none" stroke="${progressColor}" stroke-width="3.5" stroke-linecap="round" />
        </svg>
        <span class="circular-indicator-text">${roundedPercent}%</span>
      </div>
    `;

    return `
      <div class="subject-card subject-card-single ${isDashboardView ? 'subject-card-info-only' : ''}" data-subject-id="${escapeHtml(sub.id)}">
        <div class="subject-card-header">
          <div class="subject-card-title-group">
            <h4 class="subject-card-name" title="${escapeHtml(sub.name)}">${escapeHtml(sub.name)}</h4>
            <div class="subject-card-badges-row">
              <span class="badge ${singleComp.type === 'Lab' ? 'badge-safe' : 'badge-primary'} component-type-badge">${escapeHtml(singleComp.type || sub.type || 'Theory')}</span>
            </div>
          </div>
          <div class="subject-card-percent-block">
            ${circularIndicatorHtml}
          </div>
        </div>

        <div class="subject-card-body">
          <div class="subject-progress-container">
            <div class="progress-track" title="Attendance Progress: ${stats.formattedPercentage}">
              <div class="progress-threshold-line" style="left: ${targetPercent}%;" title="Target: ${targetPercent}%"></div>
              <div class="progress-fill" style="width: ${Math.min(100, stats.percentage)}%; background-color: ${progressColor};"></div>
            </div>
            <div class="progress-meta-row">
              <span class="progress-meta-counts"><strong>${stats.attended}</strong> attended • <strong>${stats.missed}</strong> missed (${stats.held}/${stats.totalClasses}&nbsp;held)</span>
              <span class="progress-meta-pill">${statusPillHtml}</span>
            </div>
          </div>
        </div>

        ${!isDashboardView ? `
          <div class="subject-card-footer subject-card-manage-footer">
            <span class="subject-card-target-text">Target: ${targetPercent}%</span>
            ${manageIconsHtml}
          </div>
        ` : ''}
      </div>
    `;
  }

  /**
   * Bind event handlers to subject cards (steppers, edit, delete)
   */
  function bindSubjectCardEvents(container) {
    if (!container) return;

    // Quick attended
    container.querySelectorAll('[data-action="quick-attend"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const subId = e.currentTarget.getAttribute('data-sub-id') || e.currentTarget.getAttribute('data-id');
        const compId = e.currentTarget.getAttribute('data-comp-id');
        quickUpdateComponent(subId, compId, 1, 0);
      });
    });

    // Quick missed
    container.querySelectorAll('[data-action="quick-miss"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const subId = e.currentTarget.getAttribute('data-sub-id') || e.currentTarget.getAttribute('data-id');
        const compId = e.currentTarget.getAttribute('data-comp-id');
        quickUpdateComponent(subId, compId, 0, 1);
      });
    });

    // Edit
    container.querySelectorAll('[data-action="edit-subject"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const subId = e.currentTarget.getAttribute('data-id');
        openEditSubjectModal(subId);
      });
    });

    // Delete
    container.querySelectorAll('[data-action="delete-subject"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const subId = e.currentTarget.getAttribute('data-id');
        openDeleteSubjectModal(subId);
      });
    });
  }

  /**
   * Quick update (+1 Attended or +1 Missed) for an individual component
   */
  function quickUpdateComponent(subId, compId, attendedDelta, missedDelta) {
    const sub = AppState.subjects.find(s => s.id === subId);
    if (!sub) return;

    const comp = findComponent(subId, compId) || (sub.components ? sub.components[0] : null);
    if (!comp) return;

    const currentHeld = (comp.attended || 0) + (comp.missed || 0);
    const total = comp.totalClasses || 40;

    if (currentHeld + attendedDelta + missedDelta > total) {
      showToast(`${sub.name} (${comp.type}): All ${total} semester classes have already been recorded!`, 'caution');
      return;
    }

    comp.attended = Math.max(0, (comp.attended || 0) + attendedDelta);
    comp.missed = Math.max(0, (comp.missed || 0) + missedDelta);
    comp.conducted = comp.attended + comp.missed;

    saveStateToStorage();
    renderApp();

    const changeText = attendedDelta > 0 ? '+1 Attended' : '+1 Missed';
    const compLabel = (sub.components && sub.components.length > 1) ? `${sub.name} (${comp.type})` : sub.name;
    showToast(`${compLabel}: ${changeText} (${comp.attended} att, ${comp.missed} miss)`, 'safe', () => {
      // Revert only this component on Undo
      comp.attended = Math.max(0, comp.attended - attendedDelta);
      comp.missed = Math.max(0, comp.missed - missedDelta);
      comp.conducted = comp.attended + comp.missed;
      saveStateToStorage();
      renderApp();
      showToast(`Reverted changes for ${compLabel}`, 'info');
    });
  }

  /* ==========================================================================
     5. Tomorrow Planner View Rendering (“Can I take tomorrow off?”)
     ========================================================================== */

  function renderTomorrowPlanner() {
    const tomorrow = getTomorrowDate();
    const tomorrowDayOfWeek = tomorrow.getDay();
    const tomorrowDateKey = formatDateKey(tomorrow);
    const tomorrowDateDisplay = formatDisplayDate(tomorrow);

    // Header banner
    const dateBadge = document.getElementById('planner-tomorrow-date-full');
    if (dateBadge) dateBadge.textContent = tomorrowDateDisplay;

    // Filter tomorrow's scheduled, non-cancelled classes from timetable
    const scheduledTomorrow = getTomorrowScheduledClasses(tomorrow);

    // If opened/reopened or date changed, automatically assume user will be absent from all scheduled classes
    const validTomorrowIds = new Set(scheduledTomorrow.map(s => s.id));
    if (AppState.tomorrowSelectedMissIds === null || AppState.tomorrowSelectedDate !== tomorrowDateKey) {
      AppState.tomorrowSelectedDate = tomorrowDateKey;
      AppState.tomorrowSelectedMissIds = new Set(validTomorrowIds);
    } else {
      AppState.tomorrowSelectedMissIds = new Set(
        Array.from(AppState.tomorrowSelectedMissIds).filter(id => validTomorrowIds.has(id))
      );
    }

    const slotsList = document.getElementById('tomorrow-slots-list');
    const slotsEmpty = document.getElementById('tomorrow-slots-empty');
    const recordBtn = document.getElementById('btn-open-record-modal');
    const subtitle = document.getElementById('planner-schedule-subtitle');

    // Run simulation per component
    const simulation = simulateTomorrowAttendance(
      AppState.subjects,
      scheduledTomorrow,
      AppState.tomorrowSelectedMissIds
    );

    // Check if tomorrow has already been recorded
    const isRecorded = AppState.recordedDates.includes(tomorrowDateKey);
    const recordStatusNote = document.getElementById('planner-record-status-note');
    const undoCard = document.getElementById('planner-undo-card');
    const undoTitle = document.getElementById('planner-undo-title');
    const undoDesc = document.getElementById('planner-undo-desc');

    if (recordStatusNote) {
      if (isRecorded) {
        recordStatusNote.textContent = `⚠️ Already recorded for ${tomorrowDateDisplay}.`;
        recordStatusNote.style.color = 'var(--color-caution)';
      } else {
        recordStatusNote.textContent = 'Attendance not yet recorded.';
        recordStatusNote.style.color = 'var(--text-muted)';
      }
    }

    if (undoCard) {
      if (isRecorded) {
        undoCard.style.display = 'block';
        if (undoTitle) undoTitle.textContent = `Attendance Recorded for ${tomorrowDateDisplay}`;
        if (undoDesc) undoDesc.textContent = 'You can revert this log entry if it was recorded accidentally.';
      } else {
        undoCard.style.display = 'none';
      }
    }

    // Render Slots List
    if (scheduledTomorrow.length === 0) {
      if (slotsList) slotsList.innerHTML = '';
      if (slotsEmpty) slotsEmpty.style.display = 'flex';
      if (recordBtn) recordBtn.disabled = true;
      if (subtitle) subtitle.textContent = 'No classes scheduled';
    } else {
      if (slotsEmpty) slotsEmpty.style.display = 'none';
      if (recordBtn) recordBtn.disabled = false;
      if (subtitle) {
        subtitle.textContent = `${scheduledTomorrow.length} class${scheduledTomorrow.length === 1 ? '' : 'es'} • Tap to toggle`;
      }

      const simByCompId = new Map();
      (simulation.subjectSimulations || []).forEach(s => {
        simByCompId.set(s.componentId, s);
      });

      if (slotsList) {
        slotsList.innerHTML = scheduledTomorrow.map(slot => {
          const { subject, component } = findSubjectAndComponent(slot.componentId);
          const isBunked = AppState.tomorrowSelectedMissIds.has(slot.id);
          const timeText = (slot.startTime && slot.endTime)
            ? `${slot.startTime} – ${slot.endTime}`
            : (slot.startTime || 'Scheduled Time');
          const venue = String(slot.label || slot.venue || slot.room || '').trim();

          const subName = subject ? subject.name : 'Unknown Subject';
          const compType = slot.componentType || (component ? component.type : 'Theory');
          const title = (subject && subject.components && subject.components.length > 1)
            ? `${subName} — ${compType}`
            : subName;

          const compSim = simByCompId.get(slot.componentId);
          const reqPct = (compSim && compSim.component.requiredPercentage) || (component ? component.requiredPercentage : 75) || 75;
          const curPctStr = compSim && compSim.currentStats.hasClassesHeld
            ? `${Math.round(compSim.currentStats.percentage) === Number(compSim.currentStats.percentage.toFixed(1)) ? Math.round(compSim.currentStats.percentage) + '%' : compSim.currentStats.formattedPercentage}`
            : '0.0%';
          const projPctNum = compSim ? Math.max(0, Math.min(100, Number(compSim.projectedStats.percentage) || 0)) : 0;
          const projPctStr = compSim && compSim.projectedStats.hasClassesHeld ? compSim.projectedStats.formattedPercentage : '0.0%';
          const projStatus = compSim ? compSim.projectedStats.status : 'neutral';
          const statusTone = projStatus === 'danger' ? 'is-danger' : (projStatus === 'caution' ? 'is-caution' : 'is-safe');
          const statusLabel = projStatus === 'danger'
            ? `Below Target ${reqPct}%`
            : (projStatus === 'caution'
              ? `Caution • ${compSim.projectedStats.safeBunks} left`
              : (compSim && compSim.projectedStats.hasClassesHeld ? `Safe • ${compSim.projectedStats.safeBunks} left` : 'No classes yet'));

          return `
            <div class="tomorrow-slot-item tomorrow-merged-card ${isBunked ? 'is-bunked' : 'is-attending'} ${statusTone}" data-slot-id="${escapeHtml(slot.id)}" role="button" tabindex="0" aria-pressed="${isBunked ? 'true' : 'false'}">
              <div class="tm-left">
                <div class="tm-title">${escapeHtml(title)}</div>
                <div class="tm-meta">
                  <span>${escapeHtml(timeText)}${venue ? ` • ${escapeHtml(venue)}` : ''}</span>
                  <span class="badge ${compType === 'Lab' ? 'badge-safe' : 'badge-primary'} tm-type-pill">${escapeHtml(compType)}</span>
                </div>
                <label class="slot-toggle-label tm-toggle-row">
                  <input type="checkbox" class="slot-toggle-checkbox" data-slot-id="${escapeHtml(slot.id)}" ${isBunked ? 'checked' : ''}>
                  <span class="tm-toggle-text">${isBunked ? 'Bunking' : 'Attending'}</span>
                </label>
              </div>
              <div class="tm-right">
                <div class="tm-pct-row">
                  <span class="tm-pct-cur">${escapeHtml(curPctStr)}</span>
                  <span class="tm-pct-arrow" aria-hidden="true">&rarr;</span>
                  <span class="tm-pct-proj ${statusTone}">${escapeHtml(projPctStr)}</span>
                </div>
                <div class="tm-status-row ${statusTone}">
                  <span class="tm-status-dot" aria-hidden="true"></span>
                  <span>${escapeHtml(statusLabel)}</span>
                </div>
                <div class="tm-mini-bar" aria-hidden="true">
                  <span class="tm-mini-fill ${statusTone}" style="width: ${projPctNum.toFixed(1)}%;"></span>
                  <span class="tm-mini-knob ${statusTone}" style="left: ${projPctNum.toFixed(1)}%;"></span>
                  <span class="tm-mini-tick" style="left: ${Math.max(5, Math.min(95, reqPct))}%;"></span>
                </div>
              </div>
            </div>
          `;
        }).join('');

        slotsList.querySelectorAll('.slot-toggle-checkbox').forEach(cb => {
          cb.addEventListener('change', (e) => {
            const slotId = e.target.getAttribute('data-slot-id');
            if (e.target.checked) AppState.tomorrowSelectedMissIds.add(slotId);
            else AppState.tomorrowSelectedMissIds.delete(slotId);
            renderTomorrowPlanner();
          });
        });

        slotsList.querySelectorAll('.tomorrow-merged-card').forEach(card => {
          card.addEventListener('click', (e) => {
            if (e.target && e.target.closest && e.target.closest('.tm-toggle-row')) return;
            const slotId = card.getAttribute('data-slot-id');
            if (!slotId) return;
            if (AppState.tomorrowSelectedMissIds.has(slotId)) AppState.tomorrowSelectedMissIds.delete(slotId);
            else AppState.tomorrowSelectedMissIds.add(slotId);
            renderTomorrowPlanner();
          });
          card.addEventListener('keydown', (e) => {
            if (e.key === ' ' || e.key === 'Enter') {
              e.preventDefault();
              const slotId = card.getAttribute('data-slot-id');
              if (!slotId) return;
              if (AppState.tomorrowSelectedMissIds.has(slotId)) AppState.tomorrowSelectedMissIds.delete(slotId);
              else AppState.tomorrowSelectedMissIds.add(slotId);
              renderTomorrowPlanner();
            }
          });
        });
      }
    }

    const maxSafeSlotIds = computeMaxSafeBunkSlotIds(AppState.subjects, scheduledTomorrow);
    renderRecommendationBox(simulation, scheduledTomorrow.length);
    renderSimulationBreakdown(simulation);
    renderScenarioComparison(scheduledTomorrow, maxSafeSlotIds);
    renderTomorrowSmartTip(scheduledTomorrow, simulation, maxSafeSlotIds);
  }

  function computeScenarioOverallPct(sim) {
    let totalAtt = 0;
    let totalHeld = 0;
    const simulatedComponentIds = new Set((sim.subjectSimulations || []).map(s => s.componentId));
    getAllComponents(AppState.subjects).forEach(item => {
      if (!simulatedComponentIds.has(item.component.id)) {
        const stats = calculateSubjectStats(item.component);
        totalAtt += stats.attended;
        totalHeld += stats.held;
      }
    });
    (sim.subjectSimulations || []).forEach(s => {
      totalAtt += s.projectedStats.attended;
      totalHeld += s.projectedStats.held;
    });
    return totalHeld > 0 ? (totalAtt / totalHeld) * 100 : 0;
  }

  function computeMaxSafeBunkSlotIds(subjects, scheduledTomorrow) {
    const safeIds = new Set();
    if (!Array.isArray(scheduledTomorrow) || scheduledTomorrow.length === 0) return safeIds;

    const byComp = new Map();
    scheduledTomorrow.forEach(slot => {
      if (!byComp.has(slot.componentId)) byComp.set(slot.componentId, []);
      byComp.get(slot.componentId).push(slot);
    });

    byComp.forEach((slots, compId) => {
      const { component } = findSubjectAndComponent(compId);
      if (!component) return;
      const curStats = calculateSubjectStats(component, AppState.settings.cautionMargin);
      const totalPlanned = slots.length;
      let bestK = 0;
      for (let k = 1; k <= totalPlanned; k++) {
        const simComp = {
          ...component,
          attended: curStats.attended + (totalPlanned - k),
          missed: curStats.missed + k,
          conducted: curStats.held + totalPlanned
        };
        const proj = calculateSubjectStats(simComp, AppState.settings.cautionMargin);
        if (proj.status !== 'danger') {
          bestK = k;
        } else {
          break;
        }
      }
      for (let i = 0; i < bestK; i++) {
        safeIds.add(slots[i].id);
      }
    });

    return safeIds;
  }

  function renderTomorrowSmartTip(scheduledTomorrow, simulation, maxSafeSlotIds) {
    const tipWrap = document.getElementById('planner-smart-tip');
    const tipText = document.getElementById('planner-smart-tip-text');
    if (!tipWrap || !tipText) return;

    if (!scheduledTomorrow || scheduledTomorrow.length === 0) {
      tipWrap.hidden = true;
      return;
    }

    const joinNames = (names) => {
      const uniq = Array.from(new Set(names));
      if (uniq.length === 0) return '';
      if (uniq.length === 1) return uniq[0];
      if (uniq.length === 2) return `${uniq[0]} & ${uniq[1]}`;
      return `${uniq.slice(0, -1).join(', ')} & ${uniq[uniq.length - 1]}`;
    };

    const attendNamesToStaySafe = [];
    const targetsOfSaved = new Set();
    const alreadyShortBunkedNames = [];

    (simulation.subjectSimulations || []).forEach(sim => {
      if (sim.missedTomorrow <= 0) return;
      if (sim.projectedStats.status !== 'danger') return;

      const reqPct = sim.component.requiredPercentage || 75;
      const shortName = sim.subject ? sim.subject.name : sim.displayName;
      const attendAllComp = {
        ...sim.component,
        attended: sim.currentStats.attended + sim.plannedTomorrow,
        missed: sim.currentStats.missed,
        conducted: sim.currentStats.held + sim.plannedTomorrow
      };
      const attendAllStats = calculateSubjectStats(attendAllComp, AppState.settings.cautionMargin);

      if (attendAllStats.status !== 'danger') {
        attendNamesToStaySafe.push(shortName);
        targetsOfSaved.add(reqPct);
      } else {
        alreadyShortBunkedNames.push(shortName);
      }
    });

    let msg = '';
    let tone = 'is-tip';
    if (attendNamesToStaySafe.length > 0) {
      const targetPhrase = targetsOfSaved.size === 1
        ? `${Array.from(targetsOfSaved)[0]}% target`
        : 'target';
      msg = `Tip: Attend ${joinNames(attendNamesToStaySafe)} to stay above ${targetPhrase}.`;
      if (alreadyShortBunkedNames.length > 0) {
        msg += ` Also consider ${joinNames(alreadyShortBunkedNames)} to recover.`;
      }
    } else if (alreadyShortBunkedNames.length > 0) {
      msg = `Tip: Attend ${joinNames(alreadyShortBunkedNames)} tomorrow to recover toward target.`;
    } else if (simulation.totalMissed === 0) {
      if (maxSafeSlotIds.size === scheduledTomorrow.length) {
        msg = 'Tip: You can safely take tomorrow off and stay above all targets.';
      } else if (maxSafeSlotIds.size > 0) {
        msg = `Tip: Attending all keeps you safe — or safely bunk up to ${maxSafeSlotIds.size} ${maxSafeSlotIds.size === 1 ? 'class' : 'classes'}.`;
      } else {
        msg = 'Tip: Attend all tomorrow classes to protect your attendance targets.';
      }
      tone = 'is-safe';
    } else {
      msg = 'Tip: Your current plan keeps every class above its target.';
      tone = 'is-safe';
    }

    tipText.textContent = msg;
    tipWrap.className = `planner-smart-tip ${tone}`;
    tipWrap.hidden = false;
  }

  /**
   * Render The Unified Verdict, Quick Scenarios & Projected Progress Bar
   */
  function renderRecommendationBox(simulation, totalTomorrowClasses) {
    const box = document.getElementById('planner-recommendation-box');
    const badge = document.getElementById('planner-rec-badge');
    const headline = document.getElementById('planner-rec-headline');
    const summaryClasses = document.getElementById('planner-rec-classes-summary');
    const existingAlert = document.getElementById('planner-rec-existing-alert');
    const existingText = document.getElementById('planner-rec-existing-text');
    const projLabel = document.getElementById('planner-hero-proj-label');
    const targetChip = document.getElementById('planner-rec-target-chip');
    const barWrap = document.getElementById('planner-hero-bar-wrap');
    const barFill = document.getElementById('planner-hero-bar-fill');
    const barKnob = document.getElementById('planner-hero-bar-knob');
    const targetTick = document.getElementById('planner-hero-target-tick');
    const lblProj = document.getElementById('planner-hero-lbl-proj');
    const lblTarget = document.getElementById('planner-hero-lbl-target');

    if (!box || !badge || !headline) return;

    box.className = 'recommendation-box planner-hero-box';
    const defaultTarget = Math.max(1, Math.min(100, Number(AppState.settings && AppState.settings.defaultTarget) || 75));

    if (totalTomorrowClasses === 0) {
      box.classList.add('rec-info');
      badge.textContent = 'FREE DAY';
      headline.textContent = 'No classes scheduled tomorrow. Enjoy your day off!';
      if (summaryClasses) summaryClasses.textContent = '0 classes planned';
      if (projLabel) projLabel.textContent = 'Free Tomorrow';
      if (targetChip) targetChip.textContent = `Target ${defaultTarget}%`;
      if (barWrap) barWrap.hidden = true;
      if (existingAlert) existingAlert.style.display = 'none';
      return;
    }

    const overallProjPct = computeScenarioOverallPct(simulation);
    const clampedProj = Math.max(0, Math.min(100, overallProjPct));
    const clampedTarget = Math.max(5, Math.min(95, defaultTarget));
    const projText = `${overallProjPct.toFixed(1)}%`;

    if (projLabel) projLabel.textContent = `${projText} Projected Attendance`;
    if (barWrap) barWrap.hidden = false;
    if (barFill) barFill.style.width = `${clampedProj.toFixed(1)}%`;
    if (barKnob) barKnob.style.left = `${clampedProj.toFixed(1)}%`;
    if (targetTick) targetTick.style.left = `${clampedTarget}%`;
    if (lblProj) lblProj.textContent = projText;
    if (lblTarget) lblTarget.textContent = `${defaultTarget}%`;

    const placeBarLabel = (el, pct, align) => {
      if (!el) return;
      el.style.left = `${pct.toFixed(1)}%`;
      if (el.classList) {
        el.classList.remove('is-align-left', 'is-align-right');
        if (align === 'left') el.classList.add('is-align-left');
        else if (align === 'right') el.classList.add('is-align-right');
      }
    };

    const centerOrEdgeAlign = (pct) => {
      if (pct <= 8) return { pct: 0, align: 'left' };
      if (pct >= 92) return { pct: 100, align: 'right' };
      return { pct, align: 'center' };
    };

    if (Math.abs(clampedProj - clampedTarget) < 26) {
      if (clampedProj <= clampedTarget) {
        if (clampedProj < 22) {
          placeBarLabel(lblProj, 0, 'left');
          placeBarLabel(lblTarget, Math.min(76, Math.max(24, clampedTarget)), 'left');
        } else if (clampedTarget > 82) {
          placeBarLabel(lblProj, Math.min(76, Math.max(24, clampedProj)), 'right');
          placeBarLabel(lblTarget, 100, 'right');
        } else {
          placeBarLabel(lblProj, Math.max(1, clampedProj - 1), 'right');
          placeBarLabel(lblTarget, Math.min(99, clampedTarget + 1), 'left');
        }
      } else {
        if (clampedTarget < 22) {
          placeBarLabel(lblTarget, 0, 'left');
          placeBarLabel(lblProj, Math.min(76, Math.max(24, clampedProj)), 'left');
        } else if (clampedProj > 82) {
          placeBarLabel(lblTarget, Math.min(76, Math.max(24, clampedTarget)), 'right');
          placeBarLabel(lblProj, 100, 'right');
        } else {
          placeBarLabel(lblTarget, Math.max(1, clampedTarget - 1), 'right');
          placeBarLabel(lblProj, Math.min(99, clampedProj + 1), 'left');
        }
      }
    } else {
      const p = centerOrEdgeAlign(clampedProj);
      const t = centerOrEdgeAlign(clampedTarget);
      placeBarLabel(lblProj, p.pct, p.align);
      placeBarLabel(lblTarget, t.pct, t.align);
    }

    if (summaryClasses) {
      summaryClasses.textContent = `${totalTomorrowClasses} class${totalTomorrowClasses === 1 ? '' : 'es'} planned • ${simulation.totalMissed} selected to miss`;
    }

    if (simulation.outcomeType === 'danger') {
      box.classList.add('rec-danger');
      badge.textContent = 'NOT SAFE';
      if (targetChip) targetChip.textContent = `Below ${defaultTarget}% Target`;
      headline.textContent = simulation.totalMissed > 0
        ? `Bunking ${simulation.totalMissed} ${simulation.totalMissed === 1 ? 'class' : 'classes'} keeps ${simulation.newlyBelowSubjects.length + simulation.alreadyBelowSubjects.length} ${(simulation.newlyBelowSubjects.length + simulation.alreadyBelowSubjects.length) === 1 ? 'subject' : 'subjects'} below target.`
        : simulation.outcome;
    } else if (simulation.outcomeType === 'caution') {
      box.classList.add('rec-caution');
      badge.textContent = 'CAUTION';
      if (targetChip) targetChip.textContent = `Near ${defaultTarget}% Target`;
      if (simulation.totalMissed === 0) {
        const belowCount = simulation.alreadyBelowSubjects.length;
        headline.textContent = belowCount > 0
          ? `Attending all ${totalTomorrowClasses} ${totalTomorrowClasses === 1 ? 'class' : 'classes'} still leaves ${belowCount} ${belowCount === 1 ? 'subject' : 'subjects'} below target.`
          : `Attending all ${totalTomorrowClasses} ${totalTomorrowClasses === 1 ? 'class' : 'classes'} keeps you close to target — avoid missing classes.`;
      } else {
        headline.textContent = simulation.outcome;
      }
    } else {
      box.classList.add('rec-safe');
      badge.textContent = 'SAFE';
      if (targetChip) targetChip.textContent = `Above ${defaultTarget}% Target`;
      headline.textContent = simulation.totalMissed > 0
        ? `Bunking ${simulation.totalMissed} ${simulation.totalMissed === 1 ? 'class' : 'classes'} keeps all subjects above target.`
        : `Attending all ${totalTomorrowClasses} ${totalTomorrowClasses === 1 ? 'class' : 'classes'} keeps every subject safe.`;
    }

    if (simulation.alreadyBelowSubjects.length > 0 && existingAlert) {
      existingAlert.style.display = 'inline-flex';
      if (existingText) {
        existingText.textContent = `⚠️ ${simulation.alreadyBelowSubjects.length} already below target`;
      }
    } else if (existingAlert) {
      existingAlert.style.display = 'none';
    }
  }

  /**
   * Render Subject Simulations Breakdown List
   */
  function renderSimulationBreakdown(simulation) {
    const list = document.getElementById('tomorrow-sim-subjects-list');
    if (!list) return;

    if (!simulation.hasClassesTomorrow || simulation.subjectSimulations.length === 0) {
      list.innerHTML = `
        <div class="empty-state-box" style="margin: 0; padding: 1.5rem;">
          <p>No subjects scheduled on tomorrow's timetable.</p>
        </div>
      `;
      return;
    }

    list.innerHTML = simulation.subjectSimulations.map(sim => {
      const currentDisplayPct = sim.currentStats.hasClassesHeld ? sim.currentStats.formattedPercentage : '0.0%';
      const projPct = Math.max(0, Math.min(100, Number(sim.projectedStats.percentage) || 0));
      const projDisplayPct = sim.projectedStats.hasClassesHeld ? sim.projectedStats.formattedPercentage : '0.0%';
      const reqPct = sim.component.requiredPercentage || 75;

      const status = sim.projectedStats.status;
      const badgeClass = status === 'danger' ? 'badge-danger' : (status === 'caution' ? 'badge-caution' : 'badge-safe');
      const statusTextClass = status === 'danger' ? 'text-danger' : (status === 'caution' ? 'text-caution' : 'text-safe');
      const barModifierClass = status === 'danger' ? 'is-danger' : (status === 'caution' ? 'is-caution' : 'is-safe');

      let recoveryTitleHtml = '';
      let recoveryNoteText = '';

      if (status === 'danger') {
        if (sim.projectedStats.unrecoverable) {
          recoveryTitleHtml = `<strong class="text-danger">Target ${reqPct}% unreachable this semester</strong>`;
          recoveryNoteText = `Even attending all ${sim.projectedStats.remaining} remaining classes after tomorrow yields ${sim.projectedStats.finalIfAllRemainingAttended.toFixed(1)}% (need ${sim.projectedStats.minTotalAttendedRequired} total attended).`;
        } else {
          const recCount = sim.projectedStats.recoveryClasses;
          recoveryTitleHtml = `<strong class="text-danger">Need +${recCount} consecutive recovery ${recCount === 1 ? 'class' : 'classes'}</strong>`;
          recoveryNoteText = `Attend the next ${sim.projectedStats.recoveryConsecutiveClasses} consecutive ${sim.projectedStats.recoveryConsecutiveClasses === 1 ? 'class' : 'classes'} to reach ${reqPct}%, and at least ${sim.projectedStats.minRemainingToAttend} of ${sim.projectedStats.remaining} remaining classes.`;
        }
      } else if (status === 'caution') {
        recoveryTitleHtml = `<strong class="text-caution">0 recovery classes needed • ${sim.projectedStats.safeBunks} safe bunks left</strong>`;
        recoveryNoteText = `Must attend at least ${sim.projectedStats.minRemainingToAttend} of ${sim.projectedStats.remaining} remaining classes to finish at ${reqPct}% or higher.`;
      } else {
        recoveryTitleHtml = `<strong class="text-safe">0 recovery classes needed • ${sim.projectedStats.safeBunks} safe bunks left</strong>`;
        recoveryNoteText = sim.projectedStats.remaining > 0
          ? `Need ${sim.projectedStats.minRemainingToAttend} of ${sim.projectedStats.remaining} remaining classes to maintain ${reqPct}%.`
          : `All ${sim.totalClasses} planned classes completed.`;
      }

      return `
        <details class="sim-subject-item sim-impact-card">
          <summary class="sim-impact-summary">
            <span class="sim-subject-header">
              <span class="sim-impact-title-group">
                <svg class="sim-impact-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
                  <polyline points="6 9 12 15 18 9"/>
                </svg>
                <span class="sim-subject-name">${escapeHtml(sim.displayName)}</span>
              </span>
              <span class="badge ${badgeClass}">${escapeHtml(sim.projectedStats.statusText)}</span>
            </span>

            <span class="sim-subject-row">
              <span class="sim-data-cell">
                <span class="sim-data-lbl">Current</span>
                <span class="sim-data-val">${escapeHtml(currentDisplayPct)}</span>
              </span>
              <span class="sim-data-cell sim-data-cell-projected">
                <span class="sim-data-lbl">Projected</span>
                <span class="sim-data-val ${statusTextClass}">${escapeHtml(projDisplayPct)}</span>
              </span>
            </span>

            <span class="sim-impact-progress-row">
              <span class="sim-progress-wrap">
                <progress
                  class="sim-progress-bar ${barModifierClass}"
                  value="${projPct.toFixed(1)}"
                  max="100"
                  aria-label="${escapeHtml(sim.displayName)} projected attendance ${escapeHtml(projDisplayPct)} vs ${reqPct}% target"
                ></progress>
                <span class="sim-progress-target-line" style="left: ${reqPct}%;" title="Required Target: ${reqPct}%"></span>
              </span>
              <span class="sim-impact-target-label">Target <strong>${reqPct}%</strong></span>
            </span>
          </summary>

          <div class="sim-subject-details">
            <div class="sim-recovery-headline">${recoveryTitleHtml}</div>
            <p class="sim-recovery-note">${escapeHtml(recoveryNoteText)}</p>
            <div class="sim-recovery-meta">
              <span>After tomorrow: <strong>${sim.projectedStats.attended}/${sim.projectedStats.held}</strong> held (${sim.missedTomorrow} missed)</span>
              <span>Final if all attended: <strong>${sim.projectedStats.finalIfAllRemainingAttended.toFixed(1)}%</strong> (${sim.projectedStats.remaining} left)</span>
            </div>
          </div>
        </details>
      `;
    }).join('');
  }

  /**
   * Render 3-Way Scenario Comparison
   */
  function renderScenarioComparison(scheduledTomorrow, maxSafeSlotIdsArg) {
    const elA = document.getElementById('scen-attend-all-percent');
    const elB = document.getElementById('scen-selected-percent');
    const elC = document.getElementById('scen-bunk-all-percent');
    const subA = document.getElementById('scen-attend-all-sub');
    const subB = document.getElementById('scen-selected-sub');
    const subC = document.getElementById('scen-bunk-all-sub');
    const btnA = document.getElementById('btn-planner-clear-all');
    const btnB = document.getElementById('btn-planner-max-safe');
    const btnC = document.getElementById('btn-planner-select-all');

    if (!scheduledTomorrow || scheduledTomorrow.length === 0) {
      if (elA) elA.textContent = '--%';
      if (elB) elB.textContent = '--%';
      if (elC) elC.textContent = '--%';
      if (subA) subA.textContent = '0 classes';
      if (subB) subB.textContent = '0 classes';
      if (subC) subC.textContent = '0 classes';
      [btnA, btnB, btnC].forEach(b => { if (b && b.classList) b.classList.remove('is-active'); });
      return;
    }

    const maxSafeSlotIds = maxSafeSlotIdsArg || computeMaxSafeBunkSlotIds(AppState.subjects, scheduledTomorrow);
    const allSlotIds = scheduledTomorrow.map(s => s.id);
    const simAttendAll = simulateTomorrowAttendance(AppState.subjects, scheduledTomorrow, []);
    const simMaxSafe = simulateTomorrowAttendance(AppState.subjects, scheduledTomorrow, maxSafeSlotIds);
    const simBunkAll = simulateTomorrowAttendance(AppState.subjects, scheduledTomorrow, allSlotIds);

    const pctAttendAll = computeScenarioOverallPct(simAttendAll);
    const pctMaxSafe = computeScenarioOverallPct(simMaxSafe);
    const pctBunkAll = computeScenarioOverallPct(simBunkAll);

    if (elA) elA.textContent = `${pctAttendAll.toFixed(pctAttendAll === 100 ? 0 : 1)}%`;
    if (subA) subA.textContent = '0 missed';
    if (elB) elB.textContent = `${pctMaxSafe.toFixed(1)}%`;
    if (subB) subB.textContent = `${maxSafeSlotIds.size} ${maxSafeSlotIds.size === 1 ? 'class' : 'classes'}`;
    if (elC) elC.textContent = `${pctBunkAll.toFixed(1)}%`;
    if (subC) subC.textContent = `${scheduledTomorrow.length} missed`;

    const curMiss = AppState.tomorrowSelectedMissIds || new Set();
    const setsEqual = (a, b) => a.size === b.size && Array.from(a).every(id => b.has(id));
    if (btnA && btnA.classList) btnA.classList.toggle('is-active', curMiss.size === 0);
    if (btnB && btnB.classList) btnB.classList.toggle('is-active', maxSafeSlotIds.size > 0 && curMiss.size > 0 && curMiss.size < allSlotIds.length && setsEqual(curMiss, maxSafeSlotIds));
    if (btnC && btnC.classList) btnC.classList.toggle('is-active', curMiss.size === allSlotIds.length && allSlotIds.length > 0);
  }

  /* ==========================================================================
     6. Timetable & Academic Calendar View Rendering
     ========================================================================== */

  /**
   * Determine timetable setup and finalization readiness
   */
  function getTimetableSetupState() {
    const subjectsCount = AppState.subjects.length;
    const slotsCount = AppState.timetable.length;
    const hasSemester = !!(AppState.semesterSettings && AppState.semesterSettings.startDate && AppState.semesterSettings.endDate);

    const isReadyToFinalize = subjectsCount > 0 && slotsCount > 0;
    const isFinalized = (AppState.isTimetableFinalized || AppState.isSetupCompleted) && isReadyToFinalize;

    return {
      isFinalized,
      isReadyToFinalize,
      subjectsCount,
      slotsCount,
      hasSemester
    };
  }

  /**
   * Overlap Detection: Warns if a new slot collides with an existing slot on the same day
   */
  function checkSlotOverlap(dayOfWeek, startTime, endTime, excludeSlotId = null) {
    if (!startTime || !endTime) return null;
    const day = Number(dayOfWeek);
    const slotsOnDay = AppState.timetable.filter(s => Number(s.dayOfWeek) === day && s.id !== excludeSlotId);

    for (const s of slotsOnDay) {
      if (!s.startTime || !s.endTime) continue;
      // Overlap: slotA.start < slotB.end && slotB.start < slotA.end
      if (s.startTime < endTime && startTime < s.endTime) {
        const { subject, component } = findSubjectAndComponent(s.componentId);
        const subName = subject ? subject.name : 'Another class';
        const compType = s.componentType || (component ? component.type : 'Theory');
        return {
          overlappingSlot: s,
          message: `${subName} (${compType}) scheduled from ${s.startTime} to ${s.endTime}`
        };
      }
    }
    return null;
  }

  /**
   * Finalize Timetable Workflow
   */
  function handleFinalizeTimetable() {
    const setupState = getTimetableSetupState();
    if (!setupState.isReadyToFinalize) {
      if (setupState.subjectsCount === 0) {
        showToast('Please create at least one subject before finalizing', 'caution');
      } else {
        showToast('Please assign at least one weekly class slot before finalizing', 'caution');
      }
      return;
    }

    AppState.isTimetableFinalized = true;
    AppState.isTimetableEditMode = false;
    reconcileDailySessions();
    saveStateToStorage();
    renderApp();
    showToast('Weekly timetable finalized! Recurring schedule locked.', 'safe');
  }

  /**
   * Toggle Edit Mode on Finalized Timetable
   */
  function handleToggleEditTimetable() {
    if (AppState.isTimetableEditMode) {
      AppState.isTimetableEditMode = false;
      closeModal(document.getElementById('modal-timetable-slot'));
      saveStateToStorage();
      renderApp();
      showToast('Timetable edits saved.', 'safe');
    } else {
      AppState.isTimetableEditMode = true;
      closeModal(document.getElementById('modal-slot-details'));
      renderApp();
      showToast('Timetable editing enabled. You can add, edit, or delete slots.', 'info');
    }
  }

  /**
   * Semester Range Configuration Modal Handlers
   */
  function openSemesterModal() {
    const modal = document.getElementById('modal-semester-settings');
    if (!modal) return;
    const startInput = document.getElementById('input-semester-start');
    const endInput = document.getElementById('input-semester-end');
    const errStart = document.getElementById('err-semester-start');
    const errEnd = document.getElementById('err-semester-end');

    if (errStart) errStart.style.display = 'none';
    if (errEnd) errEnd.style.display = 'none';

    const defaultDates = getDefaultSemesterDates();
    if (startInput) startInput.value = (AppState.semesterSettings && AppState.semesterSettings.startDate) || defaultDates.startDate;
    if (endInput) endInput.value = (AppState.semesterSettings && AppState.semesterSettings.endDate) || defaultDates.endDate;

    openModal(modal);
  }

  function handleSemesterSettingsSubmit(e) {
    if (e) e.preventDefault();
    const startInput = document.getElementById('input-semester-start');
    const endInput = document.getElementById('input-semester-end');
    const errStart = document.getElementById('err-semester-start');
    const errEnd = document.getElementById('err-semester-end');

    const startDate = startInput ? startInput.value.trim() : '';
    const endDate = endInput ? endInput.value.trim() : '';

    let hasErr = false;
    if (!startDate) {
      if (errStart) errStart.style.display = 'block';
      hasErr = true;
    } else if (errStart) {
      errStart.style.display = 'none';
    }

    if (!endDate || endDate <= startDate) {
      if (errEnd) errEnd.style.display = 'block';
      hasErr = true;
    } else if (errEnd) {
      errEnd.style.display = 'none';
    }

    if (hasErr) return;

    AppState.semesterSettings = {
      ...AppState.semesterSettings,
      startDate,
      endDate
    };

    reconcileDailySessions();
    saveStateToStorage();
    closeModal(document.getElementById('modal-semester-settings'));
    renderApp();
    showToast(`Semester range saved: ${startDate} to ${endDate}`, 'safe');
  }

  /**
   * Helper: Parse "HH:MM" string to minutes from midnight
   */
  function parseTimeToMinutes(t) {
    if (!t || typeof t !== 'string') return 0;
    const parts = t.trim().split(':');
    const h = parseInt(parts[0], 10) || 0;
    const m = parseInt(parts[1], 10) || 0;
    return h * 60 + m;
  }

  /**
   * Distinct color palettes for Timetable class cards (matching student calendar aesthetic)
   */
  const TIMETABLE_ACCENTS = [
    { border: '#ec4899', badgeBg: 'rgba(236, 72, 153, 0.12)', badgeText: '#ec4899' }, // Pink / Magenta
    { border: '#38bdf8', badgeBg: 'rgba(56, 189, 248, 0.12)', badgeText: '#0284c7' }, // Electric Cyan / Sky
    { border: '#10b981', badgeBg: 'rgba(16, 185, 129, 0.12)', badgeText: '#059669' }, // Emerald / Green
    { border: '#8b5cf6', badgeBg: 'rgba(139, 92, 246, 0.12)', badgeText: '#7c3aed' }, // Purple / Violet
    { border: '#f59e0b', badgeBg: 'rgba(245, 158, 11, 0.12)', badgeText: '#d97706' }, // Amber / Orange
    { border: '#06b6d4', badgeBg: 'rgba(6, 182, 212, 0.12)', badgeText: '#0891b2' },  // Deep Cyan
    { border: '#6366f1', badgeBg: 'rgba(99, 102, 241, 0.12)', badgeText: '#4f46e5' }, // Indigo
    { border: '#f43f5e', badgeBg: 'rgba(244, 63, 94, 0.12)', badgeText: '#e11d48' }   // Crimson / Rose
  ];

  function getSubjectTimetableAccent(subjectIdOrName) {
    if (!subjectIdOrName) return TIMETABLE_ACCENTS[0];
    let hash = 0;
    for (let i = 0; i < subjectIdOrName.length; i++) {
      hash = (hash << 5) - hash + subjectIdOrName.charCodeAt(i);
      hash |= 0;
    }
    const idx = Math.abs(hash) % TIMETABLE_ACCENTS.length;
    return TIMETABLE_ACCENTS[idx];
  }

  /**
   * Layout calculation for class slots within a day:
   * Handles absolute time-based vertical coordinates and concurrent overlapping slots.
   */
  function calculateDaySlotPositions(daySlots, minHour, hourHeight) {
    if (!daySlots || daySlots.length === 0) return [];

    const parsedSlots = daySlots.map(slot => {
      const sMin = parseTimeToMinutes(slot.startTime);
      let eMin = parseTimeToMinutes(slot.endTime);
      if (eMin <= sMin) {
        eMin = sMin + (slot.componentType === 'Lab' ? 50 : 25);
      }
      return { slot, sMin, eMin };
    }).sort((a, b) => a.sMin - b.sMin || (b.eMin - b.sMin) - (a.eMin - a.sMin));

    const lanes = [];
    const slotted = [];

    parsedSlots.forEach(item => {
      let assignedLane = -1;
      for (let i = 0; i < lanes.length; i++) {
        if (lanes[i] <= item.sMin) {
          lanes[i] = item.eMin;
          assignedLane = i;
          break;
        }
      }
      if (assignedLane === -1) {
        assignedLane = lanes.length;
        lanes.push(item.eMin);
      }
      slotted.push({ ...item, lane: assignedLane });
    });

    return slotted.map(item => {
      const concurrent = slotted.filter(other =>
        Math.max(item.sMin, other.sMin) < Math.min(item.eMin, other.eMin)
      );
      const totalLanes = Math.max(...concurrent.map(c => c.lane + 1), 1);

      const offsetMinutes = item.sMin - (minHour * 60);
      const durationMinutes = Math.max(15, item.eMin - item.sMin);

      const topPx = (offsetMinutes / 60) * hourHeight;
      const heightPx = Math.max(42, (durationMinutes / 60) * hourHeight - 3);

      return {
        slot: item.slot,
        sMin: item.sMin,
        eMin: item.eMin,
        durationMinutes,
        topPx,
        heightPx,
        lane: item.lane,
        totalLanes
      };
    });
  }

  /**
   * Render the Weekly Timetable
   * Vertical Time-Based Calendar Grid (Google Calendar / Student Portal style)
   * Displays Monday through Saturday as independent columns with sticky hourly time axis.
   * Gaps between classes are visually preserved and proportional to actual clock time.
   */
  function renderWeeklyTimetable() {
    const gridEl = document.getElementById('weekly-timetable-grid');
    if (!gridEl) return;

    const setupState = getTimetableSetupState();
    const bannerEl = document.getElementById('timetable-setup-banner');
    const checklistEl = document.getElementById('timetable-setup-checklist');
    const bannerDesc = document.getElementById('timetable-setup-desc');

    // 1. Setup Banner & Workflow
    if (setupState.isFinalized) {
      if (bannerEl) bannerEl.style.display = 'none';
    } else {
      if (bannerEl) {
        bannerEl.style.display = 'flex';
        if (checklistEl) {
          checklistEl.innerHTML = `
            <span class="setup-check-pill ${setupState.subjectsCount > 0 ? 'completed' : ''}">
              ${setupState.subjectsCount > 0 ? '✓' : '○'} Subjects Created (${setupState.subjectsCount})
            </span>
            <span class="setup-check-pill ${setupState.slotsCount > 0 ? 'completed' : ''}">
              ${setupState.slotsCount > 0 ? '✓' : '○'} Weekly Slots (${setupState.slotsCount})
            </span>
            <span class="setup-check-pill ${setupState.hasSemester ? 'completed' : ''}">
              ${setupState.hasSemester ? '✓' : '○'} Semester Range Set
            </span>
          `;
        }
        if (bannerDesc) {
          if (setupState.subjectsCount === 0) {
            bannerDesc.textContent = 'Get started by creating your subjects with Theory and Lab components under the Subjects tab.';
          } else if (setupState.slotsCount === 0) {
            bannerDesc.textContent = 'Add your recurring class slots across Monday to Saturday to build your weekly schedule.';
          } else {
            bannerDesc.textContent = 'Your weekly timetable template has recurring classes configured. Click "Finalize Timetable" to lock your schedule!';
          }
        }
      }
    }

    // 2. Weekday Columns: Monday (1) to Saturday (6), Sunday (0) optional
    const days = [1, 2, 3, 4, 5, 6];
    if (AppState.timetableShowSunday) {
      days.push(0);
      gridEl.classList.add('show-sunday');
    } else {
      gridEl.classList.remove('show-sunday');
    }

    if (!AppState.selectedWeeklyDay || (!AppState.timetableShowSunday && AppState.selectedWeeklyDay === 0)) {
      AppState.selectedWeeklyDay = 1;
    }

    // 3. Render Mobile Day Tabs
    const mobileTabsEl = document.getElementById('weekly-mobile-day-tabs');
    if (mobileTabsEl) {
      mobileTabsEl.innerHTML = days.map(day => {
        const count = AppState.timetable.filter(s => Number(s.dayOfWeek) === day).length;
        const isActive = day === AppState.selectedWeeklyDay;
        return `
          <button type="button" class="weekly-mobile-tab ${isActive ? 'active' : ''}" data-day="${day}">
            <span>${SHORT_DAY_NAMES[day]}</span>
            <span class="mobile-tab-count">${count}</span>
          </button>
        `;
      }).join('');

      mobileTabsEl.querySelectorAll('.weekly-mobile-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
          const d = Number(e.currentTarget.getAttribute('data-day'));
          AppState.selectedWeeklyDay = d;
          renderWeeklyTimetable();
        });
      });
    }

    // 4. Calculate Dynamic Time Bounds (minHour & maxHour)
    let minHour = 8;
    let maxHour = 17;

    const validSlots = AppState.timetable.filter(s => s && s.startTime);
    if (validSlots.length > 0) {
      let earliest = Infinity;
      let latest = -Infinity;
      validSlots.forEach(s => {
        const sMin = parseTimeToMinutes(s.startTime);
        let eMin = parseTimeToMinutes(s.endTime);
        if (eMin <= sMin) eMin = sMin + (s.componentType === 'Lab' ? 50 : 25);
        if (sMin < earliest) earliest = sMin;
        if (eMin > latest) latest = eMin;
      });
      if (earliest < Infinity) {
        minHour = Math.min(8, Math.max(0, Math.floor(earliest / 60)));
      }
      if (latest > -Infinity) {
        maxHour = Math.max(17, Math.min(24, Math.ceil(latest / 60)));
      }
    }

    const HOUR_HEIGHT = 80;
    const totalHours = maxHour - minHour;
    const totalTimelineHeight = totalHours * HOUR_HEIGHT;
    const canEdit = (AppState.isTimetableEditMode || !setupState.isFinalized);

    // 5. Generate Time Header (Col 1, Row 1) & Time Column (Col 1, Row 2)
    const timeHeaderHtml = `
      <div class="weekly-cal-time-header" style="grid-row: 1; grid-column: 1;">
        <span class="time-header-title">Time</span>
      </div>
    `;

    let timeTicksHtml = '';
    for (let h = minHour; h < maxHour; h++) {
      timeTicksHtml += `
        <div class="weekly-time-cell" style="height: ${HOUR_HEIGHT}px;">
          <span class="weekly-time-label">${String(h).padStart(2, '0')}:00</span>
        </div>
      `;
    }
    // Final closing tick label
    timeTicksHtml += `
      <div class="weekly-time-cell final-cell">
        <span class="weekly-time-label final-label">${String(maxHour).padStart(2, '0')}:00</span>
      </div>
    `;

    const timeColHtml = `
      <div class="weekly-cal-time-col" style="grid-row: 2; grid-column: 1; height: ${totalTimelineHeight}px;">
        ${timeTicksHtml}
      </div>
    `;

    // 6. Generate Day Headers (Row 1) & Day Timelines (Row 2)
    let dayHeadersHtml = '';
    let dayTimelinesHtml = '';

    days.forEach((day, index) => {
      const colIndex = index + 2; // Col 1 is time axis, cols 2..N+1 are days
      const isMobileActive = day === AppState.selectedWeeklyDay;
      const daySlots = AppState.timetable
        .filter(s => Number(s.dayOfWeek) === day)
        .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));

      // Day Header Cell (Grid Row 1)
      dayHeadersHtml += `
        <div class="weekly-cal-day-header ${isMobileActive ? 'mobile-active-day' : ''}" style="grid-row: 1; grid-column: ${colIndex};" data-day="${day}">
          <div class="weekly-day-title-row">
            <span class="weekly-day-name">${DAY_NAMES[day]}</span>
            <span class="weekly-day-count ${daySlots.length === 0 ? 'zero-count' : ''}">
              ${daySlots.length === 0 ? 'Free' : `${daySlots.length} ${daySlots.length === 1 ? 'class' : 'classes'}`}
            </span>
          </div>
          ${canEdit ? `
            <button type="button" class="btn-cal-add-slot" data-action="add-slot-to-day" data-day="${day}" title="Add class on ${DAY_NAMES[day]}" aria-label="Add class on ${DAY_NAMES[day]}">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              <span>Add</span>
            </button>
          ` : ''}
        </div>
      `;

      // Background Hour Grid Rows for this Day Column
      let hourRowsHtml = '';
      for (let h = minHour; h < maxHour; h++) {
        hourRowsHtml += `
          <div class="weekly-hour-row" data-day="${day}" data-hour="${h}" style="height: ${HOUR_HEIGHT}px;" title="${canEdit ? `Click to add class on ${DAY_NAMES[day]} at ${String(h).padStart(2, '0')}:00` : `${DAY_NAMES[day]} ${String(h).padStart(2, '0')}:00`}"></div>
        `;
      }

      // Positioned Class Cards for this Day Column
      const positionedSlots = calculateDaySlotPositions(daySlots, minHour, HOUR_HEIGHT);
      let cardsHtml = '';

      if (positionedSlots.length > 0) {
        cardsHtml = positionedSlots.map(item => {
          const slot = item.slot;
          const { subject, component } = findSubjectAndComponent(slot.componentId);
          const subName = subject ? subject.name : 'Unknown Subject';
          const compType = slot.componentType || (component ? component.type : 'Theory');
          const accent = getSubjectTimetableAccent(subject ? subject.id || subject.name : subName);

          let leftStyle = 'left: 4px;';
          let widthStyle = 'width: calc(100% - 8px);';
          if (item.totalLanes > 1) {
            const laneWidthPct = 100 / item.totalLanes;
            const laneLeftPct = item.lane * laneWidthPct;
            leftStyle = `left: calc(${laneLeftPct}% + 2px);`;
            widthStyle = `width: calc(${laneWidthPct}% - 4px);`;
          }

          const isCompact = item.durationMinutes <= 30;
          const venueText = String(slot.label || slot.venue || slot.room || '').trim();

          return `
            <div class="weekly-slot-card weekly-cal-card ${isCompact ? 'is-compact' : ''}" 
                 data-slot-id="${escapeHtml(slot.id)}" 
                 style="top: ${item.topPx.toFixed(1)}px; height: ${item.heightPx.toFixed(1)}px; ${leftStyle} ${widthStyle} border-left-color: ${accent.border};"
                 title="${escapeHtml(subName)} (${escapeHtml(compType)}): ${escapeHtml(slot.startTime)} – ${escapeHtml(slot.endTime)}${venueText ? ` • ${escapeHtml(venueText)}` : ''}">
              
              <div class="cal-card-inner">
                <div class="cal-card-header">
                  <span class="cal-card-title">${escapeHtml(subName)}</span>
                  <span class="cal-card-badge ${compType === 'Lab' ? 'badge-lab' : 'badge-theory'}">
                    ${escapeHtml(compType)}
                  </span>
                </div>
                
                <div class="cal-card-meta">
                  <span class="cal-card-time">
                    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
                    ${escapeHtml(slot.startTime)} – ${escapeHtml(slot.endTime)}
                  </span>
                  ${venueText ? `
                    <span class="cal-card-room" title="${escapeHtml(venueText)}">
                      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg>
                      <span class="cal-card-room-text">${escapeHtml(venueText)}</span>
                    </span>
                  ` : ''}
                </div>
              </div>

              ${canEdit ? `
                <div class="cal-card-actions">
                  <button type="button" class="btn-cal-action" data-action="edit-slot" data-id="${escapeHtml(slot.id)}" title="Edit Slot" aria-label="Edit Slot">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  </button>
                  <button type="button" class="btn-cal-action btn-cal-danger" data-action="delete-slot" data-id="${escapeHtml(slot.id)}" title="Delete Slot" aria-label="Delete Slot">
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  </button>
                </div>
              ` : ''}
            </div>
          `;
        }).join('');
      }

      // Day Timeline Column (Grid Row 2)
      dayTimelinesHtml += `
        <div class="weekly-cal-day-timeline weekly-day-col ${isMobileActive ? 'mobile-active-day' : ''}" style="grid-row: 2; grid-column: ${colIndex}; height: ${totalTimelineHeight}px;" data-day="${day}">
          <div class="weekly-hour-gridlines">
            ${hourRowsHtml}
          </div>
          <div class="weekly-cal-cards-layer">
            ${cardsHtml}
          </div>
          ${daySlots.length === 0 ? `
            <div class="weekly-free-day-watermark">
              <span class="free-day-icon">✨</span>
              <span class="free-day-text">Free Day</span>
              <span class="free-day-sub">No classes</span>
            </div>
          ` : ''}
        </div>
      `;
    });

    // 7. Render Complete Grid into Container
    gridEl.innerHTML = `
      <div class="weekly-cal-container" style="--num-cols: ${days.length}; --hour-height: ${HOUR_HEIGHT}px; --total-height: ${totalTimelineHeight}px;">
        ${timeHeaderHtml}
        ${dayHeadersHtml}
        ${timeColHtml}
        ${dayTimelinesHtml}
      </div>
    `;

    // 8. Attach Event Listeners
    gridEl.querySelectorAll('[data-action="edit-slot"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = e.currentTarget.getAttribute('data-id');
        openEditSlotModal(id);
      });
    });

    gridEl.querySelectorAll('[data-action="delete-slot"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = e.currentTarget.getAttribute('data-id');
        openDeleteSlotModal(id);
      });
    });

    gridEl.querySelectorAll('[data-action="add-slot-to-day"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const d = Number(e.currentTarget.getAttribute('data-day'));
        openAddSlotModal(d);
      });
    });

    // Clicking a class card: open read-only details popup in Normal Mode, or Edit modal in Edit Mode
    gridEl.querySelectorAll('.weekly-cal-card').forEach(card => {
      card.addEventListener('click', (e) => {
        if (e.target.closest('[data-action="delete-slot"], [data-action="edit-slot"]')) return;
        const id = card.getAttribute('data-slot-id');
        if (id) handleWeeklySlotCardClick(id);
      });
    });

    // Clicking an empty hour row in edit mode opens add slot pre-filled with that hour
    gridEl.querySelectorAll('.weekly-hour-row').forEach(row => {
      row.addEventListener('click', (e) => {
        if (AppState.isTimetableEditMode || !setupState.isFinalized) {
          const d = Number(row.getAttribute('data-day'));
          const h = Number(row.getAttribute('data-hour'));
          if (!isNaN(d)) {
            openAddSlotModal(d);
            const startInput = document.getElementById('slot-start-time');
            if (startInput && !isNaN(h)) {
              startInput.value = `${String(h).padStart(2, '0')}:00`;
              slotEndTimeManuallyEdited = false;
              autoCalculateSlotModalEndTime(true);
            }
          }
        }
      });
    });
  }

  /**
   * Master Timetable View Controller: Toggles between Weekly Timetable & Academic Calendar
   */
  function renderTimetable() {
    const subView = AppState.timetableSubView || 'weekly';
    const isWeekly = subView === 'weekly';
    const isCalendar = subView === 'calendar';
    const setupState = getTimetableSetupState();

    // 1. Update Subview Toggle Buttons
    const btnSubWeekly = document.getElementById('btn-subview-weekly');
    const btnSubCalendar = document.getElementById('btn-subview-calendar');
    if (btnSubWeekly) {
      if (isWeekly) btnSubWeekly.classList.add('active');
      else btnSubWeekly.classList.remove('active');
    }
    if (btnSubCalendar) {
      if (isCalendar) btnSubCalendar.classList.add('active');
      else btnSubCalendar.classList.remove('active');
    }

    // 2. Update Header Title, Subtitle & Badge
    const viewTitle = document.getElementById('timetable-view-title');
    const viewSubtitle = document.getElementById('timetable-view-subtitle');
    const statusBadge = document.getElementById('timetable-status-badge');
    const btnToggleSun = document.getElementById('btn-toggle-sunday');
    const lblToggleSun = document.getElementById('label-toggle-sunday');
    const btnOpenSem = document.getElementById('btn-open-semester-modal');
    const btnEditTT = document.getElementById('btn-edit-timetable');
    const lblEditTT = document.getElementById('label-edit-timetable');
    const btnFinalizeTT = document.getElementById('btn-finalize-timetable');
    const btnAddSlot = document.getElementById('btn-open-add-slot-modal');
    const btnAddEvent = document.getElementById('btn-open-add-event-modal');
    const subviewSummary = document.getElementById('timetable-subview-summary');

    if (viewTitle) {
      viewTitle.textContent = isWeekly ? 'Weekly Timetable' : 'Academic Calendar & History';
    }
    if (viewSubtitle) {
      viewSubtitle.textContent = isWeekly
        ? 'Configure and view your recurring weekly class schedule.'
        : 'View daily, weekly, and monthly academic schedules, track session-level attendance, and manage holidays.';
    }

    if (statusBadge) {
      statusBadge.style.display = 'none';
    }

    if (btnToggleSun) {
      btnToggleSun.style.display = isWeekly ? 'inline-flex' : 'none';
      if (lblToggleSun) {
        lblToggleSun.textContent = AppState.timetableShowSunday ? 'Hide Sunday' : 'Show Sunday';
      }
    }

    if (btnOpenSem) {
      btnOpenSem.style.display = 'inline-flex';
    }

    if (btnEditTT) {
      if (isWeekly && setupState.isFinalized) {
        btnEditTT.style.display = 'inline-flex';
        if (AppState.isTimetableEditMode) {
          btnEditTT.className = 'btn btn-primary';
          if (lblEditTT) lblEditTT.textContent = 'Done Editing';
        } else {
          btnEditTT.className = 'btn btn-outline';
          if (lblEditTT) lblEditTT.textContent = 'Edit Timetable';
        }
      } else {
        btnEditTT.style.display = 'none';
      }
    }

    if (btnFinalizeTT) {
      if (isWeekly && !setupState.isFinalized && setupState.isReadyToFinalize) {
        btnFinalizeTT.style.display = 'inline-flex';
      } else {
        btnFinalizeTT.style.display = 'none';
      }
    }

    if (btnAddSlot) {
      if (isWeekly) {
        if (setupState.isFinalized) {
          btnAddSlot.style.display = AppState.isTimetableEditMode ? 'inline-flex' : 'none';
        } else {
          btnAddSlot.style.display = 'inline-flex';
        }
      } else {
        btnAddSlot.style.display = AppState.timetableActiveView === 'day' ? 'inline-flex' : 'none';
      }
    }

    if (btnAddEvent) {
      btnAddEvent.style.display = isCalendar ? 'inline-flex' : 'none';
    }

    if (subviewSummary) {
      if (isWeekly) {
        const teachingDays = AppState.timetableShowSunday ? 7 : 6;
        subviewSummary.innerHTML = `<span><strong>${teachingDays}</strong> teaching days</span> • <span><strong>${AppState.timetable.length}</strong> weekly classes</span>`;
      } else {
        const recordedCount = Object.keys(AppState.calendarSessions).length;
        subviewSummary.innerHTML = `<span><strong>${AppState.academicEvents.length}</strong> events</span> • <span><strong>${recordedCount}</strong> recorded sessions</span>`;
      }
    }

    // Sync compact mobile topbar timetable icons & edit bar
    const topEditBtn = document.getElementById('btn-tt-topbar-edit');
    if (topEditBtn) {
      const showTopEdit = isWeekly && setupState.isFinalized;
      topEditBtn.style.display = showTopEdit ? 'inline-flex' : 'none';
      const isEditing = Boolean(showTopEdit && AppState.isTimetableEditMode);
      if (topEditBtn.classList) topEditBtn.classList.toggle('is-active', isEditing);
      const editLabel = isEditing ? 'Done Editing' : 'Edit Timetable';
      topEditBtn.setAttribute('aria-label', editLabel);
      topEditBtn.setAttribute('title', editLabel);
    }

    const mobEditBar = document.getElementById('timetable-mobile-edit-bar');
    if (mobEditBar) {
      mobEditBar.hidden = !(isWeekly && setupState.isFinalized && AppState.isTimetableEditMode);
    }

    const menuAddSlot = document.getElementById('btn-tt-menu-add-slot');
    if (menuAddSlot) {
      const showAddSlot = isWeekly
        ? (!setupState.isFinalized || AppState.isTimetableEditMode)
        : (AppState.timetableActiveView === 'day');
      menuAddSlot.style.display = showAddSlot ? 'flex' : 'none';
    }
    const menuAddEvent = document.getElementById('btn-tt-menu-add-event');
    if (menuAddEvent) {
      menuAddEvent.style.display = isCalendar ? 'flex' : 'none';
    }
    const menuFinalize = document.getElementById('btn-tt-menu-finalize');
    if (menuFinalize) {
      menuFinalize.style.display = (isWeekly && !setupState.isFinalized && setupState.isReadyToFinalize) ? 'flex' : 'none';
    }
    const menuThemeLabel = document.getElementById('label-tt-menu-theme');
    if (menuThemeLabel) {
      const curTheme = document.documentElement && document.documentElement.getAttribute
        ? document.documentElement.getAttribute('data-theme')
        : 'dark';
      menuThemeLabel.textContent = curTheme === 'light' ? 'Dark Mode' : 'Light Mode';
    }

    // 3. Toggle Container Visibility
    const weeklyContainer = document.getElementById('timetable-weekly-container');
    const calendarContainer = document.getElementById('timetable-calendar-container');

    if (weeklyContainer) weeklyContainer.style.display = isWeekly ? 'block' : 'none';
    if (calendarContainer) calendarContainer.style.display = isCalendar ? 'block' : 'none';

    // 4. Render Active Subview
    if (isWeekly) {
      renderWeeklyTimetable();
    } else {
      renderAcademicCalendar();
    }
  }

  /**
   * Render the Dated Academic Calendar Subview
   */
  function renderAcademicCalendar() {
    if (!AppState.calendarCurrentDate || !(AppState.calendarCurrentDate instanceof Date)) {
      AppState.calendarCurrentDate = new Date();
    }
    if (!AppState.calendarSelectedDate) {
      AppState.calendarSelectedDate = formatDateKey(new Date());
    }

    const activeView = AppState.timetableActiveView || 'month';
    const curr = AppState.calendarCurrentDate;

    // 1. Update View Toggle Buttons
    const btnDay = document.getElementById('btn-view-day');
    const btnWeek = document.getElementById('btn-view-week');
    const btnMonth = document.getElementById('btn-view-month');

    if (btnDay) btnDay.className = `btn-cal-view ${activeView === 'day' ? 'active' : ''}`;
    if (btnWeek) btnWeek.className = `btn-cal-view ${activeView === 'week' ? 'active' : ''}`;
    if (btnMonth) btnMonth.className = `btn-cal-view ${activeView === 'month' ? 'active' : ''}`;

    // 2. Update Period Title
    const periodTitle = document.getElementById('cal-period-title');
    if (periodTitle) {
      if (activeView === 'month') {
        periodTitle.textContent = `${MONTH_NAMES[curr.getMonth()]} ${curr.getFullYear()}`;
      } else if (activeView === 'week') {
        const dayOfWeek = curr.getDay();
        const diffToMon = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
        const mon = new Date(curr.getFullYear(), curr.getMonth(), curr.getDate() + diffToMon);
        const sun = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + 6);
        periodTitle.textContent = `${formatShortDate(mon)} – ${formatShortDate(sun)}, ${sun.getFullYear()}`;
      } else {
        periodTitle.textContent = formatDisplayDate(curr);
      }
    }

    // 3. Populate Subject Filter Dropdown
    const subFilter = document.getElementById('cal-filter-subject');
    if (subFilter) {
      const currentVal = AppState.calendarFilters.subjectId || 'all';
      subFilter.innerHTML = '<option value="all">All Subjects</option>' + AppState.subjects.map(s => {
        return `<option value="${escapeHtml(s.id)}" ${s.id === currentVal ? 'selected' : ''}>${escapeHtml(s.name)}</option>`;
      }).join('');
    }

    // 4. Update Quick Stats Summary
    const quickStats = document.getElementById('cal-quick-stats');
    if (quickStats) {
      const totalSlots = AppState.timetable.length;
      const totalEvents = AppState.academicEvents.length;
      const recordedCount = Object.keys(AppState.calendarSessions).length;
      quickStats.innerHTML = `<span>${totalSlots} weekly slots</span> • <span>${totalEvents} events</span> • <span>${recordedCount} recorded sessions</span>`;
    }

    // 5. Container Visibility Toggle
    const monthContainer = document.getElementById('timetable-month-container');
    const weekContainer = document.getElementById('timetable-week-container');
    const dayContainer = document.getElementById('timetable-day-container');

    if (monthContainer) monthContainer.style.display = activeView === 'month' ? 'block' : 'none';
    if (weekContainer) weekContainer.style.display = activeView === 'week' ? 'block' : 'none';
    if (dayContainer) dayContainer.style.display = activeView === 'day' ? 'block' : 'none';

    // 6. Route to specific view renderer
    if (activeView === 'month') {
      renderMonthView();
    } else if (activeView === 'week') {
      renderWeekView();
    } else {
      renderDayView();
    }
  }

  /**
   * Render the 7-Column Monthly Calendar Grid
   */
  function renderMonthView() {
    const gridEl = document.getElementById('calendar-month-cells');
    if (!gridEl) return;

    const curr = AppState.calendarCurrentDate || new Date();
    const year = curr.getFullYear();
    const month = curr.getMonth();

    // First day of month and total days
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    const daysInMonth = lastDay.getDate();

    // Monday is column 0 (0=Mon, 1=Tue, ..., 6=Sun)
    const paddingBefore = (firstDay.getDay() + 6) % 7;
    const totalCells = Math.ceil((paddingBefore + daysInMonth) / 7) * 7;

    const todayKey = formatDateKey(new Date());
    const selectedKey = AppState.calendarSelectedDate || todayKey;
    const monthNow = new Date();
    const monthSchedulePlan = computeCappedComponentSchedules({ now: monthNow });

    let cellsHtml = '';

    for (let i = 0; i < totalCells; i++) {
      const dayOffset = i - paddingBefore + 1;
      const cellDate = new Date(year, month, dayOffset);
      const cellKey = formatDateKey(cellDate);
      const isCurrentMonth = cellDate.getMonth() === month;
      const isToday = cellKey === todayKey;
      const isSelected = cellKey === selectedKey;

      const holidayInfo = isDateHoliday(cellKey);
      const isHoliday = holidayInfo.isHoliday;

      // Sessions and events for this cell date
      const allSessions = getDateSessions(cellKey, monthNow, monthSchedulePlan);
      const allEvents = getDateAcademicEvents(cellKey);

      // Apply Filters
      const filteredSessions = allSessions.filter(s => {
        if (AppState.calendarFilters.subjectId !== 'all' && s.subjectId !== AppState.calendarFilters.subjectId) return false;
        if (AppState.calendarFilters.componentType !== 'all' && s.componentType !== AppState.calendarFilters.componentType) return false;
        if (AppState.calendarFilters.status !== 'all' && s.status !== AppState.calendarFilters.status) return false;
        return true;
      });

      const showHolidays = AppState.calendarFilters.showHolidays;
      const showEvents = AppState.calendarFilters.showEvents;

      const filteredEvents = allEvents.filter(e => {
        const isHol = e.category === 'public_holiday' || e.category === 'college_holiday';
        if (isHol && !showHolidays) return false;
        if (!isHol && !showEvents) return false;
        return true;
      });

      // Cell classes
      const isOverriddenDay = holidayInfo.isWorkingDayOverridden && !holidayInfo.hasManualHoliday;
      const cellClasses = [
        'calendar-day-cell',
        isCurrentMonth ? '' : 'other-month',
        isToday ? 'is-today' : '',
        isSelected ? 'is-selected' : '',
        isHoliday && showHolidays ? 'is-holiday' : '',
        isOverriddenDay && showHolidays ? 'is-working-day-override' : ''
      ].filter(Boolean).join(' ');

      // Desktop Badges stack (max 3 visible chips)
      let chipsHtml = '';
      let visibleCount = 0;
      const maxChips = 3;

      // Render Holiday chip if present (or Working Day override chip if suppressed)
      if (isHoliday && showHolidays && holidayInfo.event) {
        chipsHtml += `
          <div class="cal-chip chip-holiday" title="${escapeHtml(holidayInfo.event.title)}">
            <span class="cal-chip-title">🎉 ${escapeHtml(holidayInfo.event.title)}</span>
          </div>
        `;
        visibleCount++;
      } else if (isOverriddenDay && showHolidays) {
        chipsHtml += `
          <div class="cal-chip chip-working-day" title="Working Day override (${escapeHtml(holidayInfo.suppressedAutoHolidays.map(h => h.title).join(', '))})">
            <span class="cal-chip-title">Working Day</span>
          </div>
        `;
        visibleCount++;
      }

      // Render Academic Events chips
      filteredEvents.forEach(evt => {
        const isHol = evt.category === 'public_holiday' || evt.category === 'college_holiday';
        if (isHol) return; // Already rendered above
        if (visibleCount < maxChips) {
          chipsHtml += `
            <div class="cal-chip chip-academic-event" title="${escapeHtml(evt.title)}">
              <span class="cal-chip-title">📝 ${escapeHtml(evt.title)}</span>
            </div>
          `;
          visibleCount++;
        }
      });

      // Render Class Session chips
      filteredSessions.forEach(session => {
        if (visibleCount < maxChips) {
          const subName = session.subject ? session.subject.name : 'Unknown';
          const compType = session.componentType || 'Theory';
          const compTag = compType === 'Lab' ? 'L' : 'T';

          let statusClass = 'chip-unrecorded';
          let statusIcon = '⚪';
          if (session.status === 'attended') {
            statusClass = 'chip-attended';
            statusIcon = '✓';
          } else if (session.status === 'missed') {
            statusClass = 'chip-missed';
            statusIcon = '✗';
          } else if (session.status === 'upcoming') {
            statusClass = 'chip-upcoming';
            statusIcon = '⏱';
          } else if (session.status === 'in_progress') {
            statusClass = 'chip-in-progress';
            statusIcon = '▶';
          } else if (session.status === 'holiday') {
            statusClass = 'chip-holiday';
            statusIcon = '🎉';
          }

          chipsHtml += `
            <div class="cal-chip ${statusClass}" data-action="open-session-modal" data-session-key="${escapeHtml(session.sessionKey)}" data-date="${cellKey}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" title="${escapeHtml(subName)} (${compType}) - ${session.status}">
              <span class="cal-chip-time">${session.startTime || ''}</span>
              <span class="cal-chip-type-tag">${compTag}</span>
              <span class="cal-chip-title">${escapeHtml(subName)}</span>
            </div>
          `;
          visibleCount++;
        }
      });

      const totalItems = ((isHoliday || isOverriddenDay) && showHolidays ? 1 : 0) + filteredEvents.filter(e => e.category !== 'public_holiday' && e.category !== 'college_holiday').length + filteredSessions.length;
      if (totalItems > maxChips) {
        chipsHtml += `<div class="chip-overflow-more">+${totalItems - maxChips} more</div>`;
      }

      // Mobile dots strip
      let dotsHtml = '';
      if (isHoliday && showHolidays) {
        dotsHtml += '<span class="cell-dot cell-dot-holiday" title="Holiday"></span>';
      } else if (isOverriddenDay && showHolidays) {
        dotsHtml += '<span class="cell-dot cell-dot-working-day" title="Working Day Override"></span>';
      }
      filteredEvents.forEach(e => {
        if (e.category !== 'public_holiday' && e.category !== 'college_holiday') {
          dotsHtml += '<span class="cell-dot cell-dot-event" title="Event"></span>';
        }
      });
      filteredSessions.slice(0, 4).forEach(s => {
        let dotClass = 'cell-dot-unrecorded';
        if (s.status === 'attended') dotClass = 'cell-dot-attended';
        else if (s.status === 'missed') dotClass = 'cell-dot-missed';
        else if (s.status === 'upcoming') dotClass = 'cell-dot-upcoming';
        else if (s.status === 'in_progress') dotClass = 'cell-dot-in-progress';
        else if (s.status === 'holiday') dotClass = 'cell-dot-holiday';
        dotsHtml += `<span class="cell-dot ${dotClass}"></span>`;
      });

      cellsHtml += `
        <div class="${cellClasses}" data-date="${cellKey}" role="gridcell" tabindex="0">
          <div class="cell-top-row">
            <span class="cell-date-num">${cellDate.getDate()}</span>
          </div>
          <div class="cell-badges-stack">
            ${chipsHtml}
          </div>
          <div class="cell-dots-strip">
            ${dotsHtml}
          </div>
        </div>
      `;
    }

    gridEl.innerHTML = cellsHtml;

    // Attach Cell Click Event Listeners
    gridEl.querySelectorAll('.calendar-day-cell').forEach(cell => {
      cell.addEventListener('click', (e) => {
        // If clicking a specific session chip, open the session modal
        const chip = e.target.closest('[data-action="open-session-modal"]');
        if (chip) {
          const sessionKey = chip.getAttribute('data-session-key');
          const dateKey = chip.getAttribute('data-date');
          const slotId = chip.getAttribute('data-slot-id');
          const subId = chip.getAttribute('data-sub-id');
          const compId = chip.getAttribute('data-comp-id');
          openCalendarSessionModal(sessionKey, dateKey, slotId, subId, compId);
          return;
        }

        const date = cell.getAttribute('data-date');
        if (date) {
          AppState.calendarSelectedDate = date;
          gridEl.querySelectorAll('.calendar-day-cell').forEach(c => c.classList.remove('is-selected'));
          cell.classList.add('is-selected');
          renderSelectedDayAgenda(date);
        }
      });
    });

    // Render the Selected Date Agenda below the grid
    renderSelectedDayAgenda(selectedKey);
  }

  /**
   * Render Selected Date Agenda List (for mobile & desktop agenda)
   */
  function renderSelectedDayAgenda(dateKey) {
    const titleEl = document.getElementById('calendar-agenda-title');
    const badgeEl = document.getElementById('calendar-agenda-badge');
    const countBadge = document.getElementById('calendar-agenda-count');
    const listEl = document.getElementById('calendar-agenda-list');
    const emptyBox = document.getElementById('calendar-agenda-empty');

    if (!listEl) return;

    const dateObj = parseDateKey(dateKey);
    const todayKey = formatDateKey(new Date());
    const tomorrow = getTomorrowDate();
    const tomorrowKey = formatDateKey(tomorrow);

    if (titleEl) {
      titleEl.textContent = formatDisplayDate(dateObj);
    }

    const holidayDetails = getEffectiveHolidayDetails(dateKey);

    if (badgeEl) {
      if (holidayDetails.isHoliday) {
        badgeEl.textContent = `Holiday (${holidayDetails.event?.title || 'Off'})`;
        badgeEl.className = 'badge badge-primary';
      } else if (holidayDetails.isWorkingDayOverridden) {
        badgeEl.textContent = 'Working Day (Override)';
        badgeEl.className = 'badge badge-safe';
      } else if (dateKey === todayKey) {
        badgeEl.textContent = 'Today';
        badgeEl.className = 'badge badge-primary';
      } else if (dateKey === tomorrowKey) {
        badgeEl.textContent = 'Tomorrow';
        badgeEl.className = 'badge badge-safe';
      } else {
        badgeEl.textContent = 'Schedule';
        badgeEl.className = 'badge badge-subtle';
      }
    }

    const allSessions = getDateSessions(dateKey);
    const allEvents = getDateAcademicEvents(dateKey);

    // Apply active filters
    const filteredSessions = allSessions.filter(s => {
      if (AppState.calendarFilters.subjectId !== 'all' && s.subjectId !== AppState.calendarFilters.subjectId) return false;
      if (AppState.calendarFilters.componentType !== 'all' && s.componentType !== AppState.calendarFilters.componentType) return false;
      if (AppState.calendarFilters.status !== 'all' && s.status !== AppState.calendarFilters.status) return false;
      return true;
    });

    const filteredEvents = allEvents.filter(e => {
      const isHol = e.category === 'public_holiday' || e.category === 'college_holiday';
      if (isHol && !AppState.calendarFilters.showHolidays) return false;
      if (!isHol && !AppState.calendarFilters.showEvents) return false;
      return true;
    });

    const showOverrideCard = holidayDetails.isWorkingDayOverridden && AppState.calendarFilters.showHolidays;
    const totalCount = filteredEvents.length + (showOverrideCard ? 1 : 0) + filteredSessions.length;
    if (countBadge) {
      countBadge.textContent = `${totalCount} item${totalCount === 1 ? '' : 's'}`;
    }

    if (totalCount === 0) {
      listEl.innerHTML = '';
      if (emptyBox) emptyBox.style.display = 'flex';
      return;
    }

    if (emptyBox) emptyBox.style.display = 'none';

    let agendaHtml = '';

    // Render Working Day override status card when automatic holidays are overridden for this date
    if (showOverrideCard) {
      const suppressedNames = holidayDetails.suppressedAutoHolidays.map(h => h.title).join(', ');
      const manualConflictHtml = holidayDetails.hasManualHoliday
        ? `<div class="holiday-conflict-note">Manual holiday "${escapeHtml(holidayDetails.manualHolidays[0].title)}" still applies on this date and was preserved.</div>`
        : '';
      agendaHtml += `
        <div class="agenda-item-card is-working-day-override" data-override-date="${escapeHtml(dateKey)}">
          <div class="agenda-item-left">
            <div class="agenda-item-title-row">
              <span class="badge badge-safe">Working Day Override</span>
              <h4 class="agenda-item-title">${escapeHtml(suppressedNames)}</h4>
            </div>
            <div class="agenda-item-meta">
              <span>Automatic holiday suppressed for ${escapeHtml(dateKey)} only. Regular classes are eligible.</span>
            </div>
            ${manualConflictHtml}
          </div>
          <div class="agenda-item-right">
            <button type="button" class="btn btn-outline btn-sm agenda-btn-working-day" data-action="restore-auto-holiday" data-date="${escapeHtml(dateKey)}">Restore Holiday</button>
          </div>
        </div>
      `;
    }

    // Render Events first (Holidays, Exams)
    filteredEvents.forEach(evt => {
      const isHol = evt.category === 'public_holiday' || evt.category === 'college_holiday';
      const isBuiltIn = Boolean(evt.isBuiltIn || evt.isAutoHoliday);
      const categoryLabels = {
        public_holiday: 'Public Holiday',
        college_holiday: 'College Holiday',
        exam: 'Examination / Test',
        academic_event: 'Academic Event',
        custom: 'Custom Note'
      };
      const catLabel = isBuiltIn
        ? (Array.isArray(evt.scopes) && evt.scopes.includes('india_national') ? 'India National' : 'Tamil Nadu Holiday')
        : (categoryLabels[evt.category] || 'Event');
      const badgeClass = isHol ? (isBuiltIn ? 'badge-holiday' : 'badge-primary') : 'badge-caution';
      const conflictNoteHtml = (isBuiltIn && holidayDetails.hasManualHoliday)
        ? `<div class="holiday-conflict-note">Overlaps manual holiday "${escapeHtml(holidayDetails.manualHolidays[0].title)}". Working Day override only suppresses automatic holidays.</div>`
        : '';

      agendaHtml += `
        <div class="agenda-item-card ${isBuiltIn ? 'is-auto-holiday' : ''}" data-event-id="${escapeHtml(evt.id)}">
          <div class="agenda-item-left">
            <div class="agenda-item-title-row">
              <span class="badge ${badgeClass}">${escapeHtml(catLabel)}</span>
              ${isBuiltIn ? '<span class="holiday-source-badge">Built-in 2027</span>' : ''}
              <h4 class="agenda-item-title">${escapeHtml(evt.title)}</h4>
            </div>
            <div class="agenda-item-meta">
              <span>📅 ${escapeHtml(evt.date)}${evt.endDate && evt.endDate !== evt.date ? ` to ${escapeHtml(evt.endDate)}` : ''}</span>
              ${isBuiltIn && evt.source ? `<span>• ${escapeHtml(evt.source)}</span>` : ''}
              ${evt.notes ? `<span>• ${escapeHtml(evt.notes)}</span>` : ''}
            </div>
            ${conflictNoteHtml}
          </div>
          <div class="agenda-item-right">
            ${isBuiltIn ? `
              <button type="button" class="btn btn-outline btn-sm agenda-btn-working-day" data-action="override-working-day" data-date="${escapeHtml(dateKey)}">Mark as Working Day</button>
            ` : `
              <button type="button" class="btn btn-outline btn-sm" data-action="edit-event" data-id="${escapeHtml(evt.id)}">Edit</button>
            `}
          </div>
        </div>
      `;
    });

    // Render Scheduled Class Sessions
    filteredSessions.forEach(session => {
      const { subject, component } = findSubjectAndComponent(session.componentId);
      const subName = subject ? subject.name : 'Unknown Subject';
      const compType = session.componentType || (component ? component.type : 'Theory');
      const title = (subject && subject.components && subject.components.length > 1)
        ? `${subName} — ${compType}`
        : subName;

      const timeText = (session.startTime && session.endTime)
        ? `${session.startTime} – ${session.endTime}`
        : (session.startTime || 'Time not set');

      // Status pill & description
      let statusBadgeClass = 'status-unrecorded';
      let statusText = 'Not Recorded';
      if (session.status === 'attended') {
        statusBadgeClass = 'status-attended';
        statusText = 'Attended';
      } else if (session.status === 'missed') {
        statusBadgeClass = 'status-missed';
        statusText = 'Missed';
      } else if (session.status === 'upcoming') {
        statusBadgeClass = 'status-upcoming';
        statusText = 'Upcoming';
      } else if (session.status === 'in_progress') {
        statusBadgeClass = 'status-in-progress';
        statusText = 'In Progress';
      } else if (session.status === 'holiday') {
        statusBadgeClass = 'status-holiday';
        statusText = 'Holiday (Suspended)';
      } else if (session.status === 'cancelled') {
        statusBadgeClass = 'status-unrecorded';
        statusText = 'Cancelled';
      }

      const isBlockedSession = session.status === 'cancelled' || session.status === 'holiday' || session.isHoliday;
      const isTimeGatedSession = session.status === 'upcoming' || session.status === 'in_progress';
      const hideAgendaButtons = isBlockedSession || isTimeGatedSession;
      let agendaBlockedBadgeText = 'Holiday (Suspended)';
      if (session.status === 'cancelled') agendaBlockedBadgeText = 'Cancelled (No Penalty)';
      else if (session.status === 'upcoming') agendaBlockedBadgeText = 'Upcoming';
      else if (session.status === 'in_progress') agendaBlockedBadgeText = 'In Progress';

      agendaHtml += `
        <div class="agenda-item-card" data-session-key="${escapeHtml(session.sessionKey)}">
          <div class="agenda-item-left" style="cursor: pointer;" data-action="open-session-modal" data-session-key="${escapeHtml(session.sessionKey)}" data-date="${dateKey}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}">
            <div class="agenda-item-title-row">
              <span class="session-status-badge ${statusBadgeClass}">${statusText}</span>
              <h4 class="agenda-item-title">${escapeHtml(title)}</h4>
              <span class="badge ${compType === 'Lab' ? 'badge-safe' : 'badge-primary'}">${escapeHtml(compType)}</span>
            </div>
            <div class="agenda-item-meta">
              <span>⏱ ${escapeHtml(timeText)}</span>
            </div>
          </div>
          <div class="agenda-item-right">
            ${hideAgendaButtons ? `
              <span class="badge ${session.status === 'in_progress' ? 'badge-caution' : 'badge-subtle'}">${agendaBlockedBadgeText}</span>
            ` : `
              <button type="button" class="btn btn-sm ${session.status === 'attended' ? 'btn-safe' : 'btn-outline'} agenda-quick-btn" data-action="mark-session-attended" data-session-key="${escapeHtml(session.sessionKey)}" data-date="${dateKey}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" title="Mark as Attended">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>
                <span>Attended</span>
              </button>
              <button type="button" class="btn btn-sm ${session.status === 'missed' ? 'btn-danger' : 'btn-outline'} agenda-quick-btn" data-action="mark-session-missed" data-session-key="${escapeHtml(session.sessionKey)}" data-date="${dateKey}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" title="Mark as Missed">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                <span>Missed</span>
              </button>
              ${session.status === 'attended' || session.status === 'missed' ? `
                <button type="button" class="btn btn-outline btn-sm agenda-quick-btn" data-action="mark-session-unrecorded" data-session-key="${escapeHtml(session.sessionKey)}" data-date="${dateKey}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" title="Reset to Not Recorded">
                  <span>Reset</span>
                </button>
              ` : ''}
            `}
          </div>
        </div>
      `;
    });

    listEl.innerHTML = agendaHtml;

    // Bind Agenda Actions
    listEl.querySelectorAll('[data-action="open-session-modal"]').forEach(el => {
      el.addEventListener('click', (e) => {
        const item = e.currentTarget;
        openCalendarSessionModal(
          item.getAttribute('data-session-key'),
          item.getAttribute('data-date'),
          item.getAttribute('data-slot-id'),
          item.getAttribute('data-sub-id'),
          item.getAttribute('data-comp-id')
        );
      });
    });

    listEl.querySelectorAll('[data-action="edit-event"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        openEditEventModal(e.currentTarget.getAttribute('data-id'));
      });
    });

    listEl.querySelectorAll('[data-action="override-working-day"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        setWorkingDayOverride(e.currentTarget.getAttribute('data-date'), true);
      });
    });

    listEl.querySelectorAll('[data-action="restore-auto-holiday"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        setWorkingDayOverride(e.currentTarget.getAttribute('data-date'), false);
      });
    });

    listEl.querySelectorAll('[data-action="mark-session-attended"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const b = e.currentTarget;
        const dKey = b.getAttribute('data-date');
        const slId = b.getAttribute('data-slot-id');
        const sKey = b.getAttribute('data-session-key');
        const slObj = AppState.timetable.find(s => s.id === slId);
        const liveStatus = resolveSessionTimingStatus(dKey, slObj, AppState.calendarSessions[sKey] || null, new Date());
        if (liveStatus === 'upcoming' || liveStatus === 'in_progress') {
          renderSelectedDayAgenda(dKey);
          return;
        }
        setSessionAttendance(
          sKey,
          dKey,
          slId,
          b.getAttribute('data-sub-id'),
          b.getAttribute('data-comp-id'),
          'attended'
        );
      });
    });

    listEl.querySelectorAll('[data-action="mark-session-missed"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const b = e.currentTarget;
        const dKey = b.getAttribute('data-date');
        const slId = b.getAttribute('data-slot-id');
        const sKey = b.getAttribute('data-session-key');
        const slObj = AppState.timetable.find(s => s.id === slId);
        const liveStatus = resolveSessionTimingStatus(dKey, slObj, AppState.calendarSessions[sKey] || null, new Date());
        if (liveStatus === 'upcoming' || liveStatus === 'in_progress') {
          renderSelectedDayAgenda(dKey);
          return;
        }
        setSessionAttendance(
          sKey,
          dKey,
          slId,
          b.getAttribute('data-sub-id'),
          b.getAttribute('data-comp-id'),
          'missed'
        );
      });
    });

    listEl.querySelectorAll('[data-action="mark-session-unrecorded"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const b = e.currentTarget;
        setSessionAttendance(
          b.getAttribute('data-session-key'),
          b.getAttribute('data-date'),
          b.getAttribute('data-slot-id'),
          b.getAttribute('data-sub-id'),
          b.getAttribute('data-comp-id'),
          'not_recorded'
        );
      });
    });
  }

  /**
   * Render the Week View (7 Day Columns)
   */
  function renderWeekView() {
    const weekGrid = document.getElementById('calendar-week-grid');
    if (!weekGrid) return;

    const curr = AppState.calendarCurrentDate || new Date();
    const dayOfWeek = curr.getDay();
    const diffToMon = (dayOfWeek === 0 ? -6 : 1) - dayOfWeek;
    const monday = new Date(curr.getFullYear(), curr.getMonth(), curr.getDate() + diffToMon);

    const todayKey = formatDateKey(new Date());
    const weekNow = new Date();
    const weekSchedulePlan = computeCappedComponentSchedules({ now: weekNow });

    let columnsHtml = '';

    for (let i = 0; i < 7; i++) {
      const colDate = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      const colKey = formatDateKey(colDate);
      const isToday = colKey === todayKey;
      const holidayInfo = isDateHoliday(colKey);
      const isHoliday = holidayInfo.isHoliday;
      const showHolidays = AppState.calendarFilters.showHolidays;
      const showEvents = AppState.calendarFilters.showEvents;
      const isOverriddenDay = holidayInfo.isWorkingDayOverridden && !holidayInfo.hasManualHoliday;

      const sessions = getDateSessions(colKey, weekNow, weekSchedulePlan);
      const events = getDateAcademicEvents(colKey).filter(e => {
        const isHol = e.category === 'public_holiday' || e.category === 'college_holiday';
        if (isHol && !showHolidays) return false;
        if (!isHol && !showEvents) return false;
        return true;
      });

      let colContentHtml = '';

      if (isOverriddenDay && showHolidays) {
        colContentHtml += `
          <div class="cal-chip chip-working-day" style="margin-bottom: 0.35rem;" title="Working Day Override">
            <span>Working Day</span>
          </div>
        `;
      }

      // Events (use purple holiday chip for holidays)
      events.forEach(evt => {
        const isHol = evt.category === 'public_holiday' || evt.category === 'college_holiday';
        colContentHtml += `
          <div class="cal-chip ${isHol ? 'chip-holiday' : 'chip-academic-event'}" style="margin-bottom: 0.35rem;" title="${escapeHtml(evt.title)}">
            <span>${isHol ? '🎉' : '📝'} ${escapeHtml(evt.title)}</span>
          </div>
        `;
      });

      // Sessions
      sessions.forEach(session => {
        const { subject, component } = findSubjectAndComponent(session.componentId);
        const subName = subject ? subject.name : 'Unknown';
        const compType = session.componentType || 'Theory';

        let statusClass = 'chip-unrecorded';
        let weekBadgeClass = 'status-unrecorded';
        let weekBadgeText = 'Not Recorded';
        if (session.status === 'attended') {
          statusClass = 'chip-attended';
          weekBadgeClass = 'status-attended';
          weekBadgeText = 'Attended';
        } else if (session.status === 'missed') {
          statusClass = 'chip-missed';
          weekBadgeClass = 'status-missed';
          weekBadgeText = 'Missed';
        } else if (session.status === 'upcoming') {
          statusClass = 'chip-upcoming';
          weekBadgeClass = 'status-upcoming';
          weekBadgeText = 'Upcoming';
        } else if (session.status === 'in_progress') {
          statusClass = 'chip-in-progress';
          weekBadgeClass = 'status-in-progress';
          weekBadgeText = 'In Progress';
        } else if (session.status === 'holiday') {
          statusClass = 'chip-holiday';
          weekBadgeClass = 'status-holiday';
          weekBadgeText = 'Holiday';
        } else if (session.status === 'cancelled') {
          weekBadgeClass = 'status-unrecorded';
          weekBadgeText = 'Cancelled';
        }

        colContentHtml += `
          <div class="week-slot-card" data-action="open-session-modal" data-session-key="${escapeHtml(session.sessionKey)}" data-date="${colKey}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}">
            <div style="display: flex; justify-content: space-between; align-items: center;">
              <span class="cal-chip-time">${session.startTime || ''}</span>
              <span class="badge ${compType === 'Lab' ? 'badge-safe' : 'badge-primary'}" style="font-size: 0.65rem; padding: 0.1rem 0.35rem;">${compType}</span>
            </div>
            <strong style="font-size: 0.85rem; color: var(--text-primary);">${escapeHtml(subName)}</strong>
            <span class="session-status-badge ${weekBadgeClass}" style="font-size: 0.65rem; padding: 0.1rem 0.4rem; align-self: flex-start;">
              ${weekBadgeText}
            </span>
          </div>
        `;
      });

      if (sessions.length === 0 && events.length === 0) {
        colContentHtml = '<div style="color: var(--text-muted); font-size: 0.78rem; text-align: center; padding: 1.5rem 0.5rem;">Free Day</div>';
      }

      columnsHtml += `
        <div class="cal-week-col ${isToday ? 'is-today' : ''} ${isHoliday && showHolidays ? 'is-holiday' : ''}">
          <div class="cal-week-col-header">
            <div class="cal-week-day-name">${DAY_NAMES[colDate.getDay()].slice(0, 3)}</div>
            <div class="cal-week-day-num">${colDate.getDate()}</div>
          </div>
          <div class="cal-week-col-body">
            ${colContentHtml}
          </div>
        </div>
      `;
    }

    weekGrid.innerHTML = columnsHtml;

    // Bind Click Events
    weekGrid.querySelectorAll('[data-action="open-session-modal"]').forEach(card => {
      card.addEventListener('click', (e) => {
        const item = e.currentTarget;
        openCalendarSessionModal(
          item.getAttribute('data-session-key'),
          item.getAttribute('data-date'),
          item.getAttribute('data-slot-id'),
          item.getAttribute('data-sub-id'),
          item.getAttribute('data-comp-id')
        );
      });
    });
  }

  /**
   * Render Day View (Preserves existing timetable slot template editor)
   */
  function renderDayView() {
    const currentDay = AppState.selectedTimetableDay;
    const tomorrow = getTomorrowDate();
    const todayDayOfWeek = new Date().getDay();
    const tomorrowDayOfWeek = tomorrow.getDay();

    // Update tab counts and active states
    for (let day = 0; day <= 6; day++) {
      const count = AppState.timetable.filter(s => Number(s.dayOfWeek) === day).length;
      const countEl = document.getElementById(`count-day-${day}`);
      if (countEl) countEl.textContent = count;

      const tabBtn = document.querySelector(`.day-tab[data-day="${day}"]`);
      if (tabBtn) {
        if (day === currentDay) {
          tabBtn.classList.add('active');
          tabBtn.setAttribute('aria-selected', 'true');
        } else {
          tabBtn.classList.remove('active');
          tabBtn.setAttribute('aria-selected', 'false');
        }
      }
    }

    // Title and relation badge
    const titleEl = document.getElementById('timetable-selected-day-title');
    const badgeEl = document.getElementById('timetable-day-relation-badge');
    if (titleEl) titleEl.textContent = `${DAY_NAMES[currentDay]} Schedule`;
    if (badgeEl) {
      if (currentDay === todayDayOfWeek) {
        badgeEl.textContent = 'Today';
        badgeEl.className = 'badge badge-primary';
      } else if (currentDay === tomorrowDayOfWeek) {
        badgeEl.textContent = 'Tomorrow (Used in Planner)';
        badgeEl.className = 'badge badge-safe';
      } else {
        badgeEl.textContent = 'Regular Day';
        badgeEl.className = 'badge badge-subtle';
      }
    }

    // Slots Grid
    const slotsGrid = document.getElementById('timetable-slots-grid');
    const emptyBox = document.getElementById('timetable-day-empty');

    const daySlots = AppState.timetable
      .filter(s => Number(s.dayOfWeek) === currentDay)
      .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));

    if (daySlots.length === 0) {
      if (slotsGrid) slotsGrid.innerHTML = '';
      if (emptyBox) emptyBox.style.display = 'flex';
      return;
    }

    if (emptyBox) emptyBox.style.display = 'none';

    if (slotsGrid) {
      slotsGrid.innerHTML = daySlots.map(slot => {
        const { subject, component } = findSubjectAndComponent(slot.componentId);
        const subName = subject ? subject.name : 'Unknown Subject';
        const compType = slot.componentType || (component ? component.type : 'Theory');
        const title = (subject && subject.components && subject.components.length > 1)
          ? `${subName} — ${compType}`
          : subName;

        const timeText = (slot.startTime && slot.endTime)
          ? `${slot.startTime} – ${slot.endTime}`
          : (slot.startTime || 'Time not set');

        return `
          <div class="slot-card" data-slot-id="${escapeHtml(slot.id)}">
            <div class="slot-card-top">
              <div>
                <h4 class="slot-card-subject">${escapeHtml(title)}</h4>
                <div class="slot-card-time">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                    <circle cx="12" cy="12" r="10"/>
                    <polyline points="12 6 12 12 16 14"/>
                  </svg>
                  <span>${escapeHtml(timeText)}</span>
                </div>
                ${slot.label ? `<div class="slot-card-room">${escapeHtml(slot.label)}</div>` : ''}
              </div>
              <span class="badge ${compType === 'Lab' ? 'badge-safe' : 'badge-primary'}">${escapeHtml(compType)}</span>
            </div>

            <div class="slot-card-actions">
              <button type="button" class="btn-icon-subtle" data-action="edit-slot" data-id="${escapeHtml(slot.id)}" title="Edit Slot" aria-label="Edit Slot">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <path d="M12 20h9"/>
                  <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
                </svg>
              </button>
              <button type="button" class="btn-icon-subtle btn-icon-danger" data-action="delete-slot" data-id="${escapeHtml(slot.id)}" title="Delete Slot" aria-label="Delete Slot">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                  <polyline points="3 6 5 6 21 6"/>
                  <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>
                </svg>
              </button>
            </div>
          </div>
        `;
      }).join('');

      // Bind slot actions
      slotsGrid.querySelectorAll('[data-action="edit-slot"]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const slotId = e.currentTarget.getAttribute('data-id');
          openEditSlotModal(slotId);
        });
      });

      slotsGrid.querySelectorAll('[data-action="delete-slot"]').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const slotId = e.currentTarget.getAttribute('data-id');
          openDeleteSlotModal(slotId);
        });
      });
    }
  }

  /* ==========================================================================
     QUICK ATTENDANCE & CALENDAR EDIT DAY MODULES
     ========================================================================== */

  /**
   * Render Dedicated Quick Attendance View
   */
  /**
   * Shared helper: build one Quick Attendance card for either Queue Mode or Single-Date Mode.
   * Displays subject name, date/day, timing, component badge, status pill, and action buttons.
   * Intentionally omits percentage, venue, and held/bunks details.
   */
  function renderQuickAttendanceCardHtml(session, options = {}) {
    const todayKey = options.todayKey || formatDateKey(new Date());
    const dateKey = session.dateKey || options.dateKey || todayKey;
    const { subject, component } = findSubjectAndComponent(session.componentId);
    const subName = subject ? subject.name : (session.subject ? session.subject.name : 'Unknown Subject');
    const compType = session.componentType || (component ? component.type : 'Theory');
    const timeStr = (session.startTime && session.endTime)
      ? `${session.startTime} - ${session.endTime}`
      : (session.startTime || 'Scheduled');

    const dateObj = parseDateKey(dateKey);
    const shortDayDate = (dateKey === todayKey)
      ? `Today • ${formatShortDate(dateObj)}`
      : `${SHORT_DAY_NAMES[dateObj.getDay()]}, ${formatShortDate(dateObj)}`;

    let statusPillHtml = '';
    if (session.status === 'cancelled') {
      statusPillHtml = `<span class="badge badge-caution quick-att-status-badge">Cancelled</span>`;
    } else if (session.status === 'holiday') {
      statusPillHtml = `<span class="badge badge-primary quick-att-status-badge">Holiday</span>`;
    } else if (session.status === 'attended') {
      statusPillHtml = `<span class="badge badge-safe quick-att-status-badge">Attended</span>`;
    } else if (session.status === 'missed') {
      statusPillHtml = `<span class="badge badge-danger quick-att-status-badge">Absent</span>`;
    } else if (session.status === 'upcoming') {
      statusPillHtml = `<span class="badge badge-subtle quick-att-status-badge">Upcoming</span>`;
    } else if (session.status === 'in_progress') {
      statusPillHtml = `<span class="badge badge-caution quick-att-status-badge">In Progress</span>`;
    } else {
      statusPillHtml = `<span class="badge badge-caution quick-att-status-badge">Pending</span>`;
    }

    const isAttended = session.status === 'attended';
    const isMissed = session.status === 'missed';
    const isInProgress = session.status === 'in_progress';
    const isUpcoming = session.status === 'upcoming';
    const cardStateClass = isAttended
      ? 'is-attended'
      : (isMissed ? 'is-absent' : (isInProgress ? 'is-in-progress' : (isUpcoming ? 'is-upcoming' : '')));
    const statusDotHtml = isAttended
      ? `<span class="att-status-dot is-attended" aria-label="Attended"></span>`
      : (isMissed
        ? `<span class="att-status-dot is-absent" aria-label="Absent"></span>`
        : (isInProgress
          ? `<span class="att-status-dot is-in-progress" aria-label="In Progress"></span>`
          : (isUpcoming ? `<span class="att-status-dot is-upcoming" aria-label="Upcoming"></span>` : '')));
    const undoBtnHtml = (isAttended || isMissed) ? `
      <button type="button" class="att-undo-pill" data-action="quick-undo" data-date="${escapeHtml(dateKey)}" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" title="Undo attendance marking">
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
        <span>Undo</span>
      </button>
    ` : '';
    const checkSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>`;
    const crossSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
    const clockSvg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>`;

    let actionsHtml = '';
    let headerStatusHtml = '';
    if (session.status === 'cancelled') {
      headerStatusHtml = `<span class="badge badge-caution">Cancelled</span>`;
    } else if (session.status === 'holiday') {
      headerStatusHtml = `<span class="badge badge-primary">Holiday</span>`;
    } else if (session.status === 'upcoming') {
      headerStatusHtml = `<span class="badge badge-subtle att-state-pill is-upcoming">Upcoming</span>`;
    } else if (session.status === 'in_progress') {
      headerStatusHtml = `<span class="badge badge-caution att-state-pill is-in-progress">In Progress</span>`;
    } else if (isAttended) {
      actionsHtml = `
        <div class="today-class-actions is-marked att-split-bar" role="group" aria-label="Attendance status">
          <button type="button" class="att-split-half is-attend is-selected" data-action="quick-attend" data-date="${escapeHtml(dateKey)}" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" aria-pressed="true" title="Marked Attended">
            ${checkSvg}<span>Attended</span>
          </button>
          <button type="button" class="att-split-half is-absent is-muted" data-action="quick-miss" data-date="${escapeHtml(dateKey)}" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" aria-pressed="false" title="Change to Absent">
            <span>Absent</span>
          </button>
        </div>
      `;
    } else if (isMissed) {
      actionsHtml = `
        <div class="today-class-actions is-marked att-split-bar" role="group" aria-label="Attendance status">
          <button type="button" class="att-split-half is-attend is-muted" data-action="quick-attend" data-date="${escapeHtml(dateKey)}" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" aria-pressed="false" title="Change to Attended">
            <span>Attended</span>
          </button>
          <button type="button" class="att-split-half is-absent is-selected" data-action="quick-miss" data-date="${escapeHtml(dateKey)}" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" aria-pressed="true" title="Marked Absent">
            ${crossSvg}<span>Absent</span>
          </button>
        </div>
      `;
    } else {
      headerStatusHtml = `<span class="badge badge-caution quick-att-status-badge">Pending</span>`;
      actionsHtml = `
        <div class="today-class-actions att-split-bar" role="group" aria-label="Mark attendance">
          <button type="button" class="att-split-half is-attend" data-action="quick-attend" data-date="${escapeHtml(dateKey)}" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" aria-pressed="false" title="Mark as Attended">
            ${checkSvg}<span>Attended</span>
          </button>
          <button type="button" class="att-split-half is-absent" data-action="quick-miss" data-date="${escapeHtml(dateKey)}" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}" aria-pressed="false" title="Mark as Absent">
            ${crossSvg}<span>Absent</span>
          </button>
        </div>
      `;
    }

    const titleInnerHtml = (() => {
      const safeText = String(subName || '');
      if (!statusDotHtml) return `<h3 class="quick-att-subject">${escapeHtml(safeText)}</h3>`;
      const parts = safeText.match(/^(.*\s)(\S+)$/);
      if (parts) {
        return `<h3 class="quick-att-subject">${escapeHtml(parts[1])}<span class="att-title-tail">${escapeHtml(parts[2])}${statusDotHtml}</span></h3>`;
      }
      return `<h3 class="quick-att-subject att-title-tail">${escapeHtml(safeText)}${statusDotHtml}</h3>`;
    })();

    return `
      <div class="quick-att-class-card att-card-modern ${cardStateClass}" data-session-key="${escapeHtml(session.sessionKey)}" data-date="${escapeHtml(dateKey)}">
        <div class="quick-att-card-main">
          <div class="quick-att-title-row att-header-grid">
            <div class="att-title-with-dot">${titleInnerHtml}</div>
            <span class="badge ${compType === 'Lab' ? 'badge-safe' : 'badge-primary'} quick-att-type att-type-pill">${escapeHtml(compType)}</span>
            <div class="att-header-slot-end">
              ${undoBtnHtml}
              ${headerStatusHtml}
            </div>
          </div>
          <div class="quick-att-schedule-row att-time-row">
            <span class="att-time-inline quick-att-time">${clockSvg}<span>${escapeHtml(timeStr)}</span></span>
            <span class="att-schedule-right">
              ${isUpcoming && String(session.label || session.venue || session.room || '').trim() ? `<span class="att-venue-inline"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg><span>${escapeHtml(String(session.label || session.venue || session.room || '').trim())}</span></span>` : ''}
              <span class="badge ${dateKey === todayKey ? 'badge-primary' : 'badge-subtle'} quick-att-day-chip">${escapeHtml(shortDayDate)}</span>
            </span>
          </div>
        </div>
        ${actionsHtml ? `<div class="quick-att-card-actions">${actionsHtml}</div>` : ''}
      </div>
    `;
  }

  /**
   * Bind Quick Attendance mark/undo/dismiss listeners on the rendered stack container.
   */
  function bindQuickAttendanceActions(stackEl, fallbackDateKey) {
    if (!stackEl) return;

    const handleStatusClick = (statusToSet) => (e) => {
      const b = e.currentTarget;
      const targetDate = b.getAttribute('data-date') || fallbackDateKey;
      const sKey = b.getAttribute('data-session-key');
      const slId = b.getAttribute('data-slot-id');
      const slObj = AppState.timetable.find(s => s.id === slId);
      const liveStatus = resolveSessionTimingStatus(targetDate, slObj, AppState.calendarSessions[sKey] || null, new Date());
      if (liveStatus === 'upcoming' || liveStatus === 'in_progress') {
        renderQuickAttendance();
        return;
      }
      setSessionAttendance(
        sKey,
        targetDate,
        slId,
        b.getAttribute('data-sub-id'),
        b.getAttribute('data-comp-id'),
        statusToSet
      );
      if (AppState.currentView !== 'quick-attendance') {
        renderQuickAttendance();
      }
    };

    stackEl.querySelectorAll('[data-action="quick-attend"]').forEach(btn => {
      btn.addEventListener('click', handleStatusClick('attended'));
    });

    stackEl.querySelectorAll('[data-action="quick-miss"]').forEach(btn => {
      btn.addEventListener('click', handleStatusClick('missed'));
    });

    stackEl.querySelectorAll('[data-action="quick-undo"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const b = e.currentTarget;
        const targetDate = b.getAttribute('data-date') || fallbackDateKey;
        setSessionAttendance(
          b.getAttribute('data-session-key'),
          targetDate,
          b.getAttribute('data-slot-id'),
          b.getAttribute('data-sub-id'),
          b.getAttribute('data-comp-id'),
          'not_recorded',
          '',
          { isUndo: true }
        );
        if (AppState.currentView !== 'quick-attendance') {
          renderQuickAttendance();
        }
      });
    });

    const undoBannerBtn = stackEl.querySelector('[data-action="quick-banner-undo"]');
    if (undoBannerBtn && AppState.lastQuickUndoAction) {
      undoBannerBtn.addEventListener('click', () => {
        const u = AppState.lastQuickUndoAction;
        if (!u) return;
        setSessionAttendance(
          u.sessionKey,
          u.dateKey,
          u.slotId,
          u.subjectId,
          u.componentId,
          u.previousStatus || 'not_recorded',
          u.previousNote || '',
          { isUndo: true }
        );
        if (AppState.currentView !== 'quick-attendance') {
          renderQuickAttendance();
        }
      });
    }

    const undoDismissBtn = stackEl.querySelector('[data-action="quick-banner-dismiss"]');
    if (undoDismissBtn) {
      undoDismissBtn.addEventListener('click', () => {
        AppState.lastQuickUndoAction = null;
        renderQuickAttendance();
      });
    }
  }

  /**
   * Render Quick Daily Attendance View:
   * - Queue Mode (default on Today): chronological Pending past lectures (oldest first) + Today's lectures
   * - Single-Date Mode: displays classes for the explicitly navigated date (e.g. via ← / →)
   */
  function renderQuickAttendance(options = {}) {
    const stackEl = document.getElementById('quick-att-classes-stack');
    const badgeDate = document.getElementById('badge-quick-att-date');
    const btnQueueReturn = document.getElementById('btn-quick-pending-queue');
    const totalEl = document.getElementById('quick-att-total-classes');
    const attEl = document.getElementById('quick-att-attended-count');
    const missEl = document.getElementById('quick-att-missed-count');
    const unmarkEl = document.getElementById('quick-att-unmarked-count');

    if (!stackEl) return;

    const now = options.now instanceof Date ? options.now : new Date();
    const todayKey = formatDateKey(now);
    const todayObj = parseDateKey(todayKey);

    if (!AppState.quickAttendanceDate) {
      AppState.quickAttendanceDate = todayKey;
    }

    const dateKey = AppState.quickAttendanceDate;
    const isQueueMode = (AppState.quickAttendanceViewMode || 'queue') === 'queue' && dateKey === todayKey;

    if (!isQueueMode) {
      const dateObj = parseDateKey(dateKey);
      if (badgeDate) {
        badgeDate.textContent = (dateKey === todayKey) ? `Today, ${formatDisplayDate(dateObj)}` : formatDisplayDate(dateObj);
      }
      if (btnQueueReturn) {
        btnQueueReturn.style.display = 'inline-flex';
      }

      const sessions = getDateSessions(dateKey, now);
      const holidayInfo = isDateHoliday(dateKey);

      let attendedCount = 0;
      let missedCount = 0;
      let unmarkedCount = 0;

      sessions.forEach(s => {
        if (s.status === 'attended') attendedCount++;
        else if (s.status === 'missed') missedCount++;
        else if (s.status !== 'cancelled' && s.status !== 'holiday') unmarkedCount++;
      });

      if (totalEl) totalEl.textContent = sessions.length;
      if (attEl) attEl.textContent = attendedCount;
      if (missEl) missEl.textContent = missedCount;
      if (unmarkEl) unmarkEl.textContent = unmarkedCount;

      if (holidayInfo.isHoliday) {
        stackEl.innerHTML = `
          <div class="empty-state-today card" style="padding: 2.5rem 1rem;">
            <span class="empty-today-emoji">🎉</span>
            <h4>${escapeHtml(holidayInfo.event ? holidayInfo.event.title : 'Academic Holiday')}</h4>
            <p>Classes are suspended on this day. Enjoy your holiday!</p>
          </div>
        `;
        return;
      }

      if (sessions.length === 0) {
        stackEl.innerHTML = `
          <div class="empty-state-today card" style="padding: 2.5rem 1rem;">
            <span class="empty-today-emoji">☕</span>
            <h4>No classes. Enjoy the silence.</h4>
            <p>No classes scheduled for ${escapeHtml(formatDisplayDate(dateObj))}.</p>
          </div>
        `;
        return;
      }

      stackEl.innerHTML = sessions.map(session => renderQuickAttendanceCardHtml(session, { dateKey, todayKey, isQueueMode: false })).join('');
      bindQuickAttendanceActions(stackEl, dateKey);
      return;
    }

    // Queue Mode: chronological oldest-first pending past dates + Today's schedule
    if (btnQueueReturn) {
      btnQueueReturn.style.display = 'none';
    }

    const pendingData = getPendingAttendanceSessions({ now });
    const pastGroups = pendingData.dateGroups.filter(g => g.dateKey < todayKey);
    const seenSessionKeys = new Set();
    pastGroups.forEach(g => g.sessions.forEach(s => seenSessionKeys.add(s.sessionKey)));

    const todaySessions = getDateSessions(todayKey, now).filter(s => {
      if (!s || !s.sessionKey || seenSessionKeys.has(s.sessionKey)) return false;
      seenSessionKeys.add(s.sessionKey);
      return true;
    });
    const todayHoliday = isDateHoliday(todayKey);

    let todayAttended = 0;
    let todayMissed = 0;
    let todayUnmarked = 0;
    let todayPendingCount = 0;
    let todayInProgressCount = 0;
    let todayUpcomingCount = 0;
    todaySessions.forEach(s => {
      if (s.status === 'attended') todayAttended++;
      else if (s.status === 'missed') todayMissed++;
      else if (s.status === 'in_progress') {
        todayInProgressCount++;
        todayUnmarked++;
      } else if (s.status === 'upcoming') {
        todayUpcomingCount++;
        todayUnmarked++;
      } else if (s.status !== 'cancelled' && s.status !== 'holiday') {
        todayPendingCount++;
        todayUnmarked++;
      }
    });

    const showTodayHolidayCard = todayHoliday.isHoliday && todayAttended === 0 && todayMissed === 0;
    const pastPendingCount = pendingData.pastPending.length;
    const totalQueueClasses = pastPendingCount + (showTodayHolidayCard ? 0 : todaySessions.length);
    const totalPendingCount = pastPendingCount + todayPendingCount;
    const totalUnmarkedCount = pastPendingCount + todayUnmarked;

    if (totalEl) totalEl.textContent = totalQueueClasses;
    if (attEl) attEl.textContent = todayAttended;
    if (missEl) missEl.textContent = todayMissed;
    if (unmarkEl) unmarkEl.textContent = totalPendingCount > 0 || pastPendingCount > 0 ? totalPendingCount : todayUnmarked;

    if (badgeDate) {
      if (pastPendingCount > 0) {
        badgeDate.textContent = `${totalPendingCount} Pending (${pastGroups.length} past ${pastGroups.length === 1 ? 'day' : 'days'} + Today)`;
      } else {
        badgeDate.textContent = `Today, ${formatDisplayDate(todayObj)}`;
      }
    }

    const displayGroups = pastGroups.map(g => ({
      dateKey: g.dateKey,
      isToday: false,
      headingText: g.displayDate,
      badgeText: `${g.sessions.length} Pending`,
      badgeClass: 'badge-caution',
      sessions: g.sessions
    }));

    if (showTodayHolidayCard && pastGroups.length > 0) {
      displayGroups.push({
        dateKey: todayKey,
        isToday: true,
        headingText: `${formatDisplayDate(todayObj)} (Today)`,
        badgeText: todayHoliday.event ? todayHoliday.event.title : 'Holiday',
        badgeClass: 'badge-holiday',
        isHolidayCard: true,
        holidayTitle: todayHoliday.event ? todayHoliday.event.title : 'Academic Holiday',
        sessions: []
      });
    } else if (todaySessions.length > 0) {
      let todayBadgeText = `${todayPendingCount} Pending`;
      let todayBadgeClass = 'badge-caution';
      if (todayHoliday.isHoliday) {
        todayBadgeText = todayHoliday.event ? todayHoliday.event.title : 'Holiday';
        todayBadgeClass = 'badge-holiday';
      } else if (todayPendingCount > 0) {
        todayBadgeText = `${todayPendingCount} Pending`;
        todayBadgeClass = 'badge-caution';
      } else if (todayInProgressCount > 0) {
        todayBadgeText = 'In Progress';
        todayBadgeClass = 'badge-caution';
      } else if (todayUpcomingCount > 0) {
        todayBadgeText = 'Upcoming';
        todayBadgeClass = 'badge-subtle';
      } else if (todayUnmarked === 0) {
        todayBadgeText = 'All Marked';
        todayBadgeClass = 'badge-safe';
      }

      displayGroups.push({
        dateKey: todayKey,
        isToday: true,
        headingText: `${formatDisplayDate(todayObj)} (Today)`,
        badgeText: todayBadgeText,
        badgeClass: todayBadgeClass,
        sessions: todaySessions
      });
    }

    let undoBannerHtml = '';
    const lastUndo = AppState.lastQuickUndoAction;
    const currentUndoSession = lastUndo ? AppState.calendarSessions[lastUndo.sessionKey] : null;
    if (lastUndo && lastUndo.dateKey < todayKey && currentUndoSession && currentUndoSession.status === lastUndo.newStatus) {
      const actionVerb = lastUndo.newStatus === 'missed' ? 'Absent' : 'Attended';
      undoBannerHtml = `
        <div class="quick-att-undo-banner" role="status">
          <span class="quick-att-undo-text">Marked <strong>${escapeHtml(lastUndo.label)}</strong> (${escapeHtml(lastUndo.dateLabel)}) as ${actionVerb}</span>
          <div class="quick-att-undo-actions">
            <button type="button" class="btn-undo-action" data-action="quick-banner-undo">Undo</button>
            <button type="button" class="btn btn-ghost btn-xs" data-action="quick-banner-dismiss" aria-label="Dismiss">✕</button>
          </div>
        </div>
      `;
    }

    if (displayGroups.length === 0) {
      const emptyMessage = todayHoliday.isHoliday
        ? `Classes are suspended today (${todayHoliday.event ? todayHoliday.event.title : 'Holiday'}), and you have no pending past lectures.`
        : 'All past attendance is caught up and there are no classes scheduled today.';
      stackEl.innerHTML = undoBannerHtml + `
        <div class="empty-state-today card" style="padding: 2.5rem 1rem;">
          <span class="empty-today-emoji">${todayHoliday.isHoliday ? '🎉' : '✅'}</span>
          <h4>${todayHoliday.isHoliday ? escapeHtml(todayHoliday.event ? todayHoliday.event.title : 'Academic Holiday') : 'All Caught Up!'}</h4>
          <p>${escapeHtml(emptyMessage)}</p>
        </div>
      `;
      bindQuickAttendanceActions(stackEl, todayKey);
      return;
    }

    const groupsHtml = displayGroups.map(group => `
      <div class="quick-att-date-group ${group.isToday ? 'is-today-group' : 'is-past-pending-group'}" data-group-date="${escapeHtml(group.dateKey)}">
        <div class="quick-att-date-heading">
          <span class="quick-att-date-heading-title">${escapeHtml(group.headingText)}</span>
          <span class="badge ${group.badgeClass} quick-att-group-badge">${escapeHtml(group.badgeText)}</span>
        </div>
        <div class="quick-att-group-cards">
          ${group.isHolidayCard
            ? `<div class="empty-state-today card" style="padding: 1.5rem 1rem;"><span class="empty-today-emoji">🎉</span><h4>${escapeHtml(group.holidayTitle || 'Academic Holiday')}</h4><p>Classes are suspended today. No attendance penalty applies.</p></div>`
            : group.sessions.map(session => renderQuickAttendanceCardHtml(session, { dateKey: group.dateKey, todayKey, isQueueMode: true })).join('')}
        </div>
      </div>
    `).join('');

    stackEl.innerHTML = undoBannerHtml + groupsHtml;
    bindQuickAttendanceActions(stackEl, todayKey);
  }

  /**
   * Open Edit Calendar Day Modal
   */
  function openEditCalendarDayModal() {
    const modal = document.getElementById('modal-edit-calendar-day');
    if (!modal) return;

    if (!AppState.calendarSelectedDate) {
      AppState.calendarSelectedDate = formatDateKey(new Date());
    }

    const dateKey = AppState.calendarSelectedDate;
    const dateObj = parseDateKey(dateKey);

    const dateDisplay = document.getElementById('edit-day-date-display');
    if (dateDisplay) {
      dateDisplay.textContent = formatDisplayDate(dateObj);
    }

    const warningEl = document.getElementById('edit-day-attendance-warning');
    const sessions = getDateSessions(dateKey);
    const hasRecorded = sessions.some(s => s.status === 'attended' || s.status === 'missed');
    if (warningEl) {
      warningEl.style.display = hasRecorded ? 'block' : 'none';
    }

    // Populate Tab 2 classes list
    const classesListEl = document.getElementById('edit-day-classes-list');
    if (classesListEl) {
      if (sessions.length === 0) {
        classesListEl.innerHTML = `<p style="font-size: 0.85rem; color: var(--text-secondary);">No classes scheduled on this day.</p>`;
      } else {
        classesListEl.innerHTML = sessions.map(session => {
          const { subject, component } = findSubjectAndComponent(session.componentId);
          const subName = subject ? subject.name : 'Unknown Subject';
          const compType = session.componentType || (component ? component.type : 'Theory');
          const isCancelled = session.status === 'cancelled';

          return `
            <div class="edit-day-class-row">
              <div>
                <strong>${escapeHtml(subName)}</strong>
                <span class="badge ${compType === 'Lab' ? 'badge-safe' : 'badge-primary'}" style="font-size: 0.65rem; margin-left: 0.35rem;">${escapeHtml(compType)}</span>
                <div style="font-size: 0.78rem; color: var(--text-secondary); margin-top: 0.2rem;">⏱ ${escapeHtml(session.startTime)} – ${escapeHtml(session.endTime)}</div>
              </div>
              <div>
                ${isCancelled ? `
                  <button type="button" class="btn btn-outline btn-xs" data-action="edit-day-restore-class" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}">Restore Class</button>
                ` : `
                  <button type="button" class="btn btn-outline btn-xs" style="color: var(--color-danger); border-color: rgba(239, 68, 68, 0.4);" data-action="edit-day-cancel-class" data-session-key="${escapeHtml(session.sessionKey)}" data-slot-id="${escapeHtml(session.slotId)}" data-sub-id="${escapeHtml(session.subjectId)}" data-comp-id="${escapeHtml(session.componentId)}">Cancel Class</button>
                `}
              </div>
            </div>
          `;
        }).join('');

        classesListEl.querySelectorAll('[data-action="edit-day-cancel-class"]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            const b = e.currentTarget;
            setSessionAttendance(
              b.getAttribute('data-session-key'),
              dateKey,
              b.getAttribute('data-slot-id'),
              b.getAttribute('data-sub-id'),
              b.getAttribute('data-comp-id'),
              'cancelled',
              'Cancelled for this date'
            );
            openEditCalendarDayModal();
          });
        });

        classesListEl.querySelectorAll('[data-action="edit-day-restore-class"]').forEach(btn => {
          btn.addEventListener('click', (e) => {
            const b = e.currentTarget;
            setSessionAttendance(
              b.getAttribute('data-session-key'),
              dateKey,
              b.getAttribute('data-slot-id'),
              b.getAttribute('data-sub-id'),
              b.getAttribute('data-comp-id'),
              'not_recorded',
              'Restored class'
            );
            openEditCalendarDayModal();
          });
        });
      }
    }

    openModal(modal);
  }

  function handleApplyUnexpectedHoliday() {
    const dateKey = AppState.calendarSelectedDate;
    if (!dateKey) return;

    const titleInput = document.getElementById('edit-day-holiday-title');
    const notesInput = document.getElementById('edit-day-holiday-notes');
    const holidayTitle = (titleInput && titleInput.value.trim()) ? titleInput.value.trim() : 'Unexpected Holiday';
    const holidayNotes = notesInput ? notesInput.value.trim() : '';

    // Capture scheduled sessions before adding the holiday event
    const daySessions = getDateSessions(dateKey);

    // Reuse existing single-day unexpected holiday for this date to avoid duplicates
    const existingUnexpected = (AppState.academicEvents || []).find(e =>
      e &&
      e.holidayType === 'unexpected' &&
      e.category === 'college_holiday' &&
      e.date === dateKey &&
      (e.endDate || e.date) === dateKey
    );

    let eventId;
    if (existingUnexpected) {
      eventId = existingUnexpected.id;
      existingUnexpected.title = holidayTitle;
      existingUnexpected.notes = holidayNotes || 'Unexpected holiday';
      existingUnexpected.isHoliday = true;
    } else {
      eventId = generateId();
      AppState.academicEvents.push({
        id: eventId,
        title: holidayTitle,
        category: 'college_holiday',
        date: dateKey,
        endDate: dateKey,
        notes: holidayNotes || 'Unexpected holiday',
        isHoliday: true,
        holidayType: 'unexpected'
      });
    }

    // Suspend only unrecorded scheduled sessions; strictly preserve recorded attendance
    // and individually cancelled sessions.
    let cancelledCount = 0;
    let preservedRecordedCount = 0;

    daySessions.forEach(s => {
      const existingRec = AppState.calendarSessions[s.sessionKey] || null;
      const effectiveStatus = existingRec && existingRec.status ? existingRec.status : s.status;

      if (effectiveStatus === 'attended' || effectiveStatus === 'missed') {
        preservedRecordedCount++;
        return;
      }
      if (effectiveStatus === 'cancelled') {
        return;
      }

      setSessionAttendance(
        s.sessionKey,
        dateKey,
        s.slotId,
        s.subjectId,
        s.componentId,
        'cancelled',
        `Holiday: ${holidayTitle}`,
        {
          silent: true,
          skipUndo: true,
          preserveRecorded: true,
          cancelledByHolidayEventId: eventId
        }
      );
      cancelledCount++;
    });

    reconcileDailySessions();
    saveStateToStorage();
    closeModal(document.getElementById('modal-edit-calendar-day'));
    renderApp();

    if (preservedRecordedCount > 0) {
      showToast(
        `Marked ${holidayTitle} on ${dateKey}. ${cancelledCount} unrecorded ${cancelledCount === 1 ? 'class' : 'classes'} suspended; ${preservedRecordedCount} recorded ${preservedRecordedCount === 1 ? 'class' : 'classes'} preserved.`,
        'caution'
      );
    } else {
      showToast(`Marked ${holidayTitle} on ${dateKey}. Classes suspended.`, 'caution');
    }
  }

  function handleRestoreNormalDay() {
    const dateKey = AppState.calendarSelectedDate;
    if (!dateKey) return;

    // Remove ONLY single-day unexpected holiday entries targeting this exact date.
    // Never remove public holidays, manual college holidays, or multi-day ranges spanning this date.
    const removedEventIds = new Set();
    const removedHolidayTitles = new Set();
    const nextEvents = [];

    (AppState.academicEvents || []).forEach(e => {
      if (!e) return;
      const start = e.date;
      const end = e.endDate || e.date;
      const isSingleDayUnexpected =
        e.holidayType === 'unexpected' &&
        e.category === 'college_holiday' &&
        start === dateKey &&
        end === dateKey;

      if (isSingleDayUnexpected) {
        if (e.id) removedEventIds.add(e.id);
        if (e.title) removedHolidayTitles.add(`Holiday: ${e.title}`);
      } else {
        nextEvents.push(e);
      }
    });

    const removedCount = (AppState.academicEvents || []).length - nextEvents.length;
    AppState.academicEvents = nextEvents;

    // Restore ONLY sessions cancelled by the removed unexpected-holiday operation(s).
    // Preserve recorded attendance (attended/missed) and individually cancelled sessions.
    const restoredSessionCount = restoreSessionsCancelledByHolidayEvents(
      removedEventIds,
      removedHolidayTitles,
      { dateKey }
    );

    const remainingHoliday = isDateHoliday(dateKey);

    reconcileDailySessions();
    saveStateToStorage();
    closeModal(document.getElementById('modal-edit-calendar-day'));
    renderApp();

    if (removedCount === 0 && restoredSessionCount === 0) {
      if (remainingHoliday.isHoliday) {
        showToast(
          `No unexpected holiday to remove on ${dateKey}. "${remainingHoliday.event?.title || 'Holiday'}" remains active.`,
          'info'
        );
      } else {
        showToast(`No unexpected holiday found to restore on ${dateKey}.`, 'info');
      }
    } else if (remainingHoliday.isHoliday) {
      showToast(
        `Removed unexpected holiday on ${dateKey}. "${remainingHoliday.event?.title || 'Holiday'}" still applies.`,
        'info'
      );
    } else {
      showToast(`Restored normal timetable for ${dateKey}.`, 'safe');
    }
  }

  /* ==========================================================================
     SETUP WIZARD MODULE (Guided 5-Step Onboarding)
     ========================================================================== */
  const SetupWizardState = {
    currentStep: 1,
    subjects: [], // [{ id, name, type, components: [...] }]
    slots: [],    // [{ id, subjectId, componentId, componentType, dayOfWeek, startTime, endTime, label }]
    slotUndoStack: [],
    editingSlotId: null,
    includesTodayCompleted: true,
    semester: { startDate: '', endDate: '' }
  };

  function openSetupWizard() {
    const modal = document.getElementById('modal-setup-wizard');
    if (!modal) return;

    // Initialize SetupWizardState
    if (AppState.subjects && AppState.subjects.length > 0) {
      SetupWizardState.subjects = JSON.parse(JSON.stringify(AppState.subjects));
    } else {
      SetupWizardState.subjects = [];
    }

    if (AppState.timetable && AppState.timetable.length > 0) {
      SetupWizardState.slots = JSON.parse(JSON.stringify(AppState.timetable));
    } else {
      SetupWizardState.slots = [];
    }

    SetupWizardState.slotUndoStack = [];
    SetupWizardState.editingSlotId = null;
    SetupWizardState.includesTodayCompleted = true;

    const defaultSem = getDefaultSemesterDates();
    SetupWizardState.semester = {
      startDate: (AppState.semesterSettings && AppState.semesterSettings.startDate) || defaultSem.startDate,
      endDate: (AppState.semesterSettings && AppState.semesterSettings.endDate) || defaultSem.endDate
    };

    goToSetupStep(1);
    openModal(modal);
  }

  function closeSetupWizard() {
    closeModal(document.getElementById('modal-setup-wizard'));
  }

  function goToSetupStep(stepNum) {
    // Validation before leaving current step when moving forward
    if (stepNum > SetupWizardState.currentStep) {
      if (SetupWizardState.currentStep === 1) {
        if (SetupWizardState.subjects.length === 0) {
          const err = document.getElementById('setup-err-step1');
          if (err) err.style.display = 'block';
          return;
        }
      } else if (SetupWizardState.currentStep === 2) {
        // Collect attendance input values from step 2
        let hasErr = false;
        SetupWizardState.subjects.forEach(sub => {
          sub.components.forEach(comp => {
            const totalInp = document.getElementById(`setup-total-${comp.id}`);
            const attInp = document.getElementById(`setup-att-${comp.id}`);
            const missInp = document.getElementById(`setup-miss-${comp.id}`);
            if (totalInp && attInp && missInp) {
              const rawTotal = parseInt(totalInp.value, 10);
              const rawAtt = parseInt(attInp.value, 10);
              const rawMiss = parseInt(missInp.value, 10);
              if (
                isNaN(rawTotal) || rawTotal < 1 ||
                isNaN(rawAtt) || rawAtt < 0 ||
                isNaN(rawMiss) || rawMiss < 0 ||
                (rawAtt + rawMiss > rawTotal)
              ) {
                hasErr = true;
              } else {
                comp.totalClasses = rawTotal;
                comp.totalSemesterClasses = rawTotal;
                comp.requiredPercentage = comp.requiredPercentage || 75;
                comp.attended = rawAtt;
                comp.missed = rawMiss;
                comp.conducted = rawAtt + rawMiss;
              }
            }
          });
        });
        const err = document.getElementById('setup-err-step2');
        if (hasErr) {
          if (err) err.style.display = 'block';
          return;
        } else if (err) {
          err.style.display = 'none';
        }
        const incTodayChk = document.getElementById('setup-includes-today-completed');
        if (incTodayChk) {
          SetupWizardState.includesTodayCompleted = Boolean(incTodayChk.checked);
        }
      } else if (SetupWizardState.currentStep === 3) {
        if (SetupWizardState.slots.length === 0) {
          const err = document.getElementById('setup-err-step3');
          if (err) err.style.display = 'block';
          return;
        }
      } else if (SetupWizardState.currentStep === 4) {
        const startInp = document.getElementById('setup-semester-start');
        const endInp = document.getElementById('setup-semester-end');
        const sVal = startInp ? startInp.value.trim() : '';
        const eVal = endInp ? endInp.value.trim() : '';
        let hasErr = false;
        const errS = document.getElementById('setup-err-sem-start');
        const errE = document.getElementById('setup-err-sem-end');
        if (!sVal) {
          if (errS) errS.style.display = 'block';
          hasErr = true;
        } else if (errS) errS.style.display = 'none';

        if (!eVal || eVal <= sVal) {
          if (errE) errE.style.display = 'block';
          hasErr = true;
        } else if (errE) errE.style.display = 'none';

        if (hasErr) return;

        SetupWizardState.semester.startDate = sVal;
        SetupWizardState.semester.endDate = eVal;
      }
    }

    if (SetupWizardState.currentStep === 3 && stepNum !== 3) {
      SetupWizardState.editingSlotId = null;
    }

    SetupWizardState.currentStep = stepNum;

    // Update Stepper Navigation UI
    document.querySelectorAll('.setup-step').forEach(st => {
      const s = parseInt(st.getAttribute('data-step'), 10);
      if (s === stepNum) {
        st.classList.add('active');
        st.classList.remove('completed');
        if (typeof st.scrollIntoView === 'function') {
          st.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        }
      } else if (s < stepNum) {
        st.classList.remove('active');
        st.classList.add('completed');
      } else {
        st.classList.remove('active');
        st.classList.remove('completed');
      }
    });

    // Update Panels
    document.querySelectorAll('.setup-panel').forEach(p => p.classList.remove('active'));
    const activePanel = document.getElementById(`setup-panel-${stepNum}`);
    if (activePanel) activePanel.classList.add('active');

    // Update Footer Buttons
    const btnBack = document.getElementById('btn-setup-back');
    const btnNext = document.getElementById('btn-setup-next');
    const btnComplete = document.getElementById('btn-setup-complete');

    if (btnBack) btnBack.style.display = (stepNum > 1) ? 'inline-flex' : 'none';
    if (btnNext) {
      btnNext.style.display = (stepNum < 5) ? 'inline-flex' : 'none';
      btnNext.textContent = `Continue to Step ${stepNum + 1} →`;
    }
    if (btnComplete) {
      btnComplete.style.display = (stepNum === 5) ? 'inline-flex' : 'none';
    }

    // Render Step Content
    if (stepNum === 1) renderSetupStep1();
    else if (stepNum === 2) renderSetupStep2();
    else if (stepNum === 3) renderSetupStep3();
    else if (stepNum === 4) renderSetupStep4();
    else if (stepNum === 5) renderSetupStep5();
  }

  function renderSetupStep1() {
    const listEl = document.getElementById('setup-subjects-list');
    const errEl = document.getElementById('setup-err-step1');
    if (!listEl) return;
    if (errEl) errEl.style.display = 'none';

    if (SetupWizardState.subjects.length === 0) {
      listEl.innerHTML = `<div style="text-align: center; padding: 1.5rem; color: var(--text-secondary); font-size: 0.85rem;">No subjects added yet. Add your courses above.</div>`;
      return;
    }

    listEl.innerHTML = SetupWizardState.subjects.map((sub, idx) => {
      const compBadges = sub.components.map(c => `
        <span class="badge ${c.type === 'Lab' ? 'badge-safe' : 'badge-primary'}" style="font-size: 0.68rem;">
          ${escapeHtml(c.type)} (${c.requiredPercentage}%)
        </span>
      `).join(' ');

      return `
        <div class="setup-sub-card">
          <div>
            <strong style="color: var(--text-primary); font-size: 0.95rem;">${escapeHtml(sub.name)}</strong>
            <div style="margin-top: 0.25rem; display: flex; gap: 0.35rem;">${compBadges}</div>
          </div>
          <div>
            <button type="button" class="btn btn-ghost-danger-xs" data-action="remove-setup-sub" data-idx="${idx}" title="Remove Subject">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
            </button>
          </div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-action="remove-setup-sub"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const idx = parseInt(e.currentTarget.getAttribute('data-idx'), 10);
        const removed = SetupWizardState.subjects.splice(idx, 1)[0];
        if (removed) {
          SetupWizardState.slots = SetupWizardState.slots.filter(s => s.subjectId !== removed.id);
          SetupWizardState.slotUndoStack = (SetupWizardState.slotUndoStack || []).map(snap =>
            snap.filter(s => s.subjectId !== removed.id)
          );
          if (SetupWizardState.editingSlotId) {
            const stillExists = SetupWizardState.slots.some(s => s.id === SetupWizardState.editingSlotId);
            if (!stillExists) SetupWizardState.editingSlotId = null;
          }
        }
        renderSetupStep1();
      });
    });
  }

  function renderSetupStep2() {
    const listEl = document.getElementById('setup-attendance-list');
    const errEl = document.getElementById('setup-err-step2');
    if (!listEl) return;
    if (errEl) errEl.style.display = 'none';

    listEl.innerHTML = SetupWizardState.subjects.map(sub => {
      const compRows = sub.components.map(c => {
        return `
          <div class="setup-comp-box">
            <div style="display: flex; align-items: center; margin-bottom: 0.5rem;">
              <span class="badge ${c.type === 'Lab' ? 'badge-safe' : 'badge-primary'}">${escapeHtml(c.type)} Component</span>
            </div>
            <div class="form-row">
              <div class="form-group flex-1">
                <label class="form-label" style="font-size: 0.75rem;">Total Planned</label>
                <input type="number" id="setup-total-${c.id}" class="form-control" value="${c.totalClasses || 40}" min="1" max="200">
              </div>
              <div class="form-group flex-1">
                <label class="form-label" style="font-size: 0.75rem;">Attended</label>
                <input type="number" id="setup-att-${c.id}" class="form-control" value="${c.attended || 0}" min="0" max="200">
              </div>
              <div class="form-group flex-1">
                <label class="form-label" style="font-size: 0.75rem;">Missed</label>
                <input type="number" id="setup-miss-${c.id}" class="form-control" value="${c.missed || 0}" min="0" max="200">
              </div>
            </div>
          </div>
        `;
      }).join('');

      return `
        <div class="setup-att-card">
          <strong style="font-size: 0.95rem; color: var(--text-primary);">${escapeHtml(sub.name)}</strong>
          ${compRows}
        </div>
      `;
    }).join('');

    const incTodayWrap = document.getElementById('setup-includes-today-wrap');
    const incTodayChk = document.getElementById('setup-includes-today-completed');
    const syncIncludesTodayVisibility = () => {
      if (!incTodayWrap) return;
      let hasInitialCounts = false;
      SetupWizardState.subjects.forEach(sub => {
        (sub.components || []).forEach(c => {
          const attEl = document.getElementById(`setup-att-${c.id}`);
          const missEl = document.getElementById(`setup-miss-${c.id}`);
          const attVal = attEl ? Math.max(0, parseInt(attEl.value, 10) || 0) : Math.max(0, Number(c.attended) || 0);
          const missVal = missEl ? Math.max(0, parseInt(missEl.value, 10) || 0) : Math.max(0, Number(c.missed) || 0);
          if (attVal + missVal > 0) hasInitialCounts = true;
        });
      });
      incTodayWrap.hidden = !hasInitialCounts;
    };

    if (incTodayChk) {
      incTodayChk.checked = SetupWizardState.includesTodayCompleted !== false;
      incTodayChk.onchange = () => {
        SetupWizardState.includesTodayCompleted = Boolean(incTodayChk.checked);
      };
    }
    SetupWizardState.subjects.forEach(sub => {
      (sub.components || []).forEach(c => {
        const attEl = document.getElementById(`setup-att-${c.id}`);
        const missEl = document.getElementById(`setup-miss-${c.id}`);
        if (attEl && attEl.addEventListener) attEl.addEventListener('input', syncIncludesTodayVisibility);
        if (missEl && missEl.addEventListener) missEl.addEventListener('input', syncIncludesTodayVisibility);
      });
    });
    syncIncludesTodayVisibility();
  }

  function calculateEndTime(startTimeStr, componentType) {
    if (!startTimeStr || typeof startTimeStr !== 'string') return '09:40';
    const match = startTimeStr.match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return '09:40';

    const startH = parseInt(match[1], 10);
    const startM = parseInt(match[2], 10);
    if (isNaN(startH) || isNaN(startM)) return '09:40';

    // Theory: 40 minutes, Lab: 1 hr 40 mins (100 minutes)
    const isLab = String(componentType || '').trim().toLowerCase() === 'lab';
    const durationMinutes = isLab ? 100 : 40;

    const totalMinutes = startM + durationMinutes;
    const addHours = Math.floor(totalMinutes / 60);
    const endMinutes = totalMinutes % 60;
    const endHours = (startH + addHours) % 24;

    const hStr = String(endHours).padStart(2, '0');
    const mStr = String(endMinutes).padStart(2, '0');
    return `${hStr}:${mStr}`;
  }

  function getSelectedSetupComponentType() {
    const subSelect = document.getElementById('setup-slot-subject');
    if (!subSelect || !subSelect.value) return 'Theory';
    const parts = subSelect.value.split('::');
    if (parts.length >= 3 && parts[2]) {
      return parts[2];
    }
    const sub = SetupWizardState.subjects.find(s => s.id === parts[0]);
    if (sub && sub.components) {
      const comp = sub.components.find(c => c.id === parts[1]);
      if (comp && comp.type) return comp.type;
    }
    return 'Theory';
  }

  function autoCalculateSetupSlotEndTime() {
    const startInp = document.getElementById('setup-slot-start');
    const endInp = document.getElementById('setup-slot-end');
    if (!startInp || !endInp) return;
    const startVal = startInp.value;
    if (!startVal) return;

    const compType = getSelectedSetupComponentType();
    endInp.value = calculateEndTime(startVal, compType);

    const overlapErr = document.getElementById('setup-slot-overlap-err');
    if (overlapErr) overlapErr.style.display = 'none';
  }

  function pushSetupSlotUndo() {
    if (!Array.isArray(SetupWizardState.slotUndoStack)) {
      SetupWizardState.slotUndoStack = [];
    }
    SetupWizardState.slotUndoStack.push(JSON.parse(JSON.stringify(SetupWizardState.slots)));
    if (SetupWizardState.slotUndoStack.length > 25) {
      SetupWizardState.slotUndoStack.shift();
    }
  }

  function undoSetupSlotChange() {
    if (!SetupWizardState.slotUndoStack || SetupWizardState.slotUndoStack.length === 0) return;
    SetupWizardState.slots = SetupWizardState.slotUndoStack.pop();
    SetupWizardState.editingSlotId = null;
    const overlapErr = document.getElementById('setup-slot-overlap-err');
    if (overlapErr) overlapErr.style.display = 'none';
    renderSetupStep3();
  }

  function startEditSetupSlot(slotId) {
    const slot = SetupWizardState.slots.find(s => s.id === slotId);
    if (!slot) return;
    SetupWizardState.editingSlotId = slot.id;

    const daySelect = document.getElementById('setup-slot-day');
    const subSelect = document.getElementById('setup-slot-subject');
    const startInp = document.getElementById('setup-slot-start');
    const endInp = document.getElementById('setup-slot-end');
    const overlapErr = document.getElementById('setup-slot-overlap-err');

    if (daySelect) daySelect.value = String(slot.dayOfWeek);
    if (subSelect) {
      subSelect.value = `${slot.subjectId}::${slot.componentId}::${slot.componentType}`;
    }
    if (startInp) startInp.value = slot.startTime || '09:00';
    if (endInp) {
      endInp.value = slot.endTime || calculateEndTime(slot.startTime || '09:00', slot.componentType);
    }
    if (overlapErr) overlapErr.style.display = 'none';

    renderSetupStep3({ skipAutoEndTime: true });
    if (startInp && typeof startInp.focus === 'function') startInp.focus();
  }

  function cancelEditSetupSlot() {
    SetupWizardState.editingSlotId = null;
    const overlapErr = document.getElementById('setup-slot-overlap-err');
    if (overlapErr) overlapErr.style.display = 'none';
    renderSetupStep3();
  }

  function deleteSetupSlot(slotId) {
    const exists = SetupWizardState.slots.some(s => s.id === slotId);
    if (!exists) return;
    pushSetupSlotUndo();
    if (SetupWizardState.editingSlotId === slotId) {
      SetupWizardState.editingSlotId = null;
    }
    SetupWizardState.slots = SetupWizardState.slots.filter(s => s.id !== slotId);
    renderSetupStep3();
  }

  function renderSetupStep3(options = {}) {
    const listEl = document.getElementById('setup-timetable-list');
    const selectEl = document.getElementById('setup-slot-subject');
    const errEl = document.getElementById('setup-err-step3');
    const btnAddSlot = document.getElementById('btn-setup-add-slot');
    const btnCancelEdit = document.getElementById('btn-setup-cancel-edit');
    if (errEl) errEl.style.display = 'none';

    const editingSlot = SetupWizardState.editingSlotId
      ? SetupWizardState.slots.find(s => s.id === SetupWizardState.editingSlotId)
      : null;
    if (SetupWizardState.editingSlotId && !editingSlot) {
      SetupWizardState.editingSlotId = null;
    }

    if (btnAddSlot) {
      btnAddSlot.textContent = editingSlot ? 'Save Changes' : '+ Add Slot';
    }
    if (btnCancelEdit) {
      btnCancelEdit.style.display = editingSlot ? 'inline-flex' : 'none';
    }

    if (selectEl) {
      const prevVal = selectEl.value;
      let opts = '';
      SetupWizardState.subjects.forEach(sub => {
        sub.components.forEach(c => {
          opts += `<option value="${sub.id}::${c.id}::${c.type}">${escapeHtml(sub.name)} — ${c.type}</option>`;
        });
      });
      selectEl.innerHTML = opts;

      const targetVal = editingSlot
        ? `${editingSlot.subjectId}::${editingSlot.componentId}::${editingSlot.componentType}`
        : prevVal;
      if (targetVal && selectEl.querySelector && selectEl.querySelector(`option[value="${targetVal}"]`)) {
        selectEl.value = targetVal;
      } else if (editingSlot) {
        selectEl.value = targetVal;
      }
    }

    // Auto-calculate end time immediately when entering Step 3 or adding slots (never clobber edited slot end time)
    if (!options.skipAutoEndTime && !editingSlot) {
      autoCalculateSetupSlotEndTime();
    }

    if (!listEl) return;

    const canUndo = Array.isArray(SetupWizardState.slotUndoStack) && SetupWizardState.slotUndoStack.length > 0;
    const undoBtnHtml = canUndo
      ? `<button type="button" class="btn btn-outline btn-xs" id="btn-setup-undo-slot" data-action="undo-setup-slot" title="Undo last change">↶ Undo</button>`
      : '';

    const toolbarHtml = (SetupWizardState.slots.length > 0 || canUndo)
      ? `
        <div class="setup-timetable-toolbar">
          <span class="setup-timetable-count">${SetupWizardState.slots.length} weekly ${SetupWizardState.slots.length === 1 ? 'slot' : 'slots'} configured</span>
          ${undoBtnHtml}
        </div>
      `
      : '';

    if (SetupWizardState.slots.length === 0) {
      listEl.innerHTML = `
        ${toolbarHtml}
        <div style="text-align: center; padding: 1.5rem; color: var(--text-secondary); font-size: 0.85rem;">No recurring slots added yet. Add your weekly schedule above.</div>
      `;
    } else {
      const days = [1, 2, 3, 4, 5, 6];
      const dayGroupsHtml = days.map(d => {
        const daySlots = SetupWizardState.slots
          .filter(s => Number(s.dayOfWeek) === d)
          .sort((a, b) => (a.startTime || '').localeCompare(b.startTime || ''));

        if (daySlots.length === 0) return '';

        const slotPills = daySlots.map((s) => {
          const sub = SetupWizardState.subjects.find(sub => sub.id === s.subjectId);
          const subName = sub ? sub.name : 'Unknown';
          const isEditing = SetupWizardState.editingSlotId === s.id;
          return `
            <div class="setup-slot-row ${isEditing ? 'is-editing' : ''}">
              <div class="setup-slot-row-info">
                <span style="font-family: var(--font-mono); font-size: 0.78rem; color: var(--color-primary); font-weight: 700;">${escapeHtml(s.startTime)} - ${escapeHtml(s.endTime)}</span>
                <strong style="font-size: 0.84rem; color: var(--text-primary);">${escapeHtml(subName)}</strong>
                <span class="badge ${s.componentType === 'Lab' ? 'badge-safe' : 'badge-primary'}" style="font-size: 0.64rem;">${escapeHtml(s.componentType)}</span>
                ${isEditing ? '<span class="badge badge-caution" style="font-size: 0.62rem;">Editing</span>' : ''}
              </div>
              <div class="setup-slot-row-actions">
                <button type="button" class="btn btn-setup-edit-xs" data-action="edit-setup-slot" data-id="${escapeHtml(s.id)}" title="Modify Slot" aria-label="Edit Slot">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
                  <span>Edit</span>
                </button>
                <button type="button" class="btn btn-ghost-danger-xs" data-action="remove-setup-slot" data-id="${escapeHtml(s.id)}" title="Delete Slot" aria-label="Delete Slot">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>
                  <span>Delete</span>
                </button>
              </div>
            </div>
          `;
        }).join('');

        return `
          <div class="setup-day-group">
            <strong class="setup-day-group-title">${DAY_NAMES[d]}</strong>
            <div class="setup-day-slots-list">${slotPills}</div>
          </div>
        `;
      }).filter(Boolean).join('');

      listEl.innerHTML = `${toolbarHtml}${dayGroupsHtml}`;
    }

    const undoBtn = listEl.querySelector('[data-action="undo-setup-slot"]');
    if (undoBtn) {
      undoBtn.addEventListener('click', () => {
        undoSetupSlotChange();
      });
    }

    listEl.querySelectorAll('[data-action="edit-setup-slot"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        startEditSetupSlot(id);
      });
    });

    listEl.querySelectorAll('[data-action="remove-setup-slot"]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const id = e.currentTarget.getAttribute('data-id');
        deleteSetupSlot(id);
      });
    });
  }

  function renderSetupStep4() {
    const sInp = document.getElementById('setup-semester-start');
    const eInp = document.getElementById('setup-semester-end');
    if (sInp) sInp.value = SetupWizardState.semester.startDate;
    if (eInp) eInp.value = SetupWizardState.semester.endDate;
  }

  function renderSetupStep5() {
    const revEl = document.getElementById('setup-review-content');
    if (!revEl) return;

    let totalClassesCount = 0;
    if (SetupWizardState.semester.startDate && SetupWizardState.semester.endDate) {
      const previewSubjects = SetupWizardState.subjects.map(s => JSON.parse(JSON.stringify(s)));
      const setupNow = new Date();
      applyMidSemesterTrackingDates(previewSubjects, SetupWizardState.semester.startDate, setupNow, {}, {
        includesTodayCompleted: Boolean(SetupWizardState.includesTodayCompleted)
      });
      const previewPlan = computeCappedComponentSchedules({
        subjects: previewSubjects,
        timetable: SetupWizardState.slots,
        calendarSessions: {},
        semesterSettings: SetupWizardState.semester,
        startDate: SetupWizardState.semester.startDate,
        endDate: SetupWizardState.semester.endDate,
        timetableShowSunday: SetupWizardState.slots.some(s => Number(s.dayOfWeek) === 0),
        now: setupNow
      });
      totalClassesCount = previewPlan.allowedUnmarkedKeys.size;
    }

    revEl.innerHTML = `
      <div class="review-stat-card">
        <div class="review-stat-title">📚 Subjects (${SetupWizardState.subjects.length})</div>
        <ul style="list-style: none; padding: 0; margin: 0; font-size: 0.85rem; display: flex; flex-direction: column; gap: 0.35rem;">
          ${SetupWizardState.subjects.map(s => `
            <li>
              <strong>${escapeHtml(s.name)}</strong>:
              ${s.components.map(c => `${c.type} (${c.requiredPercentage}%)`).join(', ')}
            </li>
          `).join('')}
        </ul>
      </div>

      <div class="review-stat-card">
        <div class="review-stat-title">📅 Recurring Schedule</div>
        <p style="font-size: 0.85rem; margin-bottom: 0.25rem;">
          <strong>${SetupWizardState.slots.length}</strong> weekly classes across Monday to Saturday
        </p>
        <p style="font-size: 0.78rem; color: var(--text-secondary);">
          Automatically scheduled on all non-holiday semester teaching days.
        </p>
      </div>

      <div class="review-stat-card">
        <div class="review-stat-title">🗓 Semester Dates</div>
        <p style="font-size: 0.85rem; margin-bottom: 0.25rem;">
          <strong>${SetupWizardState.semester.startDate}</strong> to <strong>${SetupWizardState.semester.endDate}</strong>
        </p>
        <p style="font-size: 0.78rem; color: var(--text-secondary);">
          ~${Math.round((parseDateKey(SetupWizardState.semester.endDate) - parseDateKey(SetupWizardState.semester.startDate)) / (1000 * 60 * 60 * 24 * 7))} weeks
        </p>
      </div>

      <div class="review-stat-card">
        <div class="review-stat-title">⚡ Generated Classes</div>
        <p style="font-size: 1.25rem; font-weight: 800; font-family: var(--font-mono); color: var(--color-safe);">
          ${totalClassesCount} Sessions
        </p>
        <p style="font-size: 0.78rem; color: var(--text-secondary);">
          Will be populated in your calendar with individual attendance tracking.
        </p>
      </div>
    `;
  }

  function handleCompleteSetup() {
    // 1. Commit subjects
    AppState.subjects = SetupWizardState.subjects.map(s => JSON.parse(JSON.stringify(s)));

    // 2. Commit timetable
    AppState.timetable = SetupWizardState.slots.map(s => JSON.parse(JSON.stringify(s)));

    // 3. Commit semester dates
    AppState.semesterSettings = {
      startDate: SetupWizardState.semester.startDate,
      endDate: SetupWizardState.semester.endDate,
      semesterName: `Semester ${new Date().getFullYear()}`
    };

    // 4. Mark setup completed & finalized
    AppState.isSetupCompleted = true;
    AppState.isTimetableFinalized = true;
    AppState.appMode = APP_MODES.DAILY;

    // 5. Anchor mid-semester tracking start dates (with per-slot end-time precision when opted in) & generate semester sessions
    const setupNow = new Date();
    applyMidSemesterTrackingDates(AppState.subjects, AppState.semesterSettings.startDate, setupNow, AppState.calendarSessions, {
      includesTodayCompleted: Boolean(SetupWizardState.includesTodayCompleted)
    });
    generateSemesterTimetableSessions(AppState.semesterSettings.startDate, AppState.semesterSettings.endDate, {
      skipSave: true,
      now: setupNow
    });

    // 6. Save everything persistently
    saveStateToStorage();

    // 7. Close modal and transition to Daily Mode (Dashboard)
    closeModal(document.getElementById('modal-setup-wizard'));
    switchView('dashboard');
    showToast('Setup complete! Welcome to Daily Mode.', 'safe');
  }

  /* ==========================================================================
     Calendar Modals: Session Attendance & Academic Event
     ========================================================================== */

  /**
   * Open Class Session Detail & Attendance Modal
   */
  function openCalendarSessionModal(sessionKey, dateKey, slotId, subjectId, componentId, options = {}) {
    AppState.activeSessionData = { sessionKey, dateKey, slotId, subjectId, componentId };

    const modal = document.getElementById('modal-calendar-session');
    if (!modal) return;

    let { subject, component } = findSubjectAndComponent(componentId);
    if (!component) {
      subject = findSubject(subjectId);
      if (subject && subject.components && subject.components.length > 0) {
        component = subject.components[0];
      }
    }

    const slot = AppState.timetable.find(s => s.id === slotId);

    // Resolve current status dynamically using local time & endTime eligibility
    const recorded = AppState.calendarSessions[sessionKey] || null;
    const holidayInfo = isDateHoliday(dateKey);
    const modalNow = options.now instanceof Date ? options.now : new Date();
    const status = resolveSessionTimingStatus(dateKey, slot, recorded, modalNow);

    // Populate Modal Details
    const subTitle = document.getElementById('modal-session-sub-name');
    const compBadge = document.getElementById('modal-session-comp-badge');
    const dateTime = document.getElementById('modal-session-date-time');
    const room = document.getElementById('modal-session-room');
    const statusBadge = document.getElementById('modal-session-status-badge');
    const statusDesc = document.getElementById('modal-session-status-desc');

    const subName = subject ? subject.name : 'Unknown Subject';
    const compType = component ? component.type : (slot ? slot.componentType : 'Theory');

    if (subTitle) subTitle.textContent = subName;
    if (compBadge) {
      compBadge.textContent = compType;
      compBadge.className = `badge ${compType === 'Lab' ? 'badge-safe' : 'badge-primary'}`;
    }

    const timeStr = slot ? ((slot.startTime && slot.endTime) ? `${slot.startTime} – ${slot.endTime}` : (slot.startTime || '')) : '';
    const dateObj = parseDateKey(dateKey);
    if (dateTime) dateTime.textContent = `${formatDisplayDate(dateObj)}${timeStr ? ` • ${timeStr}` : ''}`;
    if (room) room.textContent = slot && slot.label ? `Room / Label: ${slot.label}` : '';

    if (statusBadge) {
      const statusLabelMap = {
        attended: 'Attended',
        missed: 'Missed',
        upcoming: 'Upcoming',
        in_progress: 'In Progress',
        not_recorded: 'Not Recorded',
        holiday: 'Holiday',
        cancelled: 'Cancelled (This Date)'
      };
      if (status === 'cancelled') {
        statusBadge.textContent = statusLabelMap.cancelled;
        statusBadge.className = 'session-status-badge status-missed';
      } else {
        const badgeSlug = status === 'in_progress' ? 'in-progress' : status;
        statusBadge.textContent = statusLabelMap[status] || (status.charAt(0).toUpperCase() + status.slice(1));
        statusBadge.className = `session-status-badge status-${badgeSlug}`;
      }
    }

    if (statusDesc) {
      statusDesc.textContent = '';
      statusDesc.style.display = 'none';
    }

    // Date-specific exception cancellation controls & action guards
    const cancelNotice = document.getElementById('session-cancel-notice');
    const btnCancelDate = document.getElementById('btn-session-cancel-date');
    const btnMarkAttended = document.getElementById('btn-session-mark-attended');
    const btnMarkMissed = document.getElementById('btn-session-mark-missed');
    const btnMarkUnrecorded = document.getElementById('btn-session-mark-unrecorded');
    const modalSessionHint = document.getElementById('modal-session-hint');
    const holidayOnDate = isDateHoliday(dateKey).isHoliday;
    const isTimeGated = status === 'upcoming' || status === 'in_progress';
    const isBlockedFromAttendance = status === 'cancelled' || status === 'holiday' || holidayOnDate || isTimeGated;
    const actionsBtnsContainer = (modal && typeof modal.querySelector === 'function')
      ? modal.querySelector('.session-actions-btns')
      : null;

    if (actionsBtnsContainer) {
      actionsBtnsContainer.style.display = isBlockedFromAttendance ? 'none' : '';
    }
    if (btnMarkAttended) {
      btnMarkAttended.disabled = isBlockedFromAttendance;
      btnMarkAttended.style.display = isBlockedFromAttendance ? 'none' : '';
    }
    if (btnMarkMissed) {
      btnMarkMissed.disabled = isBlockedFromAttendance;
      btnMarkMissed.style.display = isBlockedFromAttendance ? 'none' : '';
    }
    if (btnMarkUnrecorded) {
      btnMarkUnrecorded.disabled = isBlockedFromAttendance || status === 'not_recorded';
      btnMarkUnrecorded.style.display = isBlockedFromAttendance ? 'none' : '';
    }
    if (modalSessionHint) {
      const endLabel = slot && (slot.endTime || slot.startTime) ? (slot.endTime || slot.startTime) : 'class end time';
      if (status === 'upcoming' || status === 'in_progress') {
        modalSessionHint.textContent = `Opens after ${endLabel}`;
        modalSessionHint.style.display = 'block';
      } else {
        modalSessionHint.textContent = '';
        modalSessionHint.style.display = 'none';
      }
    }

    if (cancelNotice) {
      cancelNotice.style.display = status === 'cancelled' ? 'block' : 'none';
    }
    if (btnCancelDate) {
      btnCancelDate.disabled = holidayOnDate && status !== 'cancelled';
      const btnSpan = btnCancelDate.querySelector('span');
      if (btnSpan) {
        btnSpan.textContent = status === 'cancelled' ? 'Restore Class for this Date' : 'Cancel Class (This Date Only)';
      }
    }

    // Component Statistics
    const pctVal = document.getElementById('modal-session-current-pct');
    const countsVal = document.getElementById('modal-session-counts');
    const bunksVal = document.getElementById('modal-session-bunks');
    const bunksLbl = document.getElementById('modal-session-bunks-lbl');

    if (component) {
      const stats = calculateSubjectStats(component);
      if (pctVal) pctVal.textContent = stats.formattedPercentage;
      if (countsVal) countsVal.textContent = `${stats.attended} / ${stats.held}`;
      if (bunksVal) {
        if (stats.safeBunks > 0) {
          bunksVal.textContent = stats.safeBunks;
          bunksVal.className = 'session-metric-val text-safe';
          if (bunksLbl) bunksLbl.textContent = 'Safe Bunks Left';
        } else if (stats.recoveryClasses > 0) {
          bunksVal.textContent = `+${stats.recoveryClasses}`;
          bunksVal.className = 'session-metric-val text-danger';
          if (bunksLbl) bunksLbl.textContent = 'Recovery Needed';
        } else {
          bunksVal.textContent = '0';
          bunksVal.className = 'session-metric-val text-caution';
          if (bunksLbl) bunksLbl.textContent = '0 Bunks Left';
        }
      }
    }

    openModal(modal);
  }

  /**
   * Open Add Academic Event Modal
   */
  function openAddEventModal(defaultDate) {
    AppState.activeEditEventId = null;
    const modal = document.getElementById('modal-academic-event');
    const title = document.getElementById('modal-event-title');
    const idInput = document.getElementById('event-id-input');
    const titleInput = document.getElementById('event-title-input');
    const categorySelect = document.getElementById('event-category-select');
    const startDate = document.getElementById('event-start-date');
    const endDate = document.getElementById('event-end-date');
    const notes = document.getElementById('event-notes-input');
    const btnDel = document.getElementById('btn-delete-event');
    const errTitle = document.getElementById('err-event-title');
    const errDate = document.getElementById('err-event-date');

    if (errTitle) errTitle.style.display = 'none';
    if (errDate) errDate.style.display = 'none';
    if (title) title.textContent = 'Add Academic Event / Holiday';
    if (idInput) idInput.value = '';
    if (titleInput) titleInput.value = '';
    if (categorySelect) categorySelect.value = 'public_holiday';
    if (startDate) startDate.value = defaultDate || AppState.calendarSelectedDate || formatDateKey(new Date());
    if (endDate) endDate.value = '';
    if (notes) notes.value = '';
    if (btnDel) btnDel.style.display = 'none';

    openModal(modal);
  }

  /**
   * Open Edit Academic Event Modal
   */
  function openEditEventModal(eventId) {
    const event = AppState.academicEvents.find(e => e.id === eventId);
    if (!event) return;

    AppState.activeEditEventId = eventId;
    const modal = document.getElementById('modal-academic-event');
    const title = document.getElementById('modal-event-title');
    const idInput = document.getElementById('event-id-input');
    const titleInput = document.getElementById('event-title-input');
    const categorySelect = document.getElementById('event-category-select');
    const startDate = document.getElementById('event-start-date');
    const endDate = document.getElementById('event-end-date');
    const notes = document.getElementById('event-notes-input');
    const btnDel = document.getElementById('btn-delete-event');
    const errTitle = document.getElementById('err-event-title');
    const errDate = document.getElementById('err-event-date');

    if (errTitle) errTitle.style.display = 'none';
    if (errDate) errDate.style.display = 'none';
    if (title) title.textContent = 'Edit Academic Event / Holiday';
    if (idInput) idInput.value = event.id;
    if (titleInput) titleInput.value = event.title || '';
    if (categorySelect) categorySelect.value = event.category || 'public_holiday';
    if (startDate) startDate.value = event.date || '';
    if (endDate) endDate.value = event.endDate || '';
    if (notes) notes.value = event.notes || '';
    if (btnDel) btnDel.style.display = 'inline-block';

    openModal(modal);
  }

  /**
   * Handle Academic Event Form Submit
   */
  function handleAcademicEventFormSubmit(e) {
    e.preventDefault();
    const idInput = document.getElementById('event-id-input');
    const titleInput = document.getElementById('event-title-input');
    const categorySelect = document.getElementById('event-category-select');
    const startDate = document.getElementById('event-start-date');
    const endDate = document.getElementById('event-end-date');
    const notes = document.getElementById('event-notes-input');
    const errTitle = document.getElementById('err-event-title');
    const errDate = document.getElementById('err-event-date');

    const id = idInput ? idInput.value : '';
    const title = titleInput ? titleInput.value.trim() : '';
    const category = categorySelect ? categorySelect.value : 'public_holiday';
    const date = startDate ? startDate.value : '';
    const end = endDate ? endDate.value : '';
    const notesText = notes ? notes.value.trim() : '';

    let isValid = true;
    if (!title) {
      if (errTitle) errTitle.style.display = 'block';
      isValid = false;
    } else {
      if (errTitle) errTitle.style.display = 'none';
    }

    if (!date) {
      if (errDate) {
        errDate.textContent = 'Please select a valid date.';
        errDate.style.display = 'block';
      }
      isValid = false;
    } else if (end && end < date) {
      if (errDate) {
        errDate.textContent = 'End date cannot be earlier than start date.';
        errDate.style.display = 'block';
      }
      isValid = false;
    } else {
      if (errDate) errDate.style.display = 'none';
    }

    if (!isValid) return;

    saveAcademicEvent({
      id: id || undefined,
      title,
      category,
      date,
      endDate: end || date,
      notes: notesText
    });

    closeModal(document.getElementById('modal-academic-event'));
  }

  function populateSlotSubjectDropdown(selectedSubId) {
    const select = document.getElementById('slot-subject-select');
    if (!select) return;

    if (AppState.subjects.length === 0) {
      select.innerHTML = '<option value="">No subjects found — Add a subject first</option>';
      select.disabled = true;
      updateSlotComponentDropdownVisibility();
      return;
    }

    select.disabled = false;
    select.innerHTML = '<option value="">-- Select Subject --</option>' + AppState.subjects.map(s => {
      return `<option value="${escapeHtml(s.id)}" ${s.id === selectedSubId ? 'selected' : ''}>${escapeHtml(s.name)} (${escapeHtml(s.type || 'Theory')})</option>`;
    }).join('');
    select.value = selectedSubId || '';

    updateSlotComponentDropdownVisibility();
  }

  function updateSlotComponentDropdownVisibility(selectedComponentType) {
    const subSelect = document.getElementById('slot-subject-select');
    const compGroup = document.getElementById('slot-component-group');
    const compSelect = document.getElementById('slot-component-select');
    const errComp = document.getElementById('err-slot-component');

    if (errComp) errComp.style.display = 'none';
    if (!subSelect || !compGroup || !compSelect) return;

    const subId = subSelect.value;
    const sub = AppState.subjects.find(s => s.id === subId);

    if (sub && sub.type === 'Theory + Lab') {
      compGroup.style.display = 'block';
      compSelect.value = selectedComponentType || '';
    } else {
      compGroup.style.display = 'none';
      if (sub && sub.type === 'Lab') {
        compSelect.value = 'Lab';
      } else {
        compSelect.value = 'Theory';
      }
    }
  }

  function checkAndDisplaySlotOverlap() {
    const daySelect = document.getElementById('slot-day-select');
    const startTimeInput = document.getElementById('slot-start-time');
    const endTimeInput = document.getElementById('slot-end-time');
    const warnEl = document.getElementById('warning-slot-overlap');
    if (!warnEl || !daySelect || !startTimeInput || !endTimeInput) return;

    const day = daySelect.value;
    const start = startTimeInput.value;
    const end = endTimeInput.value;

    const overlap = checkSlotOverlap(day, start, end, AppState.activeEditSlotId);
    if (overlap) {
      warnEl.style.display = 'block';
      warnEl.textContent = `⚠️ Overlap Notice: ${overlap.message}. You can still save if this is intentional (e.g. elective batches).`;
    } else {
      warnEl.style.display = 'none';
    }
  }

  let slotEndTimeManuallyEdited = false;

  function getSelectedSlotModalComponentType() {
    const subSelect = document.getElementById('slot-subject-select');
    const compSelect = document.getElementById('slot-component-select');
    const subId = subSelect ? subSelect.value : '';
    const sub = subId ? AppState.subjects.find(s => s.id === subId) : null;

    if (compSelect && compSelect.value) {
      return compSelect.value;
    }
    if (sub && String(sub.type || '').trim().toLowerCase() === 'lab') {
      return 'Lab';
    }
    return 'Theory';
  }

  function autoCalculateSlotModalEndTime(forceRecalc = false) {
    const startTimeInput = document.getElementById('slot-start-time');
    const endTimeInput = document.getElementById('slot-end-time');
    if (!startTimeInput || !endTimeInput) return;
    const startVal = startTimeInput.value;
    if (!startVal) return;

    if (forceRecalc || !slotEndTimeManuallyEdited) {
      const compType = getSelectedSlotModalComponentType();
      endTimeInput.value = calculateEndTime(startVal, compType);
    }
    checkAndDisplaySlotOverlap();
  }

  function openAddSlotModal(defaultDay) {
    AppState.activeEditSlotId = null;
    slotEndTimeManuallyEdited = false;
    const modal = document.getElementById('modal-timetable-slot');
    const title = document.getElementById('modal-slot-title');
    const idInput = document.getElementById('slot-id-input');
    const daySelect = document.getElementById('slot-day-select');
    const startTimeInput = document.getElementById('slot-start-time');
    const endTimeInput = document.getElementById('slot-end-time');
    const labelInput = document.getElementById('slot-label-input');
    const errSub = document.getElementById('err-slot-subject');
    const errComp = document.getElementById('err-slot-component');

    if (errSub) errSub.style.display = 'none';
    if (errComp) errComp.style.display = 'none';
    if (title) title.textContent = 'Add Timetable Class';
    if (idInput) idInput.value = '';
    if (daySelect) daySelect.value = defaultDay !== undefined ? defaultDay : AppState.selectedTimetableDay;
    if (startTimeInput) startTimeInput.value = '09:00';
    if (labelInput) labelInput.value = '';

    populateSlotSubjectDropdown('');
    autoCalculateSlotModalEndTime(true);
    openModal(modal);
  }

  function handleWeeklySlotCardClick(slotId) {
    if (!slotId) return;
    if (AppState.isTimetableEditMode) {
      openEditSlotModal(slotId);
    } else {
      openViewSlotModal(slotId);
    }
  }

  function openViewSlotModal(slotId) {
    const slot = AppState.timetable.find(s => s.id === slotId);
    if (!slot) return;

    const modal = document.getElementById('modal-slot-details');
    const contentEl = document.getElementById('slot-details-content');
    if (!modal || !contentEl) return;

    const { subject, component } = findSubjectAndComponent(slot.componentId);
    const resolvedSubject = subject || AppState.subjects.find(s => s.id === slot.subjectId);

    const subjectName = resolvedSubject && resolvedSubject.name ? String(resolvedSubject.name).trim() : '';
    const componentName = String(slot.componentType || (component && component.type) || '').trim();
    const dayIdx = (slot.dayOfWeek !== undefined && slot.dayOfWeek !== null && String(slot.dayOfWeek).trim() !== '')
      ? Number(slot.dayOfWeek)
      : NaN;
    const dayName = (!Number.isNaN(dayIdx) && DAY_NAMES[dayIdx]) ? DAY_NAMES[dayIdx] : '';
    const startTime = slot.startTime ? String(slot.startTime).trim() : '';
    const endTime = slot.endTime ? String(slot.endTime).trim() : '';
    const venueRoom = String(slot.venue || slot.room || '').trim();
    const classLabel = String(slot.label || '').trim();

    const rows = [];
    if (subjectName) {
      rows.push({ label: 'Subject', value: subjectName, isSubject: true });
    }
    if (componentName) {
      rows.push({ label: 'Component', value: componentName, isBadge: true });
    }
    if (dayName) {
      rows.push({ label: 'Day', value: dayName });
    }
    const timingText = (startTime && endTime)
      ? `${startTime} – ${endTime}`
      : (startTime || endTime);
    if (timingText) {
      rows.push({ label: 'Timing', value: timingText, isMono: true });
    }
    if (venueRoom && classLabel && venueRoom !== classLabel) {
      rows.push({ label: 'Venue / Room', value: venueRoom });
      rows.push({ label: 'Class Label', value: classLabel });
    } else if (venueRoom) {
      rows.push({ label: 'Venue / Room', value: venueRoom });
    } else if (classLabel) {
      rows.push({ label: 'Venue / Class Label', value: classLabel });
    }

    contentEl.innerHTML = rows.map(row => {
      let valHtml;
      if (row.isBadge) {
        const badgeClass = row.value.toLowerCase() === 'lab' ? 'badge-safe' : 'badge-primary';
        valHtml = `<span class="badge ${badgeClass}">${escapeHtml(row.value)}</span>`;
      } else {
        valHtml = `<span class="slot-detail-value ${row.isSubject ? 'slot-detail-subject' : ''} ${row.isMono ? 'slot-detail-mono' : ''}">${escapeHtml(row.value)}</span>`;
      }
      return `
        <div class="slot-detail-row">
          <span class="slot-detail-label">${escapeHtml(row.label)}</span>
          <div class="slot-detail-val-wrap">${valHtml}</div>
        </div>
      `;
    }).join('');

    openModal(modal);
  }

  function openEditSlotModal(slotId) {
    const slot = AppState.timetable.find(s => s.id === slotId);
    if (!slot) return;

    AppState.activeEditSlotId = slotId;
    slotEndTimeManuallyEdited = true;
    const modal = document.getElementById('modal-timetable-slot');
    const title = document.getElementById('modal-slot-title');
    const idInput = document.getElementById('slot-id-input');
    const daySelect = document.getElementById('slot-day-select');
    const startTimeInput = document.getElementById('slot-start-time');
    const endTimeInput = document.getElementById('slot-end-time');
    const labelInput = document.getElementById('slot-label-input');
    const errSub = document.getElementById('err-slot-subject');
    const errComp = document.getElementById('err-slot-component');

    if (errSub) errSub.style.display = 'none';
    if (errComp) errComp.style.display = 'none';
    if (title) title.textContent = 'Edit Timetable Class';
    if (idInput) idInput.value = slot.id;
    if (daySelect) daySelect.value = slot.dayOfWeek;
    if (startTimeInput) startTimeInput.value = slot.startTime || '';
    if (endTimeInput) endTimeInput.value = slot.endTime || '';
    if (labelInput) labelInput.value = slot.label || slot.venue || slot.room || '';

    const { subject: resolvedSub } = findSubjectAndComponent(slot.componentId);
    const resolvedSubId = slot.subjectId || (resolvedSub ? resolvedSub.id : '');
    populateSlotSubjectDropdown(resolvedSubId);
    updateSlotComponentDropdownVisibility(slot.componentType);
    checkAndDisplaySlotOverlap();
    openModal(modal);
  }

  function handleSlotFormSubmit(e) {
    e.preventDefault();
    const subSelect = document.getElementById('slot-subject-select');
    const compSelect = document.getElementById('slot-component-select');
    const daySelect = document.getElementById('slot-day-select');
    const startTime = document.getElementById('slot-start-time');
    const endTime = document.getElementById('slot-end-time');
    const labelInput = document.getElementById('slot-label-input');
    const errSub = document.getElementById('err-slot-subject');
    const errComp = document.getElementById('err-slot-component');

    const subjectId = subSelect ? subSelect.value : '';
    const dayOfWeek = parseInt(daySelect ? daySelect.value : '1', 10);
    const start = startTime ? startTime.value : '';
    const end = endTime ? endTime.value : '';
    const label = labelInput ? labelInput.value.trim() : '';

    if (!subjectId) {
      if (errSub) errSub.style.display = 'block';
      return;
    }
    if (errSub) errSub.style.display = 'none';

    const sub = AppState.subjects.find(s => s.id === subjectId);
    if (!sub) return;

    let compType = compSelect ? compSelect.value : '';
    if (sub.type === 'Theory + Lab') {
      if (!compType) {
        if (errComp) errComp.style.display = 'block';
        return;
      }
    } else if (sub.type === 'Lab') {
      compType = 'Lab';
    } else {
      compType = 'Theory';
    }
    if (errComp) errComp.style.display = 'none';

    const comp = (sub.components && sub.components.find(c => c.type === compType)) || (sub.components ? sub.components[0] : null);
    const componentId = comp ? comp.id : `${sub.id}_comp_${compType.toLowerCase()}`;

    let finalStart = start;
    let finalEnd = end;
    if (!finalStart && finalEnd) {
      showToast('Please enter a start time or leave both times empty.', 'caution');
      return;
    }
    if (finalStart && !finalEnd) {
      finalEnd = calculateEndTime(finalStart, compType);
    }
    if (finalStart && finalEnd && finalStart >= finalEnd) {
      showToast('End time must be after start time.', 'caution');
      return;
    }

    if (AppState.activeEditSlotId) {
      const slot = AppState.timetable.find(s => s.id === AppState.activeEditSlotId);
      if (slot) {
        slot.subjectId = subjectId;
        slot.componentId = componentId;
        slot.componentType = compType;
        slot.dayOfWeek = dayOfWeek;
        slot.startTime = finalStart;
        slot.endTime = finalEnd;
        slot.label = label;
      }
      showToast('Timetable slot updated', 'safe');
    } else {
      const newSlot = {
        id: generateId(),
        subjectId,
        componentId,
        componentType: compType,
        dayOfWeek,
        startTime: finalStart,
        endTime: finalEnd,
        label
      };
      if (AppState.appMode === APP_MODES.DAILY) {
        newSlot.effectiveFrom = formatDateKey(new Date());
      }
      AppState.timetable.push(newSlot);
      showToast(`Added ${sub.name} (${compType}) to timetable`, 'safe');
    }

    saveStateToStorage();
    closeModal(document.getElementById('modal-timetable-slot'));
    renderApp();
  }

  function openDeleteSlotModal(slotId) {
    AppState.pendingSlotDeleteId = slotId;
    const msg = document.getElementById('delete-confirm-message');
    if (msg) {
      msg.textContent = 'Are you sure you want to remove this class from your timetable?';
    }
    openModal(document.getElementById('modal-delete-confirm'));
  }

  /* ==========================================================================
     7. What-If Simulator View Logic (Per Component Model)
     ========================================================================== */

  function initSimulatorView() {
    const selectEl = document.getElementById('sim-subject-select');
    if (!selectEl) return;

    const allComps = getAllComponents(AppState.subjects);

    if (allComps.length === 0) {
      selectEl.innerHTML = '<option value="">No subjects available (add a subject first)</option>';
      selectEl.disabled = true;
      updateSimulatorCalculation();
      return;
    }

    selectEl.disabled = false;
    const currentVal = selectEl.value;

    selectEl.innerHTML = allComps.map(item => {
      const { subject, component, displayName } = item;
      const stats = calculateSubjectStats(component);
      const val = `${subject.id}::${component.id}`;
      return `<option value="${escapeHtml(val)}" ${val === currentVal ? 'selected' : ''}>${escapeHtml(displayName)} (Held: ${stats.held}/${stats.totalClasses}, Left: ${stats.remaining})</option>`;
    }).join('');

    updateSimulatorCalculation();
  }

  function updateSimulatorCalculation() {
    const selectEl = document.getElementById('sim-subject-select');
    const attendSlider = document.getElementById('sim-attend-slider');
    const attendInput = document.getElementById('sim-attend-input');
    const attendTag = document.getElementById('sim-attend-val-tag');

    const missSlider = document.getElementById('sim-miss-slider');
    const missInput = document.getElementById('sim-miss-input');
    const missTag = document.getElementById('sim-miss-val-tag');

    if (!selectEl) return;

    const val = selectEl.value;
    const { subject, component } = findSubjectAndComponent(val);

    const curPercentEl = document.getElementById('sim-current-percent');
    const projPercentEl = document.getElementById('sim-projected-percent');
    const deltaPill = document.getElementById('sim-delta-pill');
    const targetText = document.getElementById('sim-target-percent-text');
    const targetLine = document.getElementById('sim-target-line');
    const projBar = document.getElementById('sim-projected-bar-fill');
    const badge = document.getElementById('sim-projected-status-badge');
    const analysisTitle = document.getElementById('sim-analysis-title');
    const analysisIcon = document.getElementById('sim-analysis-icon');
    const simCurCircle = document.getElementById('sim-current-circle');
    const simProjCircle = document.getElementById('sim-projected-circle');
    const simCircumference = 2 * Math.PI * 40; // 251.33

    if (!subject || !component) {
      if (curPercentEl) curPercentEl.textContent = '0.0%';
      if (projPercentEl) projPercentEl.textContent = '0.0%';
      if (deltaPill) deltaPill.textContent = '0.0%';
      if (analysisTitle) analysisTitle.textContent = 'No Subject Selected';
      if (simCurCircle) {
        simCurCircle.style.strokeDasharray = simCircumference;
        simCurCircle.style.strokeDashoffset = simCircumference;
      }
      if (simProjCircle) {
        simProjCircle.style.strokeDasharray = simCircumference;
        simProjCircle.style.strokeDashoffset = simCircumference;
      }
      return;
    }

    const currentStats = calculateSubjectStats(component);
    const maxUpcoming = currentStats.remaining;

    // Dynamically bound sliders by remaining classes
    if (attendSlider) {
      attendSlider.max = maxUpcoming;
      if (parseInt(attendSlider.value, 10) > maxUpcoming) attendSlider.value = maxUpcoming;
    }
    if (missSlider) {
      missSlider.max = maxUpcoming;
      if (parseInt(missSlider.value, 10) > maxUpcoming) missSlider.value = maxUpcoming;
    }
    if (attendInput) attendInput.max = maxUpcoming;
    if (missInput) missInput.max = maxUpcoming;

    let addAttend = Math.max(0, parseInt(attendInput ? attendInput.value : 0, 10) || 0);
    let addMiss = Math.max(0, parseInt(missInput ? missInput.value : 0, 10) || 0);

    // Enforce n + b <= remaining classes
    if (addAttend + addMiss > maxUpcoming) {
      addMiss = Math.max(0, maxUpcoming - addAttend);
      if (missInput) missInput.value = addMiss;
      if (missSlider) missSlider.value = addMiss;
    }

    if (attendTag) attendTag.textContent = `+${addAttend}`;
    if (missTag) missTag.textContent = `+${addMiss}`;

    // Calculate simulated figures under fixed semester total
    const simAttended = currentStats.attended + addAttend;
    const simMissed = currentStats.missed + addMiss;

    const compDisplayName = (subject.components && subject.components.length > 1)
      ? `${subject.name} — ${component.type}`
      : subject.name;

    const projStats = calculateSubjectStats({
      name: compDisplayName,
      totalClasses: currentStats.totalClasses,
      attended: simAttended,
      missed: simMissed,
      requiredPercentage: component.requiredPercentage
    });

    const delta = projStats.percentage - currentStats.percentage;
    const deltaSign = delta > 0 ? '+' : '';
    const deltaFormatted = currentStats.hasClassesHeld ? `${deltaSign}${delta.toFixed(1)}%` : `${projStats.percentage.toFixed(1)}%`;

    if (curPercentEl) curPercentEl.textContent = currentStats.hasClassesHeld ? currentStats.formattedPercentage : '0.0%';

    if (projPercentEl) {
      projPercentEl.textContent = projStats.hasClassesHeld ? projStats.formattedPercentage : '0.0%';
      projPercentEl.className = 'sim-metric-value ' + (projStats.status === 'danger' ? 'text-danger' : (projStats.status === 'caution' ? 'text-caution' : 'text-safe'));
    }

    if (deltaPill) {
      deltaPill.textContent = deltaFormatted;
      deltaPill.className = 'sim-delta-pill ' + (delta > 0 ? 'text-safe' : (delta < 0 ? 'text-danger' : 'text-muted'));
    }

    if (targetText) targetText.textContent = `${component.requiredPercentage}%`;
    if (targetLine) targetLine.style.left = `${component.requiredPercentage}%`;

    if (projBar) {
      projBar.style.width = Math.min(100, projStats.percentage) + '%';
      if (projStats.status === 'danger') projBar.style.backgroundColor = 'var(--color-danger)';
      else if (projStats.status === 'caution') projBar.style.backgroundColor = 'var(--color-caution)';
      else projBar.style.backgroundColor = 'var(--color-safe)';
    }

    if (badge) {
      const simBadgeClass = projStats.status === 'danger'
        ? 'badge-danger'
        : (projStats.status === 'caution' ? 'badge-caution' : 'badge-safe');
      badge.textContent = projStats.statusText;
      badge.className = `badge ${simBadgeClass}`;
    }

    // Circular Rings for Simulator
    if (simCurCircle) {
      simCurCircle.style.strokeDasharray = simCircumference;
      const curSafePercent = currentStats.hasClassesHeld ? Math.min(100, Math.max(0, currentStats.percentage)) : 0;
      simCurCircle.style.strokeDashoffset = simCircumference - (curSafePercent / 100) * simCircumference;
      simCurCircle.style.stroke = currentStats.status === 'danger' ? 'var(--color-danger)' : (currentStats.status === 'caution' ? 'var(--color-caution)' : 'var(--color-safe)');
    }

    if (simProjCircle) {
      simProjCircle.style.strokeDasharray = simCircumference;
      const projSafePercent = Math.min(100, Math.max(0, projStats.percentage));
      simProjCircle.style.strokeDashoffset = simCircumference - (projSafePercent / 100) * simCircumference;
      simProjCircle.style.stroke = projStats.status === 'danger' ? 'var(--color-danger)' : (projStats.status === 'caution' ? 'var(--color-caution)' : 'var(--color-safe)');
    }

    // Dynamic analysis status
    if (analysisTitle && analysisIcon) {
      if (currentStats.remaining === 0) {
        analysisIcon.textContent = '🎓';
        analysisTitle.textContent = 'Semester Completed';
      } else if (projStats.status === 'safe') {
        analysisIcon.textContent = '✅';
        analysisTitle.textContent = 'Safe Scenario';
      } else if (projStats.status === 'caution') {
        analysisIcon.textContent = '⚠️';
        analysisTitle.textContent = 'Caution: Boundary Risk';
      } else {
        analysisIcon.textContent = '🚨';
        analysisTitle.textContent = 'Danger: Attendance Shortage';
      }
    }
  }

  /* ==========================================================================
     8. Modal & Dialog Handlers
     ========================================================================== */

  function openModal(dialogEl) {
    if (!dialogEl) return;
    if (typeof dialogEl.showModal === 'function') {
      try {
        dialogEl.showModal();
      } catch (e) {}
    } else {
      dialogEl.setAttribute('open', '');
    }
    if (document.body && document.body.classList) {
      document.body.classList.add('modal-open');
    }
    if (document.documentElement && document.documentElement.classList) {
      document.documentElement.classList.add('modal-open');
    }
  }

  function closeModal(dialogEl) {
    if (!dialogEl) return;
    if (typeof dialogEl.close === 'function') {
      try {
        dialogEl.close();
      } catch (e) {}
    } else {
      dialogEl.removeAttribute('open');
    }
    const openModals = document.querySelectorAll ? document.querySelectorAll('dialog[open]') : [];
    if (!openModals || openModals.length <= 1) {
      if (document.body && document.body.classList) {
        document.body.classList.remove('modal-open');
      }
      if (document.documentElement && document.documentElement.classList) {
        document.documentElement.classList.remove('modal-open');
      }
    }
  }

  // --- SUBJECT MODAL ---
  function updateSubjectModalComponentVisibility(type) {
    const theoryGroup = document.getElementById('group-subject-theory');
    const labGroup = document.getElementById('group-subject-lab');
    const theoryPrev = document.getElementById('preview-calc-theory-container');
    const labPrev = document.getElementById('preview-calc-lab-container');

    if (type === 'Theory') {
      if (theoryGroup) theoryGroup.style.display = 'block';
      if (labGroup) labGroup.style.display = 'none';
      if (theoryPrev) theoryPrev.style.display = 'block';
      if (labPrev) labPrev.style.display = 'none';
    } else if (type === 'Lab') {
      if (theoryGroup) theoryGroup.style.display = 'none';
      if (labGroup) labGroup.style.display = 'block';
      if (theoryPrev) theoryPrev.style.display = 'none';
      if (labPrev) labPrev.style.display = 'block';
    } else if (type === 'Theory + Lab') {
      if (theoryGroup) theoryGroup.style.display = 'block';
      if (labGroup) labGroup.style.display = 'block';
      if (theoryPrev) theoryPrev.style.display = 'block';
      if (labPrev) labPrev.style.display = 'block';
    }
  }

  function openAddSubjectModal() {
    AppState.activeEditSubjectId = null;
    const modal = document.getElementById('modal-subject');
    const title = document.getElementById('modal-subject-title');
    const idInput = document.getElementById('subject-id-input');
    const nameInput = document.getElementById('subject-name-input');
    const typeInput = document.getElementById('subject-type-input');

    if (title) title.textContent = 'Add New Subject';
    if (idInput) idInput.value = '';
    if (nameInput) nameInput.value = '';
    if (typeInput) typeInput.value = 'Theory';

    // Set Theory defaults
    const thTotal = document.getElementById('subject-theory-total-classes-input');
    const thTarget = document.getElementById('subject-theory-target-input');
    const thAtt = document.getElementById('subject-theory-attended-input');
    const thMis = document.getElementById('subject-theory-missed-input');
    if (thTotal) thTotal.value = 40;
    if (thTarget) thTarget.value = AppState.settings.defaultTarget || 75;
    if (thAtt) thAtt.value = 0;
    if (thMis) thMis.value = 0;

    // Set Lab defaults
    const labTotal = document.getElementById('subject-lab-total-classes-input');
    const labTarget = document.getElementById('subject-lab-target-input');
    const labAtt = document.getElementById('subject-lab-attended-input');
    const labMis = document.getElementById('subject-lab-missed-input');
    if (labTotal) labTotal.value = 8;
    if (labTarget) labTarget.value = AppState.settings.defaultTarget || 75;
    if (labAtt) labAtt.value = 0;
    if (labMis) labMis.value = 0;

    updateSubjectModalComponentVisibility('Theory');
    clearSubjectFormErrors();
    updateSubjectFormPreview();
    openModal(modal);
    const modalBody = modal ? modal.querySelector('.modal-body') : null;
    if (modalBody) modalBody.scrollTop = 0;
    if (nameInput) nameInput.focus();
  }

  function openEditSubjectModal(subId) {
    const sub = AppState.subjects.find(s => s.id === subId);
    if (!sub) return;

    AppState.activeEditSubjectId = subId;
    const modal = document.getElementById('modal-subject');
    const title = document.getElementById('modal-subject-title');
    const idInput = document.getElementById('subject-id-input');
    const nameInput = document.getElementById('subject-name-input');
    const typeInput = document.getElementById('subject-type-input');

    if (title) title.textContent = 'Edit Subject';
    if (idInput) idInput.value = sub.id;
    if (nameInput) nameInput.value = sub.name;
    if (typeInput) typeInput.value = sub.type || 'Theory';

    const thComp = sub.components ? sub.components.find(c => c.type === 'Theory') : null;
    const labComp = sub.components ? sub.components.find(c => c.type === 'Lab') : null;

    const thTotal = document.getElementById('subject-theory-total-classes-input');
    const thTarget = document.getElementById('subject-theory-target-input');
    const thAtt = document.getElementById('subject-theory-attended-input');
    const thMis = document.getElementById('subject-theory-missed-input');

    if (thComp) {
      if (thTotal) thTotal.value = thComp.totalClasses;
      if (thTarget) thTarget.value = thComp.requiredPercentage;
      if (thAtt) thAtt.value = thComp.attended;
      if (thMis) thMis.value = thComp.missed;
    } else {
      if (thTotal) thTotal.value = 40;
      if (thTarget) thTarget.value = AppState.settings.defaultTarget || 75;
      if (thAtt) thAtt.value = 0;
      if (thMis) thMis.value = 0;
    }

    const labTotal = document.getElementById('subject-lab-total-classes-input');
    const labTarget = document.getElementById('subject-lab-target-input');
    const labAtt = document.getElementById('subject-lab-attended-input');
    const labMis = document.getElementById('subject-lab-missed-input');

    if (labComp) {
      if (labTotal) labTotal.value = labComp.totalClasses;
      if (labTarget) labTarget.value = labComp.requiredPercentage;
      if (labAtt) labAtt.value = labComp.attended;
      if (labMis) labMis.value = labComp.missed;
    } else {
      if (labTotal) labTotal.value = 8;
      if (labTarget) labTarget.value = AppState.settings.defaultTarget || 75;
      if (labAtt) labAtt.value = 0;
      if (labMis) labMis.value = 0;
    }

    updateSubjectModalComponentVisibility(sub.type || 'Theory');
    clearSubjectFormErrors();
    updateSubjectFormPreview();
    openModal(modal);
    const modalBody = modal ? modal.querySelector('.modal-body') : null;
    if (modalBody) modalBody.scrollTop = 0;
    if (nameInput) nameInput.focus();
  }

  function clearSubjectFormErrors() {
    [
      'err-subject-name',
      'err-theory-total-classes', 'err-theory-target', 'err-theory-attended', 'err-theory-missed',
      'err-lab-total-classes', 'err-lab-target', 'err-lab-attended', 'err-lab-missed'
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    });
  }

  function updateSubjectFormPreview() {
    const typeInput = document.getElementById('subject-type-input');
    const type = typeInput ? typeInput.value : 'Theory';

    const needsTheory = (type === 'Theory' || type === 'Theory + Lab');
    const needsLab = (type === 'Lab' || type === 'Theory + Lab');

    if (needsTheory) {
      const totalInput = document.getElementById('subject-theory-total-classes-input');
      const attendedInput = document.getElementById('subject-theory-attended-input');
      const missedInput = document.getElementById('subject-theory-missed-input');
      const targetInput = document.getElementById('subject-theory-target-input');

      const previewPercent = document.getElementById('preview-calc-percent');
      const previewStatus = document.getElementById('preview-calc-status');
      const previewDetails = document.getElementById('preview-calc-details');

      const total = Math.max(1, parseInt(totalInput ? totalInput.value : 40, 10) || 40);
      const att = Math.max(0, parseInt(attendedInput ? attendedInput.value : 0, 10) || 0);
      const mis = Math.max(0, parseInt(missedInput ? missedInput.value : 0, 10) || 0);
      const req = Math.min(100, Math.max(1, parseInt(targetInput ? targetInput.value : 75, 10) || 75));

      const stats = calculateSubjectStats({ name: 'Theory', totalClasses: total, attended: att, missed: mis, requiredPercentage: req });

      if (previewPercent) {
        previewPercent.textContent = stats.hasClassesHeld ? `Theory: ${stats.formattedPercentage}` : 'Theory: No classes recorded yet';
      }
      if (previewStatus) {
        previewStatus.textContent = stats.statusText;
        previewStatus.className = 'text-' + (stats.status === 'danger' ? 'danger' : (stats.status === 'caution' ? 'caution' : 'safe'));
      }
      if (previewDetails) {
        previewDetails.textContent = `Held: ${stats.held} • Remaining: ${stats.remaining} • Safe Bunks: ${stats.safeBunks} • Min to Attend: ${stats.minRemainingToAttend}`;
      }
    }

    if (needsLab) {
      const totalInput = document.getElementById('subject-lab-total-classes-input');
      const attendedInput = document.getElementById('subject-lab-attended-input');
      const missedInput = document.getElementById('subject-lab-missed-input');
      const targetInput = document.getElementById('subject-lab-target-input');

      const previewPercent = document.getElementById('preview-calc-lab-percent');
      const previewStatus = document.getElementById('preview-calc-lab-status');
      const previewDetails = document.getElementById('preview-calc-lab-details');

      const total = Math.max(1, parseInt(totalInput ? totalInput.value : 8, 10) || 8);
      const att = Math.max(0, parseInt(attendedInput ? attendedInput.value : 0, 10) || 0);
      const mis = Math.max(0, parseInt(missedInput ? missedInput.value : 0, 10) || 0);
      const req = Math.min(100, Math.max(1, parseInt(targetInput ? targetInput.value : 75, 10) || 75));

      const stats = calculateSubjectStats({ name: 'Lab', totalClasses: total, attended: att, missed: mis, requiredPercentage: req });

      if (previewPercent) {
        previewPercent.textContent = stats.hasClassesHeld ? `Lab: ${stats.formattedPercentage}` : 'Lab: No classes recorded yet';
      }
      if (previewStatus) {
        previewStatus.textContent = stats.statusText;
        previewStatus.className = 'text-' + (stats.status === 'danger' ? 'danger' : (stats.status === 'caution' ? 'caution' : 'safe'));
      }
      if (previewDetails) {
        previewDetails.textContent = `Held: ${stats.held} • Remaining: ${stats.remaining} • Safe Bunks: ${stats.safeBunks} • Min to Attend: ${stats.minRemainingToAttend}`;
      }
    }
  }

  function handleSubjectFormSubmit(e) {
    e.preventDefault();
    clearSubjectFormErrors();

    const nameInput = document.getElementById('subject-name-input');
    const typeInput = document.getElementById('subject-type-input');

    const name = nameInput ? nameInput.value.trim() : '';
    const type = typeInput ? typeInput.value : 'Theory';

    let hasError = false;

    if (!name) {
      const err = document.getElementById('err-subject-name');
      if (err) {
        err.textContent = 'Please enter a subject name.';
        err.style.display = 'block';
      }
      hasError = true;
    } else {
      const duplicateSub = (AppState.subjects || []).find(s =>
        s.id !== AppState.activeEditSubjectId &&
        String(s.name || '').trim().toLowerCase() === name.toLowerCase()
      );
      if (duplicateSub) {
        const err = document.getElementById('err-subject-name');
        if (err) {
          err.textContent = 'A subject with this name already exists.';
          err.style.display = 'block';
        }
        hasError = true;
      }
    }

    const needsTheory = (type === 'Theory' || type === 'Theory + Lab');
    const needsLab = (type === 'Lab' || type === 'Theory + Lab');

    let theoryData = null;
    let labData = null;

    if (needsTheory) {
      const total = parseInt(document.getElementById('subject-theory-total-classes-input').value, 10);
      const target = parseInt(document.getElementById('subject-theory-target-input').value, 10);
      const attended = parseInt(document.getElementById('subject-theory-attended-input').value, 10);
      const missed = parseInt(document.getElementById('subject-theory-missed-input').value, 10);

      if (isNaN(total) || total < 1) {
        const el = document.getElementById('err-theory-total-classes');
        if (el) el.style.display = 'block';
        hasError = true;
      }
      if (isNaN(target) || target < 1 || target > 100) {
        const el = document.getElementById('err-theory-target');
        if (el) el.style.display = 'block';
        hasError = true;
      }
      if (isNaN(attended) || attended < 0) {
        const el = document.getElementById('err-theory-attended');
        if (el) el.style.display = 'block';
        hasError = true;
      }
      if (isNaN(missed) || missed < 0 || (attended + missed > total)) {
        const el = document.getElementById('err-theory-missed');
        if (el) el.style.display = 'block';
        hasError = true;
      }

      theoryData = { total, target, attended, missed };
    }

    if (needsLab) {
      const total = parseInt(document.getElementById('subject-lab-total-classes-input').value, 10);
      const target = parseInt(document.getElementById('subject-lab-target-input').value, 10);
      const attended = parseInt(document.getElementById('subject-lab-attended-input').value, 10);
      const missed = parseInt(document.getElementById('subject-lab-missed-input').value, 10);

      if (isNaN(total) || total < 1) {
        const el = document.getElementById('err-lab-total-classes');
        if (el) el.style.display = 'block';
        hasError = true;
      }
      if (isNaN(target) || target < 1 || target > 100) {
        const el = document.getElementById('err-lab-target');
        if (el) el.style.display = 'block';
        hasError = true;
      }
      if (isNaN(attended) || attended < 0) {
        const el = document.getElementById('err-lab-attended');
        if (el) el.style.display = 'block';
        hasError = true;
      }
      if (isNaN(missed) || missed < 0 || (attended + missed > total)) {
        const el = document.getElementById('err-lab-missed');
        if (el) el.style.display = 'block';
        hasError = true;
      }

      labData = { total, target, attended, missed };
    }

    if (hasError) return;

    if (AppState.activeEditSubjectId) {
      // Edit existing subject
      const sub = AppState.subjects.find(s => s.id === AppState.activeEditSubjectId);
      if (sub) {
        sub.name = name;
        sub.type = type;
        if (!Array.isArray(sub.components)) sub.components = [];

        if (needsTheory && theoryData) {
          let comp = sub.components.find(c => c.type === 'Theory');
          if (comp) {
            comp.totalClasses = theoryData.total;
            comp.totalSemesterClasses = theoryData.total;
            comp.requiredPercentage = theoryData.target;
            comp.attended = theoryData.attended;
            comp.missed = theoryData.missed;
            comp.conducted = theoryData.attended + theoryData.missed;
          } else {
            sub.components.push({
              id: `${sub.id}_comp_theory_${Date.now()}`,
              type: 'Theory',
              name: 'Theory',
              totalClasses: theoryData.total,
              totalSemesterClasses: theoryData.total,
              requiredPercentage: theoryData.target,
              attended: theoryData.attended,
              missed: theoryData.missed,
              conducted: theoryData.attended + theoryData.missed
            });
          }
        } else {
          // If type changed away from theory, remove theory component and orphaned timetable slots
          const removedTheoryIds = new Set(sub.components.filter(c => c.type === 'Theory').map(c => c.id));
          sub.components = sub.components.filter(c => c.type !== 'Theory');
          if (removedTheoryIds.size > 0) {
            const removedSlotIds = new Set(AppState.timetable.filter(sl => removedTheoryIds.has(sl.componentId)).map(sl => sl.id));
            AppState.timetable = AppState.timetable.filter(sl => !removedTheoryIds.has(sl.componentId));
            const todayKeyStr = formatDateKey(new Date());
            Object.keys(AppState.calendarSessions || {}).forEach(sKey => {
              const rec = AppState.calendarSessions[sKey];
              if (rec && removedSlotIds.has(rec.slotId) && rec.date >= todayKeyStr && (rec.status === 'not_recorded' || rec.status === 'upcoming')) {
                delete AppState.calendarSessions[sKey];
              }
            });
          }
        }

        if (needsLab && labData) {
          let comp = sub.components.find(c => c.type === 'Lab');
          if (comp) {
            comp.totalClasses = labData.total;
            comp.totalSemesterClasses = labData.total;
            comp.requiredPercentage = labData.target;
            comp.attended = labData.attended;
            comp.missed = labData.missed;
            comp.conducted = labData.attended + labData.missed;
          } else {
            sub.components.push({
              id: `${sub.id}_comp_lab_${Date.now()}`,
              type: 'Lab',
              name: 'Lab',
              totalClasses: labData.total,
              totalSemesterClasses: labData.total,
              requiredPercentage: labData.target,
              attended: labData.attended,
              missed: labData.missed,
              conducted: labData.attended + labData.missed
            });
          }
        } else {
          // If type changed away from lab, remove lab component and orphaned timetable slots
          const removedLabIds = new Set(sub.components.filter(c => c.type === 'Lab').map(c => c.id));
          sub.components = sub.components.filter(c => c.type !== 'Lab');
          if (removedLabIds.size > 0) {
            const removedSlotIds = new Set(AppState.timetable.filter(sl => removedLabIds.has(sl.componentId)).map(sl => sl.id));
            AppState.timetable = AppState.timetable.filter(sl => !removedLabIds.has(sl.componentId));
            const todayKeyStr = formatDateKey(new Date());
            Object.keys(AppState.calendarSessions || {}).forEach(sKey => {
              const rec = AppState.calendarSessions[sKey];
              if (rec && removedSlotIds.has(rec.slotId) && rec.date >= todayKeyStr && (rec.status === 'not_recorded' || rec.status === 'upcoming')) {
                delete AppState.calendarSessions[sKey];
              }
            });
          }
        }
      }
      showToast(`Subject "${name}" updated`, 'safe');
    } else {
      // Create new subject
      const subjectId = generateId();
      const components = [];

      if (needsTheory && theoryData) {
        components.push({
          id: `${subjectId}_comp_theory`,
          type: 'Theory',
          name: 'Theory',
          totalClasses: theoryData.total,
          totalSemesterClasses: theoryData.total,
          requiredPercentage: theoryData.target,
          attended: theoryData.attended,
          missed: theoryData.missed,
          conducted: theoryData.attended + theoryData.missed
        });
      }

      if (needsLab && labData) {
        components.push({
          id: `${subjectId}_comp_lab`,
          type: 'Lab',
          name: 'Lab',
          totalClasses: labData.total,
          totalSemesterClasses: labData.total,
          requiredPercentage: labData.target,
          attended: labData.attended,
          missed: labData.missed,
          conducted: labData.attended + labData.missed
        });
      }

      const newSub = {
        id: subjectId,
        name,
        type,
        components,
        createdAt: new Date().toISOString()
      };
      AppState.subjects.push(newSub);
      showToast(`Subject "${name}" added`, 'safe');
    }

    reconcileDailySessions();
    saveStateToStorage();
    closeModal(document.getElementById('modal-subject'));
    renderApp();
  }

  // --- DELETE SUBJECT MODAL ---
  function openDeleteSubjectModal(subId) {
    const sub = AppState.subjects.find(s => s.id === subId);
    if (!sub) return;

    AppState.pendingSubjectDeleteId = subId;
    const msg = document.getElementById('delete-confirm-message');
    if (msg) {
      if (sub.type === 'Theory + Lab' || (sub.components && sub.components.length > 1)) {
        msg.textContent = `Are you sure you want to delete "${sub.name}"? This will delete both Theory and Lab attendance components and all related timetable entries. This action cannot be undone.`;
      } else {
        msg.textContent = `Are you sure you want to delete "${sub.name}"? All associated attendance records and timetable entries will also be removed. This action cannot be undone.`;
      }
    }
    openModal(document.getElementById('modal-delete-confirm'));
  }

  function handleConfirmDelete() {
    if (AppState.pendingSubjectDeleteId) {
      const subId = AppState.pendingSubjectDeleteId;
      const sub = AppState.subjects.find(s => s.id === subId);
      const name = sub ? sub.name : 'Subject';

      AppState.subjects = AppState.subjects.filter(s => s.id !== subId);
      AppState.timetable = AppState.timetable.filter(slot => slot.subjectId !== subId);

      AppState.pendingSubjectDeleteId = null;
      reconcileDailySessions();
      saveStateToStorage();
      closeModal(document.getElementById('modal-delete-confirm'));
      renderApp();
      showToast(`Deleted "${name}" and all its attendance components & timetable slots`, 'info');
    } else if (AppState.pendingSlotDeleteId) {
      const slotId = AppState.pendingSlotDeleteId;
      AppState.timetable = AppState.timetable.filter(s => s.id !== slotId);
      if (AppState.tomorrowSelectedMissIds) {
        AppState.tomorrowSelectedMissIds.delete(slotId);
      }
      AppState.pendingSlotDeleteId = null;
      reconcileDailySessions();
      saveStateToStorage();
      closeModal(document.getElementById('modal-delete-confirm'));
      renderApp();
      showToast('Timetable class removed', 'info');
    }
  }

  // --- RECORD TOMORROW ATTENDANCE MODAL ---
  function openRecordAttendanceModal() {
    const tomorrow = getTomorrowDate();
    const tomorrowDayOfWeek = tomorrow.getDay();
    const tomorrowDateKey = formatDateKey(tomorrow);
    const tomorrowDateDisplay = formatDisplayDate(tomorrow);

    const scheduledTomorrow = getTomorrowScheduledClasses(tomorrow);
    if (scheduledTomorrow.length === 0) {
      showToast('No classes scheduled for tomorrow to record', 'info');
      return;
    }

    const sim = simulateTomorrowAttendance(AppState.subjects, scheduledTomorrow, AppState.tomorrowSelectedMissIds);
    const dateLabel = document.getElementById('record-confirm-date');
    const breakdownList = document.getElementById('record-breakdown-list');
    const warningDup = document.getElementById('record-duplicate-warning');
    const dupCb = document.getElementById('record-duplicate-confirm-cb');
    const confirmBtn = document.getElementById('btn-confirm-record-attendance');

    if (dateLabel) dateLabel.textContent = tomorrowDateDisplay;

    const isAlreadyRecorded = AppState.recordedDates.includes(tomorrowDateKey);
    if (warningDup) {
      warningDup.style.display = isAlreadyRecorded ? 'block' : 'none';
    }

    if (dupCb) {
      dupCb.checked = false;
    }

    if (confirmBtn) {
      confirmBtn.disabled = isAlreadyRecorded;
    }

    if (breakdownList) {
      breakdownList.innerHTML = sim.subjectSimulations.map(s => {
        return `
          <div class="record-breakdown-item">
            <div>
              <div class="record-sub-name">${escapeHtml(s.displayName)}</div>
              <div class="record-sub-deltas">
                Attending: <strong>+${s.attendedTomorrow}</strong> • Missing: <strong>+${s.missedTomorrow}</strong> (Total: ${s.totalClasses} classes)
              </div>
            </div>
            <div style="text-align: right;">
              <div>Result: <strong>${s.projectedStats.formattedPercentage}</strong></div>
              <div class="card-subtitle">${s.currentStats.attended + s.attendedTomorrow} att / ${s.currentStats.missed + s.missedTomorrow} miss (${s.projectedStats.remaining} left)</div>
            </div>
          </div>
        `;
      }).join('');
    }

    openModal(document.getElementById('modal-record-attendance'));
  }

  function handleConfirmRecordAttendance() {
    const confirmBtn = document.getElementById('btn-confirm-record-attendance');
    if (confirmBtn && confirmBtn.disabled) return;

    const tomorrow = getTomorrowDate();
    const tomorrowDayOfWeek = tomorrow.getDay();
    const tomorrowDateKey = formatDateKey(tomorrow);
    const tomorrowDateDisplay = formatDisplayDate(tomorrow);

    const isAlreadyRecorded = AppState.recordedDates.includes(tomorrowDateKey);
    const dupCb = document.getElementById('record-duplicate-confirm-cb');
    if (isAlreadyRecorded && dupCb && !dupCb.checked) {
      showToast('Please confirm re-recording by checking the notice box', 'caution');
      return;
    }

    // Disable button to prevent accidental duplicate clicks
    if (confirmBtn) confirmBtn.disabled = true;

    const scheduledTomorrow = getTomorrowScheduledClasses(tomorrow);
    const sim = simulateTomorrowAttendance(AppState.subjects, scheduledTomorrow, AppState.tomorrowSelectedMissIds);
    const missSet = AppState.tomorrowSelectedMissIds instanceof Set
      ? AppState.tomorrowSelectedMissIds
      : new Set(scheduledTomorrow.map(s => s.id));

    const historyRecordItem = {
      id: generateId(),
      dateKey: tomorrowDateKey,
      displayDate: tomorrowDateDisplay,
      recordedAt: new Date().toISOString(),
      entries: [],
      sessionSnapshots: []
    };

    const appliedDeltasByComponent = new Map();

    // Sync tomorrow's calendarSessions per scheduled slot to prevent double counting with Calendar / Quick Attendance
    scheduledTomorrow.forEach(slot => {
      const sessionKey = `${tomorrowDateKey}_${slot.id}`;
      const prevRec = AppState.calendarSessions[sessionKey] || null;
      const oldStatus = prevRec ? prevRec.status : 'not_recorded';
      if (oldStatus === 'cancelled' || oldStatus === 'holiday') return;

      const targetStatus = missSet.has(slot.id) ? 'missed' : 'attended';
      const deltaAtt = (targetStatus === 'attended' ? 1 : 0) - (oldStatus === 'attended' ? 1 : 0);
      const deltaMiss = (targetStatus === 'missed' ? 1 : 0) - (oldStatus === 'missed' ? 1 : 0);

      const comp = findComponent(slot.subjectId, slot.componentId);
      if (!comp) return;

      const curAtt = comp.attended || 0;
      const curMiss = comp.missed || 0;
      const newAtt = Math.max(0, curAtt + deltaAtt);
      const newMiss = Math.max(0, curMiss + deltaMiss);
      const total = comp.totalClasses || 40;
      if (newAtt + newMiss > total) {
        return;
      }

      historyRecordItem.sessionSnapshots.push({
        sessionKey,
        previousRecord: prevRec ? JSON.parse(JSON.stringify(prevRec)) : null
      });

      comp.attended = newAtt;
      comp.missed = newMiss;
      comp.conducted = newAtt + newMiss;

      AppState.calendarSessions[sessionKey] = {
        id: prevRec ? prevRec.id : generateId(),
        sessionKey,
        date: tomorrowDateKey,
        slotId: slot.id,
        subjectId: slot.subjectId,
        componentId: slot.componentId,
        componentType: slot.componentType || comp.type || 'Theory',
        status: targetStatus,
        note: 'Recorded via Tomorrow Planner',
        updatedAt: new Date().toISOString()
      };

      const agg = appliedDeltasByComponent.get(comp.id) || { attended: 0, missed: 0 };
      agg.attended += deltaAtt;
      agg.missed += deltaMiss;
      appliedDeltasByComponent.set(comp.id, agg);
    });

    // Record summary entries strictly for matching components
    sim.subjectSimulations.forEach(simItem => {
      const agg = appliedDeltasByComponent.get(simItem.componentId);
      if (!agg) return;
      historyRecordItem.entries.push({
        subjectId: simItem.subjectId,
        componentId: simItem.componentId,
        componentType: simItem.componentType,
        subjectName: simItem.name,
        displayName: simItem.displayName,
        attendedDelta: agg.attended,
        missedDelta: agg.missed,
        conductedDelta: agg.attended + agg.missed
      });
    });

    if (!AppState.recordedDates.includes(tomorrowDateKey)) {
      AppState.recordedDates.push(tomorrowDateKey);
    }
    AppState.history.unshift(historyRecordItem);

    saveStateToStorage();
    closeModal(document.getElementById('modal-record-attendance'));
    renderApp();

    showToast(`Attendance successfully recorded for ${tomorrowDateDisplay}!`, 'safe');
  }

  function handleUndoRecordAttendance() {
    const tomorrow = getTomorrowDate();
    const tomorrowDateKey = formatDateKey(tomorrow);

    const histIndex = AppState.history.findIndex(h => h.dateKey === tomorrowDateKey);
    if (histIndex === -1) {
      showToast('No record found to undo', 'info');
      return;
    }

    const histItem = AppState.history[histIndex];

    histItem.entries.forEach(entry => {
      const comp = findComponent(entry.subjectId, entry.componentId);
      if (comp) {
        comp.attended = Math.max(0, (comp.attended || 0) - entry.attendedDelta);
        comp.missed = Math.max(0, (comp.missed || 0) - (entry.missedDelta || 0));
        comp.conducted = comp.attended + comp.missed;
      }
    });

    if (Array.isArray(histItem.sessionSnapshots)) {
      histItem.sessionSnapshots.forEach(snap => {
        if (snap.previousRecord) {
          AppState.calendarSessions[snap.sessionKey] = snap.previousRecord;
        } else {
          delete AppState.calendarSessions[snap.sessionKey];
        }
      });
    }

    AppState.history.splice(histIndex, 1);
    AppState.recordedDates = AppState.recordedDates.filter(d => d !== tomorrowDateKey);

    saveStateToStorage();
    renderApp();
    showToast(`Reverted recorded attendance for ${histItem.displayDate}`, 'info');
  }

  // --- RESET ALL DATA MODAL ---
  function openResetDataModal() {
    const input = document.getElementById('reset-type-confirm');
    const confirmBtn = document.getElementById('btn-confirm-reset-data');
    if (input) input.value = '';
    if (confirmBtn) confirmBtn.disabled = true;
    openModal(document.getElementById('modal-reset-data'));
  }

  function handleConfirmResetData() {
    // Guard: require RESET typed in confirmation input
    const confirmInput = document.getElementById('reset-type-confirm');
    if (!confirmInput || confirmInput.value.trim().toUpperCase() !== 'RESET') return;

    try {
      // Clear all localStorage keys
      Object.values(STORAGE_KEYS).forEach(key => {
        try { localStorage.removeItem(key); } catch (_) {}
      });
    } catch (e) {
      console.error('Reset localStorage error:', e);
    }

    // Reset AppState to clean defaults
    AppState.subjects = [];
    AppState.timetable = [];
    AppState.settings = { ...DEFAULT_SETTINGS };
    AppState.history = [];
    AppState.recordedDates = [];
    AppState.readNotificationIds = new Set();
    AppState.tomorrowSelectedMissIds = null;
    AppState.tomorrowSelectedDate = null;
    AppState.calendarSessions = {};
    AppState.academicEvents = [];
    AppState.isTimetableFinalized = false;
    AppState.isTimetableEditMode = false;
    AppState.timetableShowSunday = false;
    AppState.isSetupCompleted = false;
    AppState.appMode = APP_MODES.SETUP;
    AppState.currentView = 'dashboard';
    AppState.sidebarState = SIDEBAR_STATES.EXPANDED;
    AppState.timetableSubView = 'weekly';
    AppState.semesterSettings = getDefaultSemesterDates();
    AppState.pendingSubjectDeleteId = null;
    AppState.pendingSlotDeleteId = null;
    AppState.quickAttendanceDate = '';
    AppState.quickAttendanceViewMode = 'queue';
    AppState.lastQuickUndoAction = null;
    AppState.holidayPrefs = { ...DEFAULT_HOLIDAY_PREFS };
    AppState.holidayWorkingDayOverrides = new Set();

    applyTheme(AppState.settings.theme);
    applySidebarState(AppState.sidebarState, { persist: false });
    closeModal(document.getElementById('modal-reset-data'));
    switchView('dashboard');
    showToast('All application data was completely reset', 'danger');
  }

  /* ==========================================================================
     9. Import / Export Data
     ========================================================================== */
  function exportDataAsJson() {
    const data = {
      version: '2.2.0',
      exportedAt: new Date().toISOString(),
      subjects: AppState.subjects,
      timetable: AppState.timetable,
      timetableFinalized: AppState.isTimetableFinalized,
      timetableShowSunday: AppState.timetableShowSunday,
      semesterSettings: AppState.semesterSettings,
      calendarSessions: AppState.calendarSessions,
      academicEvents: AppState.academicEvents,
      settings: AppState.settings,
      history: AppState.history,
      recordedDates: AppState.recordedDates,
      setupCompleted: AppState.isSetupCompleted,
      sidebarState: AppState.sidebarState,
      holidayPrefs: getNormalizedHolidayPrefs(),
      holidayWorkingDayOverrides: Array.from(AppState.holidayWorkingDayOverrides || [])
    };

    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bunkmate_backup_${formatDateKey(new Date())}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    showToast('JSON backup exported successfully', 'safe');
  }

  function handleImportFile(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = function (event) {
      try {
        const parsed = JSON.parse(event.target.result);
        if (!parsed || typeof parsed !== 'object') {
          throw new Error('Invalid JSON format');
        }

        if (Array.isArray(parsed.subjects)) {
          AppState.subjects = parsed.subjects.map(migrateSubject);
        }
        if (Array.isArray(parsed.timetable)) {
          AppState.timetable = normalizeTimetable(parsed.timetable, AppState.subjects);
        }
        if (parsed.timetableFinalized !== undefined) {
          AppState.isTimetableFinalized = !!parsed.timetableFinalized;
        } else if (parsed.setupCompleted && AppState.timetable.length > 0) {
          AppState.isTimetableFinalized = true;
        }
        AppState.isTimetableEditMode = false;
        if (parsed.semesterSettings && typeof parsed.semesterSettings === 'object') {
          AppState.semesterSettings = { ...getDefaultSemesterDates(), ...parsed.semesterSettings };
        }
        if (parsed.timetableShowSunday !== undefined) {
          AppState.timetableShowSunday = !!parsed.timetableShowSunday;
        }
        if (parsed.calendarSessions && typeof parsed.calendarSessions === 'object' && !Array.isArray(parsed.calendarSessions)) {
          AppState.calendarSessions = parsed.calendarSessions;
        }
        if (Array.isArray(parsed.academicEvents)) {
          AppState.academicEvents = parsed.academicEvents;
        }
        if (parsed.settings && typeof parsed.settings === 'object') {
          AppState.settings = { ...DEFAULT_SETTINGS, ...parsed.settings };
        }
        if (Array.isArray(parsed.history)) {
          AppState.history = normalizeHistory(parsed.history, AppState.subjects);
        }
        if (Array.isArray(parsed.recordedDates)) {
          AppState.recordedDates = parsed.recordedDates;
        }
        if (parsed.holidayPrefs && typeof parsed.holidayPrefs === 'object' && !Array.isArray(parsed.holidayPrefs)) {
          AppState.holidayPrefs = {
            includeIndiaNational: typeof parsed.holidayPrefs.includeIndiaNational === 'boolean' ? parsed.holidayPrefs.includeIndiaNational : true,
            includeTamilNadu: typeof parsed.holidayPrefs.includeTamilNadu === 'boolean' ? parsed.holidayPrefs.includeTamilNadu : true
          };
          saveHolidayPrefs();
        }
        if (Array.isArray(parsed.holidayWorkingDayOverrides)) {
          AppState.holidayWorkingDayOverrides = new Set(
            parsed.holidayWorkingDayOverrides.filter(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
          );
          saveHolidayWorkingDayOverrides();
        }
        if (parsed.setupCompleted !== undefined) {
          AppState.isSetupCompleted = !!parsed.setupCompleted;
        } else if (parsed.isSetupCompleted !== undefined) {
          AppState.isSetupCompleted = !!parsed.isSetupCompleted;
        } else {
          AppState.isSetupCompleted = isSetupConfigurationValid();
        }
        if (parsed.sidebarState) {
          applySidebarState(parsed.sidebarState, { persist: true });
        }

        AppState.appMode = getEffectiveAppMode();
        saveStateToStorage();
        applyTheme(AppState.settings.theme);
        if (AppState.appMode === APP_MODES.DAILY) {
          closeSetupWizard();
        }
        renderApp();
        showToast('Backup restored successfully!', 'safe');
      } catch (err) {
        console.error('Import error:', err);
        showToast('Error importing file: Invalid format', 'danger');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  /* ==========================================================================
     10. Theme Handling
     ========================================================================== */
  function applyTheme(theme) {
    const root = document.documentElement;
    let effective = theme;
    if (theme === 'system') {
      effective = (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark';
    }
    root.setAttribute('data-theme', effective);

    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme && typeof metaTheme.setAttribute === 'function') {
      metaTheme.setAttribute('content', effective === 'light' ? '#ffffff' : '#0b111e');
    }

    const themeSelect = document.getElementById('setting-theme-select');
    if (themeSelect) themeSelect.value = theme;
  }

  function toggleTheme() {
    const effectiveTheme = document.documentElement.getAttribute('data-theme') ||
      (AppState.settings.theme === 'system'
        ? ((window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) ? 'light' : 'dark')
        : AppState.settings.theme);
    const newTheme = effectiveTheme === 'dark' ? 'light' : 'dark';
    AppState.settings.theme = newTheme;
    saveStateToStorage();
    applyTheme(newTheme);
    showToast(`Switched to ${newTheme} mode`, 'info');
  }

  /* ==========================================================================
     11. Toast Notifications System (Disabled across desktop & mobile)
     ========================================================================== */
  function showToast(message, type = 'info', undoCallback = null) {
    const container = document.getElementById('toast-container');
    if (container && container.innerHTML) {
      container.innerHTML = '';
    }
  }

  /* ==========================================================================
     11B. Notification Centre System
     ========================================================================== */

  function formatTime12(timeStr) {
    if (!timeStr) return '';
    const parts = timeStr.split(':');
    if (parts.length < 2) return timeStr;
    let h = parseInt(parts[0], 10);
    const m = parts[1];
    if (isNaN(h)) return timeStr;
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12;
    if (h === 0) h = 12;
    return `${h}:${m} ${ampm}`;
  }

  /**
   * Generate real-time notifications dynamically from existing attendance & timetable data.
   * Completely independent for Theory and Lab components.
   * Avoids duplicate notifications via deterministic IDs.
   */
  function generateNotifications() {
    const notifs = [];
    const cautionMargin = AppState.settings ? (AppState.settings.cautionMargin || 2.0) : 2.0;
    const alertSvgIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
    const calendarClockSvgIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v4"/><path d="M16 2v4"/><path d="M21 12V6a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h7"/><path d="M3 10h18"/><circle cx="17.5" cy="17.5" r="4"/><path d="M17.5 15.8v1.7l1.1.8"/></svg>';

    // A. Critical Attendance Alerts & Risk Warnings (Component Specific)
    (AppState.subjects || []).forEach(subject => {
      if (!Array.isArray(subject.components)) return;
      subject.components.forEach(comp => {
        const stats = calculateSubjectStats(comp, cautionMargin);
        const compLabel = comp.name && comp.name !== comp.type ? `${comp.type} (${comp.name})` : comp.type;
        const targetSummary = `${stats.formattedPercentage} / ${comp.requiredPercentage}% target`;

        // 1. Danger: Attendance shortage below required percentage
        if (stats.status === 'danger') {
          notifs.push({
            id: `alert_danger_${subject.id}_${comp.id}`,
            type: 'alert',
            severity: 'danger',
            icon: alertSvgIcon,
            title: `${subject.name} • ${compLabel}`,
            badgeText: 'Below target',
            statsChip: `${stats.formattedPercentage} / ${comp.requiredPercentage}%`,
            percentage: stats.percentage,
            message: '',
            summaryText: targetSummary,
            contextLabel: targetSummary,
            actionText: 'Review attendance →',
            actionTarget: 'subject',
            subjectId: subject.id,
            componentId: comp.id
          });
        }
        // 2. Caution: Near threshold or very few safe bunks remaining (<= 1)
        else if (stats.status === 'caution' || (stats.safeBunks <= 1 && stats.held > 0)) {
          notifs.push({
            id: `alert_caution_${subject.id}_${comp.id}`,
            type: 'alert',
            severity: 'caution',
            icon: alertSvgIcon,
            title: `${subject.name} • ${compLabel}`,
            badgeText: 'Risk warning',
            statsChip: `${stats.formattedPercentage} / ${comp.requiredPercentage}%`,
            percentage: stats.percentage,
            message: '',
            summaryText: targetSummary,
            contextLabel: targetSummary,
            actionText: 'Review attendance →',
            actionTarget: 'subject',
            subjectId: subject.id,
            componentId: comp.id
          });
        }
      });
    });

    // B. Upcoming Class Reminders (Today upcoming + Tomorrow only; excludes day after tomorrow onward)
    if (Array.isArray(AppState.timetable) && AppState.timetable.length > 0) {
      const now = new Date();
      const currentMinutes = now.getHours() * 60 + now.getMinutes();

      const upcomingSlots = [];
      for (let offset = 0; offset <= 1; offset++) {
        const targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
        const targetDateKey = formatDateKey(targetDate);
        const checkDay = targetDate.getDay();

        if (isDateHoliday(targetDateKey).isHoliday) continue;

        const daySessions = getDateSessions(targetDateKey, now)
          .filter(s => s && s.status !== 'cancelled' && s.status !== 'holiday' && !s.isHoliday);

        for (const session of daySessions) {
          if (offset === 0 && session.startTime) {
            const slotMinutes = parseTimeToMinutes(session.startTime);
            if (slotMinutes <= currentMinutes) {
              continue;
            }
          }
          upcomingSlots.push({ session, offset, checkDay });
        }
      }

      upcomingSlots.forEach(({ session, offset, checkDay }) => {
        const subject = session.subject || (AppState.subjects ? AppState.subjects.find(s => s.id === session.subjectId) : null);
        const subName = subject ? subject.name : 'Class';
        const compLabel = session.componentType || 'Theory';

        const dayStr = offset === 0 ? 'Today' : 'Tomorrow';
        const timeStr = session.startTime ? formatTime12(session.startTime) : 'Time not set';
        const roomStr = session.label ? ` • ${session.label}` : '';

        notifs.push({
          id: `upcoming_${session.slotId}_${checkDay}`,
          type: 'schedule',
          severity: 'info',
          icon: calendarClockSvgIcon,
          title: `${subName} • ${compLabel}`,
          badgeText: '',
          statsChip: timeStr,
          percentage: null,
          message: `${dayStr} at ${timeStr}${roomStr}`,
          summaryText: '',
          contextLabel: '',
          actionText: 'View timetable →',
          actionTarget: 'timetable',
          slotId: session.slotId
        });
      });
    }

    // Attach read status
    notifs.forEach(n => {
      n.isRead = AppState.readNotificationIds instanceof Set
        ? AppState.readNotificationIds.has(n.id)
        : false;
    });

    return notifs;
  }

  /**
   * Render and synchronize notification center badge and dropdown panel
   */
  function updateNotificationCenter() {
    const notifs = generateNotifications();
    const unreadCount = notifs.filter(n => !n.isRead).length;

    // 1. Update bell badge
    const badge = document.getElementById('notification-badge');
    if (badge) {
      if (unreadCount > 0) {
        badge.style.display = 'flex';
        badge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
        badge.setAttribute('aria-label', `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`);
      } else {
        badge.style.display = 'none';
        badge.removeAttribute('aria-label');
      }
    }

    // 2. Filter notifications according to active tab
    const currentTab = AppState.notificationTab || 'all';
    let filtered = notifs;
    if (currentTab === 'alerts') {
      filtered = notifs.filter(n => n.type === 'alert');
    } else if (currentTab === 'upcoming') {
      filtered = notifs.filter(n => n.type === 'schedule');
    }

    // 3. Update tab counts & active classes
    const tabAll = document.getElementById('tab-notif-all');
    const tabAlerts = document.getElementById('tab-notif-alerts');
    const tabUpcoming = document.getElementById('tab-notif-upcoming');

    const alertCount = notifs.filter(n => n.type === 'alert').length;
    const upcomingCount = notifs.filter(n => n.type === 'schedule').length;

    const setTabContent = (btn, label, count, isActive) => {
      if (!btn) return;
      btn.innerHTML = `<span class="notif-tab-label">${label}</span><span class="notif-tab-count">${count}</span>`;
      btn.className = `notif-tab ${isActive ? 'active' : ''}`;
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    };
    setTabContent(tabAll, 'All', notifs.length, currentTab === 'all');
    setTabContent(tabAlerts, 'Alerts', alertCount, currentTab === 'alerts');
    setTabContent(tabUpcoming, 'Upcoming', upcomingCount, currentTab === 'upcoming');

    // 4. Render notification items or empty state
    const listEl = document.getElementById('notification-list');
    if (!listEl) return;

    if (filtered.length === 0) {
      let emptyIcon = '✨';
      let emptyTitle = 'You’re all caught up!';
      let emptyDesc = 'No attendance alerts or upcoming classes right now. Keep up the good work!';

      if (currentTab === 'alerts') {
        emptyIcon = '✨';
        emptyTitle = 'All subjects on track!';
        emptyDesc = 'No attendance shortages or threshold risk warnings detected.';
      } else if (currentTab === 'upcoming') {
        emptyIcon = '🗓️';
        emptyTitle = 'No upcoming classes scheduled';
        emptyDesc = 'Add slots to your weekly timetable to see class reminders here.';
      }

      listEl.innerHTML = `
        <div class="notif-empty-state">
          <div class="notif-empty-icon">${emptyIcon}</div>
          <div class="notif-empty-title">${emptyTitle}</div>
          <div class="notif-empty-desc">${emptyDesc}</div>
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered.map(n => {
      const displayMsg = n.summaryText || n.message || '';
      const pctWidth = n.type === 'alert'
        ? Math.max(0, Math.min(100, Number(n.percentage) || 0)).toFixed(1)
        : 0;

      return `
      <div class="notification-item ${n.isRead ? '' : 'unread'}" data-notif-id="${n.id}" role="listitem">
        <div class="notif-icon-wrap">
          <span class="notif-unread-dot ${n.severity}${n.isRead ? ' is-read' : ''}" aria-hidden="true"></span>
          <div class="notif-badge-icon ${n.severity}">
            ${n.icon}
          </div>
        </div>
        <div class="notif-content-col">
          <div class="notif-top-row">
            <span class="notif-item-title">${escapeHtml(n.title)}</span>
            ${n.badgeText ? `<span class="notif-status-text ${n.severity}">${escapeHtml(n.badgeText)}</span>` : ''}
          </div>
          ${n.type === 'alert' ? `
          <div class="notif-progress-track" aria-hidden="true">
            <div class="notif-progress-fill ${n.severity}" style="width: ${pctWidth}%;"></div>
          </div>` : ''}
          ${displayMsg ? `<p class="notif-item-msg">${escapeHtml(displayMsg)}</p>` : ''}
          <div class="notif-bottom-row">
            <button type="button" class="notif-action-btn" data-action="${n.actionTarget}" data-subject-id="${n.subjectId || ''}">
              ${escapeHtml(n.actionText)}
            </button>
          </div>
        </div>
      </div>
    `;
    }).join('');

    // Attach click handlers on notification cards & action buttons
    listEl.querySelectorAll('.notification-item').forEach(item => {
      const notifId = item.getAttribute('data-notif-id');
      const actionBtn = item.querySelector('.notif-action-btn');

      const handleItemAction = (e) => {
        markNotificationAsRead(notifId);

        const target = actionBtn ? actionBtn.getAttribute('data-action') : null;
        const subId = actionBtn ? actionBtn.getAttribute('data-subject-id') : null;

        closeNotificationPanel();

        if (target === 'subject') {
          switchView('subjects');
          if (subId) {
            setTimeout(() => {
              const card = document.querySelector(`.subject-card[data-subject-id="${subId}"]`);
              if (card) {
                card.scrollIntoView({ behavior: 'smooth', block: 'center' });
                card.style.outline = '2px solid var(--color-primary)';
                setTimeout(() => { card.style.outline = ''; }, 2000);
              }
            }, 100);
          }
        } else if (target === 'timetable') {
          switchView('timetable');
        }
      };

      item.addEventListener('click', (e) => {
        handleItemAction(e);
      });
    });
  }

  function toggleNotificationPanel(forceOpen = null) {
    const panel = document.getElementById('notification-panel');
    if (!panel) return;

    const isOpen = panel.style.display !== 'none' && panel.style.display !== '';
    const shouldOpen = forceOpen !== null ? forceOpen : !isOpen;

    if (shouldOpen) {
      openNotificationPanel();
    } else {
      closeNotificationPanel();
    }
  }

  function positionNotificationPanel() {
    const panel = document.getElementById('notification-panel');
    const btn = document.getElementById('btn-toggle-notifications');
    if (!panel || panel.style.display === 'none' || !btn) return;

    const viewportW = window.innerWidth || (document.documentElement ? document.documentElement.clientWidth : 1280) || 1280;
    const viewportH = window.innerHeight || (document.documentElement ? document.documentElement.clientHeight : 800) || 800;

    if (typeof btn.getBoundingClientRect !== 'function') return;
    const bellRect = btn.getBoundingClientRect();
    if (!bellRect || bellRect.width <= 0 || bellRect.bottom <= 0) return;

    const isMobile = viewportW <= 768;
    const edgeMargin = viewportW <= 360 ? 10 : 12;
    const targetWidth = isMobile
      ? Math.min(352, viewportW - edgeMargin * 2)
      : Math.min(380, viewportW - 32);

    const themeAllowance = Math.max(0, (viewportW - bellRect.right) - edgeMargin);
    const idealRightPx = Math.max(edgeMargin, viewportW - (bellRect.right + Math.min(themeAllowance, isMobile ? 48 : 0)));
    const clampedRightPx = Math.min(idealRightPx, Math.max(edgeMargin, viewportW - targetWidth - edgeMargin));
    const panelLeftPx = viewportW - clampedRightPx - targetWidth;
    const bellCenterX = bellRect.left + bellRect.width / 2;
    const caretRightPx = Math.max(18, Math.min(targetWidth - 22, (panelLeftPx + targetWidth) - bellCenterX));

    const mobileNav = document.getElementById('mobile-bottom-nav');
    let bottomBoundary = viewportH - 16;
    if (isMobile) {
      if (mobileNav && typeof mobileNav.getBoundingClientRect === 'function') {
        const navRect = mobileNav.getBoundingClientRect();
        if (navRect && navRect.height > 0 && navRect.top > 120) {
          bottomBoundary = Math.min(bottomBoundary, navRect.top - 10);
        } else {
          bottomBoundary = Math.min(bottomBoundary, viewportH - 82);
        }
      } else {
        bottomBoundary = Math.min(bottomBoundary, viewportH - 82);
      }
    }

    const topPx = Math.round(bellRect.bottom + 8);
    const maxAvailHeight = Math.max(200, Math.floor(bottomBoundary - topPx));
    const panelMaxHeight = Math.min(isMobile ? 420 : 480, maxAvailHeight);

    panel.style.position = 'fixed';
    panel.style.top = `${topPx}px`;
    panel.style.right = `${Math.round(clampedRightPx)}px`;
    panel.style.left = 'auto';
    panel.style.width = `${Math.round(targetWidth)}px`;
    panel.style.maxHeight = `${panelMaxHeight}px`;
    if (panel.style && typeof panel.style.setProperty === 'function') {
      panel.style.setProperty('--notif-caret-right', `${Math.round(caretRightPx)}px`);
    }
  }

  function openNotificationPanel() {
    const panel = document.getElementById('notification-panel');
    const btn = document.getElementById('btn-toggle-notifications');
    if (!panel) return;

    panel.style.display = 'flex';
    if (btn) btn.setAttribute('aria-expanded', 'true');
    updateNotificationCenter();
    positionNotificationPanel();
  }

  function closeNotificationPanel() {
    const panel = document.getElementById('notification-panel');
    const btn = document.getElementById('btn-toggle-notifications');
    if (!panel) return;

    panel.style.display = 'none';
    if (btn) btn.setAttribute('aria-expanded', 'false');
  }

  function markAllNotificationsAsRead() {
    const notifs = generateNotifications();
    notifs.forEach(n => AppState.readNotificationIds.add(n.id));
    saveStateToStorage();
    updateNotificationCenter();
    showToast('All notifications marked as read', 'safe');
  }

  function markNotificationAsRead(id) {
    if (!id) return;
    AppState.readNotificationIds.add(id);
    saveStateToStorage();
    updateNotificationCenter();
  }

  /* ==========================================================================
     12. Router & View Switching
     ========================================================================== */
  function switchView(viewName) {
    let activeNav = viewName;
    if (viewName === 'calendar') {
      AppState.timetableSubView = 'calendar';
      viewName = 'timetable';
      activeNav = 'calendar';
    } else if (viewName === 'timetable') {
      AppState.timetableSubView = 'weekly';
      activeNav = 'timetable';
    }

    const validViews = ['dashboard', 'quick-attendance', 'tomorrow', 'subjects', 'timetable', 'simulator', 'settings'];
    if (!validViews.includes(viewName)) {
      viewName = 'dashboard';
      activeNav = 'dashboard';
    }

    AppState.currentView = viewName;
    if (viewName === 'tomorrow') {
      // Reopening Tomorrow Planner recalculates automatically with all tomorrow's classes
      AppState.tomorrowSelectedMissIds = null;
    } else if (viewName === 'quick-attendance') {
      AppState.quickAttendanceDate = formatDateKey(new Date());
      AppState.quickAttendanceViewMode = 'queue';
    }

    document.querySelectorAll('.app-view').forEach(view => {
      view.classList.remove('active');
    });
    const targetView = document.getElementById(`view-${viewName}`);
    if (targetView) targetView.classList.add('active');

    document.querySelectorAll('.nav-link').forEach(link => {
      if (link.getAttribute('data-nav') === activeNav) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });

    document.querySelectorAll('.mobile-nav-item').forEach(link => {
      if (link.getAttribute('data-nav') === activeNav) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });

    const pageTitle = document.getElementById('page-title');
    if (pageTitle) {
      const titles = {
        dashboard: 'Dashboard',
        'quick-attendance': 'Daily Attendance',
        tomorrow: 'Tomorrow Planner',
        subjects: 'Subjects Management',
        timetable: 'Weekly Timetable',
        calendar: 'Academic Calendar & History',
        simulator: 'What-If Simulator',
        settings: 'Settings & Data'
      };
      pageTitle.textContent = titles[activeNav] || titles[viewName] || 'Dashboard';
    }

    if (document.body && document.body.classList) {
      document.body.classList.toggle('view-timetable-active', activeNav === 'timetable' || viewName === 'timetable' || viewName === 'calendar');
    }
    const ttMenuEl = document.getElementById('topbar-tt-menu');
    const ttMoreBtnEl = document.getElementById('btn-tt-topbar-more');
    if (ttMenuEl) ttMenuEl.hidden = true;
    if (ttMoreBtnEl) ttMoreBtnEl.setAttribute('aria-expanded', 'false');

    window.scrollTo({ top: 0, behavior: 'smooth' });

    closeMobileSidebar();
    const mobileMoreEl = document.getElementById('mobile-more-sheet');
    if (mobileMoreEl) {
      mobileMoreEl.classList.remove('open');
      mobileMoreEl.style.display = 'none';
    }

    renderApp();
  }

  function handleHashChange() {
    const hash = window.location.hash.replace('#', '') || 'dashboard';
    switchView(hash);
  }

  /* ==========================================================================
     13. Main App Render Loop
     ========================================================================== */
  function renderApp() {
    const headerDate = document.getElementById('header-date');
    if (headerDate) {
      headerDate.textContent = formatDisplayDate(new Date());
    }

    updateSidebarSummary();
    updateNotificationCenter();

    switch (AppState.currentView) {
      case 'dashboard':
        renderDashboard();
        break;
      case 'quick-attendance':
        renderQuickAttendance();
        break;
      case 'tomorrow':
        renderTomorrowPlanner();
        break;
      case 'subjects':
        renderFullSubjects();
        break;
      case 'timetable':
        renderTimetable();
        break;
      case 'simulator':
        initSimulatorView();
        break;
      case 'settings':
        renderSettings();
        break;
      default:
        renderDashboard();
    }

    const now = new Date();
    lastAttendanceRefreshDateKey = formatDateKey(now);
    lastAttendanceTimingSignature = getTodayTimingSignature(now);
    if (isSessionTimingWatcherActive) {
      scheduleSessionTimingWatcher(now);
    }
  }

  function renderSettings() {
    const marginInput = document.getElementById('setting-caution-margin');
    const targetInput = document.getElementById('setting-default-target');
    const themeSelect = document.getElementById('setting-theme-select');

    if (marginInput) marginInput.value = AppState.settings.cautionMargin;
    if (targetInput) targetInput.value = AppState.settings.defaultTarget;
    if (themeSelect) themeSelect.value = AppState.settings.theme;

    renderClassReminderSettings();
    renderHolidaySettings();
  }

  function renderHolidaySettings() {
    const toggleNat = document.getElementById('setting-holiday-india-national');
    const toggleTn = document.getElementById('setting-holiday-tamil-nadu');
    const badge = document.getElementById('holiday-settings-badge');
    const summary = document.getElementById('holiday-settings-summary');
    const prefs = getNormalizedHolidayPrefs();

    if (toggleNat) toggleNat.checked = prefs.includeIndiaNational;
    if (toggleTn) toggleTn.checked = prefs.includeTamilNadu;

    const activeList = getEnabledBuiltInHolidays();
    const overrideCount = AppState.holidayWorkingDayOverrides instanceof Set
      ? AppState.holidayWorkingDayOverrides.size
      : 0;

    if (badge) {
      if (prefs.includeIndiaNational && prefs.includeTamilNadu) {
        badge.textContent = '2027 Active';
        badge.className = 'badge badge-holiday';
      } else if (prefs.includeIndiaNational || prefs.includeTamilNadu) {
        badge.textContent = 'Partial';
        badge.className = 'badge badge-primary';
      } else {
        badge.textContent = 'Off';
        badge.className = 'badge badge-subtle';
      }
    }

    if (summary) {
      const overrideNote = overrideCount > 0
        ? ` ${overrideCount} Working Day ${overrideCount === 1 ? 'override' : 'overrides'} active.`
        : '';
      summary.innerHTML = `${activeList.length} automatic 2027 ${activeList.length === 1 ? 'holiday' : 'holidays'} enabled.${escapeHtml(overrideNote)} College-specific working days can be restored on any holiday date using <strong>Mark as Working Day</strong> in the Academic Calendar.`;
    }
  }

  /* ==========================================================================
     Local 15-Minute-Before-Class Notifications (Option C — No Backend)
     ========================================================================== */
  function pruneSentReminderKeys(keys, todayKey) {
    const prefix = `${todayKey}_`;
    return (Array.isArray(keys) ? keys : []).filter(k => typeof k === 'string' && k.startsWith(prefix));
  }

  function saveSentReminderKeys() {
    try {
      const todayKey = formatDateKey(new Date());
      const pruned = pruneSentReminderKeys(Array.from(AppState.sentReminderKeys || []), todayKey);
      AppState.sentReminderKeys = new Set(pruned);
      localStorage.setItem(STORAGE_KEYS.SENT_REMINDERS, JSON.stringify(pruned));
    } catch (_) {
      // Ignore storage quota/access errors
    }
  }

  function getNotificationPermissionState() {
    if (typeof Notification === 'undefined' || !Notification) return 'unsupported';
    return Notification.permission || 'default';
  }

  function renderClassReminderSettings() {
    const badge = document.getElementById('notif-permission-badge');
    const toggle = document.getElementById('setting-class-reminders-toggle');
    const note = document.getElementById('notif-permission-note');
    const btnReq = document.getElementById('btn-request-notif-permission');
    const btnTest = document.getElementById('btn-send-test-reminder');
    const perm = getNotificationPermissionState();
    const enabled = Boolean(AppState.settings && AppState.settings.classRemindersEnabled);

    if (badge) {
      if (perm === 'granted') {
        badge.textContent = enabled ? 'Active' : 'Allowed';
        badge.className = enabled ? 'badge badge-safe' : 'badge badge-primary';
      } else if (perm === 'denied') {
        badge.textContent = 'Blocked';
        badge.className = 'badge badge-danger';
      } else if (perm === 'unsupported') {
        badge.textContent = 'Unsupported';
        badge.className = 'badge badge-subtle';
      } else {
        badge.textContent = 'Not Set';
        badge.className = 'badge badge-subtle';
      }
    }

    if (toggle) {
      toggle.checked = enabled && perm === 'granted';
      toggle.disabled = (perm === 'unsupported' || perm === 'denied');
    }

    if (btnReq) {
      btnReq.hidden = (perm !== 'default');
    }

    if (btnTest) {
      btnTest.hidden = (perm !== 'granted');
    }

    if (note) {
      if (perm === 'unsupported') {
        note.hidden = false;
        note.className = 'reminder-status-note';
        note.textContent = 'This browser context does not support system notifications. Use HTTPS or the installed BunkMate PWA.';
      } else if (perm === 'denied') {
        note.hidden = false;
        note.className = 'reminder-status-note is-danger';
        note.textContent = 'Notifications are blocked in browser settings. Allow notifications for this site to enable 15-minute class alerts.';
      } else {
        note.hidden = true;
        note.textContent = '';
      }
    }
  }

  async function deliverSystemNotification(title, options) {
    if (
      typeof navigator !== 'undefined' &&
      navigator.serviceWorker &&
      typeof navigator.serviceWorker.getRegistration === 'function'
    ) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, options);
          return true;
        }
      } catch (_) {
        // Fall through to window Notification constructor
      }
    }

    if (typeof Notification === 'function' && Notification.permission === 'granted') {
      try {
        new Notification(title, options);
        return true;
      } catch (_) {
        return false;
      }
    }
    return false;
  }

  async function requestClassNotificationPermission(enableAfterGrant = true) {
    if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
      renderClassReminderSettings();
      return 'unsupported';
    }
    let result = Notification.permission;
    if (result === 'default') {
      try {
        result = await Notification.requestPermission();
      } catch (_) {
        result = getNotificationPermissionState();
      }
    }
    if (result === 'granted' && enableAfterGrant) {
      AppState.settings.classRemindersEnabled = true;
      saveStateToStorage();
      checkAndFireClassReminders(new Date());
      if (isSessionTimingWatcherActive) scheduleSessionTimingWatcher(new Date());
    } else if (result !== 'granted') {
      AppState.settings.classRemindersEnabled = false;
      saveStateToStorage();
    }
    renderClassReminderSettings();
    return result;
  }

  function buildClassReminderKey(dateKey, session, leadMinutes) {
    return `${dateKey}_${session.slotId}_${session.startTime || ''}_${leadMinutes}`;
  }

  function checkAndFireClassReminders(referenceNow = new Date()) {
    const now = referenceNow instanceof Date ? referenceNow : new Date();
    const todayKey = formatDateKey(now);

    if (!(AppState.sentReminderKeys instanceof Set)) {
      AppState.sentReminderKeys = new Set();
    }
    const prunedBefore = pruneSentReminderKeys(Array.from(AppState.sentReminderKeys), todayKey);
    if (prunedBefore.length !== AppState.sentReminderKeys.size) {
      AppState.sentReminderKeys = new Set(prunedBefore);
      saveSentReminderKeys();
    }

    if (!AppState.settings || !AppState.settings.classRemindersEnabled) return [];
    if (getNotificationPermissionState() !== 'granted') return [];
    if (isDateHoliday(todayKey).isHoliday) return [];

    const leadMinutes = Math.max(1, Math.floor(Number(AppState.settings.classReminderMinutes) || 15));
    const leadMs = leadMinutes * 60 * 1000;
    const nowMs = now.getTime();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();

    const triggered = [];
    const sessions = getDateSessions(todayKey, now);

    sessions.forEach(session => {
      if (!session || !session.startTime) return;
      if (
        session.isHoliday ||
        session.status === 'cancelled' ||
        session.status === 'holiday' ||
        session.status === 'attended' ||
        session.status === 'missed'
      ) {
        return;
      }

      const parts = String(session.startTime).trim().split(':');
      const hh = parseInt(parts[0], 10);
      const mm = parseInt(parts[1], 10);
      if (isNaN(hh) || isNaN(mm)) return;

      const startMs = new Date(y, m, d, hh, mm, 0, 0).getTime();
      const reminderMs = startMs - leadMs;
      if (nowMs < reminderMs || nowMs >= startMs) return;

      const key = buildClassReminderKey(todayKey, session, leadMinutes);
      if (AppState.sentReminderKeys.has(key)) return;

      AppState.sentReminderKeys.add(key);
      saveSentReminderKeys();

      const subject = session.subject || findSubject(session.subjectId);
      const subName = subject ? subject.name : 'Upcoming Class';
      const compType = session.componentType || 'Theory';
      const minsLeft = Math.max(1, Math.ceil((startMs - nowMs) / 60000));
      const startLabel = formatTime12(session.startTime);
      const endLabel = session.endTime ? ` – ${formatTime12(session.endTime)}` : '';
      const venue = String(session.label || session.venue || session.room || '').trim();

      const title = `${subName} (${compType}) in ${minsLeft} min`;
      const body = `${startLabel}${endLabel}${venue ? ` • ${venue}` : ''}`;
      const options = {
        body,
        tag: key,
        icon: './assets/icons/icon-192.png',
        badge: './assets/icons/icon-192.png',
        renotify: false,
        data: {
          url: './#dashboard',
          slotId: session.slotId,
          dateKey: todayKey
        }
      };

      triggered.push({ key, title, body, options });
      deliverSystemNotification(title, options).then((sent) => {
        if (!sent) {
          AppState.sentReminderKeys.delete(key);
          saveSentReminderKeys();
        }
      });
    });

    return triggered;
  }

  async function sendTestClassNotification() {
    if (getNotificationPermissionState() !== 'granted') {
      renderClassReminderSettings();
      return false;
    }
    const ok = await deliverSystemNotification('BunkMate Class Reminder Test', {
      body: 'Alerts are working! You will be notified 15 minutes before each class.',
      tag: 'bunkmate-test-reminder',
      icon: './assets/icons/icon-192.png',
      badge: './assets/icons/icon-192.png',
      data: { url: './#settings' }
    });
    return ok;
  }

  /* ==========================================================================
     Google Calendar (.ics) Export with 15-Minute VALARM Reminders (Option B)
     RFC 5545 Compliant, 100% Local-First / Backend-Free
     ========================================================================== */
  const ICS_WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

  function pad2(n) {
    return String(Math.floor(Math.max(0, Number(n) || 0))).padStart(2, '0');
  }

  function escapeIcsText(value) {
    return String(value || '')
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function foldIcsLine(line) {
    const str = String(line || '');
    if (str.length <= 75) return str;
    const chunks = [];
    let current = '';
    let byteLen = 0;
    for (const ch of str) {
      const code = ch.codePointAt(0);
      const chBytes = code <= 0x7f ? 1 : (code <= 0x7ff ? 2 : (code <= 0xffff ? 3 : 4));
      const limit = chunks.length === 0 ? 75 : 74;
      if (current && byteLen + chBytes > limit) {
        chunks.push(current);
        current = ch;
        byteLen = chBytes;
      } else {
        current += ch;
        byteLen += chBytes;
      }
    }
    if (current) chunks.push(current);
    return chunks.join('\r\n ');
  }

  function formatIcsLocalDateTime(dateKey, hh, mm) {
    const compactDate = String(dateKey || '').replace(/-/g, '');
    return `${compactDate}T${pad2(hh)}${pad2(mm)}00`;
  }

  function formatIcsUtcStamp(dateObj = new Date()) {
    const d = dateObj instanceof Date ? dateObj : new Date();
    return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`;
  }

  function getIcsTimeZoneName() {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    } catch (_) {
      return '';
    }
  }

  function parseSlotTimeParts(timeStr, fallbackHH = 9, fallbackMM = 0) {
    if (!timeStr || typeof timeStr !== 'string') return { hh: fallbackHH, mm: fallbackMM, totalMin: fallbackHH * 60 + fallbackMM };
    const parts = timeStr.trim().split(':');
    const hh = parseInt(parts[0], 10);
    const mm = parseInt(parts[1], 10);
    if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) {
      return { hh: fallbackHH, mm: fallbackMM, totalMin: fallbackHH * 60 + fallbackMM };
    }
    return { hh, mm, totalMin: hh * 60 + mm };
  }

  function buildTimetableIcsContent(options = {}) {
    const now = options.now instanceof Date ? options.now : new Date();
    const leadMinutes = Math.max(1, Math.floor(Number(
      options.reminderMinutes !== undefined
        ? options.reminderMinutes
        : (AppState.settings && AppState.settings.classReminderMinutes) || 15
    )));
    const sequence = Math.max(1, Math.floor(Number(options.sequence) || 1));

    const semDefaults = getDefaultSemesterDates();
    const semStartKey = (AppState.semesterSettings && AppState.semesterSettings.startDate) || semDefaults.startDate;
    const semEndKey = (AppState.semesterSettings && AppState.semesterSettings.endDate) || semDefaults.endDate;
    const semStartDate = parseDateKey(semStartKey);
    const semEndDate = parseDateKey(semEndKey);

    const slots = Array.isArray(AppState.timetable) ? AppState.timetable : [];
    const tzName = getIcsTimeZoneName();
    const dtStamp = formatIcsUtcStamp(now);

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//BunkMate//Attendance & Timetable Planner//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:BunkMate Classes'
    ];
    if (tzName) {
      lines.push(`X-WR-TIMEZONE:${escapeIcsText(tzName)}`);
    }

    let exportedEventCount = 0;
    let excludedOccurrenceCount = 0;
    let skippedSlotCount = 0;

    if (semStartDate <= semEndDate) {
      slots.forEach(slot => {
        if (!slot) return;
        const dow = Number(slot.dayOfWeek);
        if (isNaN(dow) || dow < 0 || dow > 6) {
          skippedSlotCount++;
          return;
        }
        // Respect Monday–Saturday timetable (include Sunday only if enabled)
        if (dow === 0 && !AppState.timetableShowSunday) {
          skippedSlotCount++;
          return;
        }

        const effectiveStartKey = (slot.effectiveFrom && slot.effectiveFrom > semStartKey)
          ? slot.effectiveFrom
          : semStartKey;
        const firstDate = parseDateKey(effectiveStartKey);
        const dayDelta = (dow - firstDate.getDay() + 7) % 7;
        firstDate.setDate(firstDate.getDate() + dayDelta);

        if (firstDate > semEndDate) {
          skippedSlotCount++;
          return;
        }

        const subject = findSubject(slot.subjectId);
        const subName = subject ? subject.name : 'Class';
        const compType = slot.componentType || 'Theory';
        const venue = String(slot.label || slot.venue || slot.room || '').trim();

        const startParts = parseSlotTimeParts(slot.startTime, 9, 0);
        let endParts = parseSlotTimeParts(slot.endTime, startParts.hh, startParts.mm);
        if (endParts.totalMin <= startParts.totalMin) {
          const fallbackMin = Math.min(23 * 60 + 59, startParts.totalMin + (compType === 'Lab' ? 100 : 40));
          endParts = { hh: Math.floor(fallbackMin / 60), mm: fallbackMin % 60, totalMin: fallbackMin };
        }

        const exDates = [];
        let validOccurrenceCount = 0;
        const cursor = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate());
        while (cursor <= semEndDate) {
          const dKey = formatDateKey(cursor);
          const sessionRec = AppState.calendarSessions && AppState.calendarSessions[`${dKey}_${slot.id}`];
          const isCancelled = Boolean(sessionRec && sessionRec.status === 'cancelled');
          const isHol = isDateHoliday(dKey).isHoliday;
          if (isHol || isCancelled) {
            exDates.push(formatIcsLocalDateTime(dKey, startParts.hh, startParts.mm));
          } else {
            validOccurrenceCount++;
          }
          cursor.setDate(cursor.getDate() + 7);
        }

        if (validOccurrenceCount === 0) {
          excludedOccurrenceCount += exDates.length;
          skippedSlotCount++;
          return;
        }

        excludedOccurrenceCount += exDates.length;
        const firstDateKey = formatDateKey(firstDate);
        const dtStart = formatIcsLocalDateTime(firstDateKey, startParts.hh, startParts.mm);
        const dtEnd = formatIcsLocalDateTime(firstDateKey, endParts.hh, endParts.mm);
        const until = `${semEndKey.replace(/-/g, '')}T235959`;
        const safeSlotId = String(slot.id || generateId()).replace(/[^A-Za-z0-9_-]/g, '_');
        const uid = `bunkmate-slot-${safeSlotId}@bunkmate.local`;

        const startLabel = formatTime12(`${pad2(startParts.hh)}:${pad2(startParts.mm)}`);
        const endLabel = formatTime12(`${pad2(endParts.hh)}:${pad2(endParts.mm)}`);
        const descLines = [
          'BunkMate scheduled class',
          `Subject: ${subName}`,
          `Component: ${compType}`,
          `Time: ${startLabel} – ${endLabel}`
        ];
        if (venue) descLines.push(`Venue: ${venue}`);

        lines.push('BEGIN:VEVENT');
        lines.push(`UID:${uid}`);
        lines.push(`SEQUENCE:${sequence}`);
        lines.push(`DTSTAMP:${dtStamp}`);
        lines.push(`LAST-MODIFIED:${dtStamp}`);
        lines.push('STATUS:CONFIRMED');
        lines.push(`SUMMARY:${escapeIcsText(`${subName} (${compType})`)}`);
        lines.push(`DTSTART:${dtStart}`);
        lines.push(`DTEND:${dtEnd}`);
        lines.push(`RRULE:FREQ=WEEKLY;BYDAY=${ICS_WEEKDAYS[dow]};UNTIL=${until}`);
        if (exDates.length > 0) {
          lines.push(`EXDATE:${exDates.join(',')}`);
        }
        if (venue) {
          lines.push(`LOCATION:${escapeIcsText(venue)}`);
        }
        lines.push(`DESCRIPTION:${escapeIcsText(descLines.join('\n'))}`);
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push(`DESCRIPTION:${escapeIcsText(`${subName} (${compType}) in ${leadMinutes} min${venue ? ` • ${venue}` : ''}`)}`);
        lines.push(`TRIGGER:-PT${leadMinutes}M`);
        lines.push('END:VALARM');
        lines.push('END:VEVENT');

        exportedEventCount++;
      });
    }

    lines.push('END:VCALENDAR');
    return {
      content: lines.map(foldIcsLine).join('\r\n') + '\r\n',
      exportedEventCount,
      excludedOccurrenceCount,
      skippedSlotCount,
      semesterStart: semStartKey,
      semesterEnd: semEndKey,
      sequence
    };
  }

  function exportTimetableAsIcs() {
    const statusEl = document.getElementById('ics-export-status');
    const setStatus = (msg, tone = '') => {
      if (!statusEl) return;
      statusEl.hidden = !msg;
      statusEl.textContent = msg;
      statusEl.className = tone ? `reminder-export-status is-${tone}` : 'reminder-export-status';
    };

    if (!Array.isArray(AppState.timetable) || AppState.timetable.length === 0) {
      setStatus('Add at least one class to your weekly timetable before exporting.', 'caution');
      return { exportedEventCount: 0, excludedOccurrenceCount: 0 };
    }

    const nextSeq = Math.max(0, Math.floor(Number(AppState.settings && AppState.settings.icsExportSequence) || 0)) + 1;
    const result = buildTimetableIcsContent({ sequence: nextSeq });

    if (result.exportedEventCount === 0) {
      setStatus('No active classes fall within your configured semester dates (after holidays/cancellations).', 'caution');
      return result;
    }

    AppState.settings.icsExportSequence = nextSeq;
    saveStateToStorage();

    if (typeof Blob === 'function' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
      const blob = new Blob([result.content], { type: 'text/calendar;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `bunkmate_timetable_${formatDateKey(new Date())}.ics`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }

    const clsWord = result.exportedEventCount === 1 ? 'class series' : 'class series';
    const exNote = result.excludedOccurrenceCount > 0
      ? ` (${result.excludedOccurrenceCount} holiday/cancelled date${result.excludedOccurrenceCount === 1 ? '' : 's'} excluded)`
      : '';
    setStatus(`Exported ${result.exportedEventCount} weekly ${clsWord}${exNote} covering ${result.semesterStart} to ${result.semesterEnd}.`, 'safe');
    return result;
  }

  /* ==========================================================================
     14. Sidebar State & DOM Event Initialization
     ========================================================================== */
  function isMobileViewport() {
    if (typeof window === 'undefined') return false;
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(max-width: 768px)').matches;
    }
    return typeof window.innerWidth === 'number' ? window.innerWidth <= 768 : false;
  }

  function hideSidebarTooltip() {
    const tooltip = document.getElementById('sidebar-tooltip');
    if (!tooltip) return;
    tooltip.classList.remove('visible');
    tooltip.setAttribute('aria-hidden', 'true');
  }

  function syncSidebarToggleButton() {
    const btnMenuToggle = document.getElementById('btn-toggle-menu');
    const sidebar = document.getElementById('sidebar');
    if (!btnMenuToggle) return;

    if (isMobileViewport()) {
      const isOpen = !!(sidebar && sidebar.classList.contains('menu-open'));
      btnMenuToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
      btnMenuToggle.setAttribute('title', isOpen ? 'Close navigation menu' : 'Open navigation menu');
      btnMenuToggle.setAttribute('aria-label', isOpen ? 'Close navigation menu' : 'Open navigation menu');
      return;
    }

    const state = AppState.sidebarState || SIDEBAR_STATES.EXPANDED;
    const isExpanded = state === SIDEBAR_STATES.EXPANDED;
    btnMenuToggle.setAttribute('aria-expanded', isExpanded ? 'true' : 'false');

    if (isExpanded) {
      btnMenuToggle.setAttribute('title', 'Collapse sidebar to icon-only');
      btnMenuToggle.setAttribute('aria-label', 'Collapse sidebar to icon-only');
    } else {
      btnMenuToggle.setAttribute('title', 'Expand sidebar');
      btnMenuToggle.setAttribute('aria-label', 'Expand sidebar');
    }
  }

  function applySidebarState(state, options = {}) {
    const validState = (
      state === SIDEBAR_STATES.EXPANDED ||
      state === SIDEBAR_STATES.ICON_ONLY ||
      state === SIDEBAR_STATES.HIDDEN
    ) ? state : SIDEBAR_STATES.EXPANDED;

    AppState.sidebarState = validState;

    const appContainer = document.getElementById('app-container') ||
      (document.querySelector ? document.querySelector('.app-container') : null);
    if (appContainer) {
      appContainer.setAttribute('data-sidebar-state', validState);
    }

    const sidebar = document.getElementById('sidebar');
    if (sidebar) {
      sidebar.setAttribute('data-sidebar-state', validState);
      if (!isMobileViewport() && sidebar.classList && sidebar.classList.contains('menu-open')) {
        sidebar.classList.remove('menu-open');
        const backdrop = document.getElementById('sidebar-backdrop');
        if (backdrop && backdrop.classList) backdrop.classList.remove('active');
      }
    }

    if (options.persist !== false) {
      try {
        localStorage.setItem(STORAGE_KEYS.SIDEBAR_STATE, validState);
      } catch (e) {}
    }

    hideSidebarTooltip();
    syncSidebarToggleButton();
    refreshSubjectsGridLayouts();
    if (typeof setTimeout === 'function') {
      setTimeout(refreshSubjectsGridLayouts, 280);
    }
  }

  function toggleSidebarState() {
    const current = AppState.sidebarState || SIDEBAR_STATES.EXPANDED;
    const nextState = current === SIDEBAR_STATES.EXPANDED
      ? SIDEBAR_STATES.ICON_ONLY
      : SIDEBAR_STATES.EXPANDED;
    applySidebarState(nextState);
    return nextState;
  }

  function openMobileSidebar() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    if (sidebar) sidebar.classList.add('menu-open');
    if (backdrop) backdrop.classList.add('active');
    hideSidebarTooltip();
    syncSidebarToggleButton();
  }

  function closeMobileSidebar() {
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    if (sidebar) sidebar.classList.remove('menu-open');
    if (backdrop) backdrop.classList.remove('active');
    syncSidebarToggleButton();
  }

  function toggleMobileSidebar() {
    const sidebar = document.getElementById('sidebar');
    if (!sidebar) return;
    if (sidebar.classList.contains('menu-open')) {
      closeMobileSidebar();
    } else {
      openMobileSidebar();
    }
  }

  function initEvents() {
    window.addEventListener('hashchange', handleHashChange);
    if (typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) {
          refreshAttendanceTimingViews();
        }
      });
    }
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('focus', () => {
        refreshAttendanceTimingViews();
      });
    }

    const btnToggleTheme = document.getElementById('btn-toggle-theme');
    if (btnToggleTheme) {
      btnToggleTheme.addEventListener('click', toggleTheme);
    }

    const btnMenuToggle = document.getElementById('btn-toggle-menu');
    const sidebar = document.getElementById('sidebar');
    const sidebarBackdrop = document.getElementById('sidebar-backdrop');

    if (btnMenuToggle) {
      btnMenuToggle.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isMobileViewport()) {
          toggleMobileSidebar();
        } else {
          toggleSidebarState();
        }
      });
    }

    if (sidebarBackdrop) {
      sidebarBackdrop.addEventListener('click', closeMobileSidebar);
    }

    if (sidebar) {
      // Tooltips on hover/focus in desktop Icon-only mode
      const sidebarTooltip = document.getElementById('sidebar-tooltip');
      const showTooltipFor = (targetEl) => {
        if (!sidebarTooltip || !targetEl) return;
        if (isMobileViewport() || AppState.sidebarState !== SIDEBAR_STATES.ICON_ONLY) {
          hideSidebarTooltip();
          return;
        }
        let label = targetEl.getAttribute('data-tooltip') || targetEl.getAttribute('aria-label') || '';
        if (!label) return;
        if (targetEl.getAttribute('data-nav') === 'subjects') {
          const countEl = document.getElementById('sidebar-subject-count');
          const countVal = countEl ? countEl.textContent.trim() : '';
          if (countVal) label = `${label} (${countVal})`;
        }
        const rect = typeof targetEl.getBoundingClientRect === 'function' ? targetEl.getBoundingClientRect() : null;
        if (!rect) return;
        sidebarTooltip.textContent = label;
        sidebarTooltip.style.left = `${Math.round(rect.right + 12)}px`;
        sidebarTooltip.style.top = `${Math.round(rect.top + rect.height / 2)}px`;
        sidebarTooltip.classList.add('visible');
        sidebarTooltip.setAttribute('aria-hidden', 'false');
      };

      // Close mobile drawer when any navigation item inside sidebar is clicked
      if (typeof sidebar.querySelectorAll === 'function') {
        sidebar.querySelectorAll('.nav-link, .brand-logo').forEach(item => {
          item.addEventListener('click', () => {
            hideSidebarTooltip();
            if (isMobileViewport()) {
              closeMobileSidebar();
            }
          });
        });

        sidebar.querySelectorAll('.nav-link, .brand-logo, .sync-indicator').forEach(el => {
          el.addEventListener('mouseenter', () => showTooltipFor(el));
          el.addEventListener('mouseleave', hideSidebarTooltip);
          el.addEventListener('focusin', () => showTooltipFor(el));
          el.addEventListener('focusout', hideSidebarTooltip);
        });
      }

      const sidebarNavEl = typeof sidebar.querySelector === 'function' ? sidebar.querySelector('.sidebar-nav') : null;
      if (sidebarNavEl) {
        sidebarNavEl.addEventListener('scroll', hideSidebarTooltip);
      }
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        hideSidebarTooltip();
        if (sidebar && sidebar.classList.contains('menu-open')) {
          closeMobileSidebar();
        }
      }
    });

    window.addEventListener('resize', () => {
      hideSidebarTooltip();
      if (!isMobileViewport() && sidebar && sidebar.classList.contains('menu-open')) {
        closeMobileSidebar();
      } else {
        syncSidebarToggleButton();
      }
      refreshSubjectsGridLayouts();
      positionNotificationPanel();
    });

    document.addEventListener('click', (e) => {
      if (sidebar && sidebar.classList.contains('menu-open')) {
        if (!sidebar.contains(e.target) && !e.target.closest('#btn-toggle-menu')) {
          closeMobileSidebar();
        }
      }
    });

    // Notification Centre listeners
    const btnToggleNotif = document.getElementById('btn-toggle-notifications');
    if (btnToggleNotif) {
      btnToggleNotif.addEventListener('click', (e) => {
        e.stopPropagation();
        toggleNotificationPanel();
      });
    }

    const btnMarkAllRead = document.getElementById('btn-mark-all-read');
    if (btnMarkAllRead) {
      btnMarkAllRead.addEventListener('click', (e) => {
        e.stopPropagation();
        markAllNotificationsAsRead();
      });
    }

    const tabNotifAll = document.getElementById('tab-notif-all');
    const tabNotifAlerts = document.getElementById('tab-notif-alerts');
    const tabNotifUpcoming = document.getElementById('tab-notif-upcoming');

    [
      { el: tabNotifAll, tab: 'all' },
      { el: tabNotifAlerts, tab: 'alerts' },
      { el: tabNotifUpcoming, tab: 'upcoming' }
    ].forEach(({ el, tab }) => {
      if (el) {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          AppState.notificationTab = tab;
          updateNotificationCenter();
        });
      }
    });

    document.addEventListener('click', (e) => {
      const notifCenter = document.getElementById('notification-center');
      if (notifCenter && !notifCenter.contains(e.target)) {
        closeNotificationPanel();
      }
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const panel = document.getElementById('notification-panel');
        if (panel && panel.style.display !== 'none') {
          closeNotificationPanel();
          const btn = document.getElementById('btn-toggle-notifications');
          if (btn && typeof btn.focus === 'function') btn.focus();
        }
      }
    });

    // Modal background lock cleanup on native close / cancel
    if (document.querySelectorAll) {
      document.querySelectorAll('dialog.modal').forEach(dialog => {
        const handleModalDismiss = () => {
          const openModals = document.querySelectorAll('dialog[open]');
          if (!openModals || openModals.length === 0) {
            if (document.body && document.body.classList) {
              document.body.classList.remove('modal-open');
            }
            if (document.documentElement && document.documentElement.classList) {
              document.documentElement.classList.remove('modal-open');
            }
          }
        };
        dialog.addEventListener('close', handleModalDismiss);
        dialog.addEventListener('cancel', handleModalDismiss);

        // Prevent background page scrolling when scrolling inside or over modal dialogs
        dialog.addEventListener('wheel', (e) => {
          const stepper = dialog.querySelector('.setup-stepper');
          if (stepper && stepper.contains(e.target) && stepper.scrollWidth > stepper.clientWidth) {
            if (e.deltaX !== 0) {
              const atLeft = stepper.scrollLeft <= 0 && e.deltaX < 0;
              const atRight = Math.ceil(stepper.scrollLeft + stepper.clientWidth) >= stepper.scrollWidth && e.deltaX > 0;
              if (atLeft || atRight) e.preventDefault();
              return;
            }
            if (e.deltaY !== 0) {
              stepper.scrollLeft += e.deltaY;
              e.preventDefault();
              e.stopPropagation();
              return;
            }
          }
          const modalBody = dialog.querySelector('.modal-body');
          if (!modalBody) {
            e.preventDefault();
            return;
          }
          if (modalBody.contains(e.target)) {
            const isAtTop = modalBody.scrollTop <= 0 && e.deltaY < 0;
            const isAtBottom = Math.ceil(modalBody.scrollTop + modalBody.clientHeight) >= modalBody.scrollHeight && e.deltaY > 0;
            if (isAtTop || isAtBottom) {
              e.preventDefault();
            }
            return;
          }
          // Cursor is over backdrop, header, or footer - prevent page background scrolling
          e.preventDefault();
        }, { passive: false });

        dialog.addEventListener('touchmove', (e) => {
          const modalBody = dialog.querySelector('.modal-body');
          const stepper = dialog.querySelector('.setup-stepper');
          const inModalBody = modalBody && modalBody.contains(e.target);
          const inStepper = stepper && stepper.contains(e.target) && stepper.scrollWidth > stepper.clientWidth;
          if (!inModalBody && !inStepper) {
            e.preventDefault();
          }
        }, { passive: false });
      });
    }

    const btnQuickAdd = document.getElementById('btn-quick-add-subject');
    const btnDashAdd = document.getElementById('btn-dash-add-subject');
    const btnFullAdd = document.getElementById('btn-open-add-subject-modal');
    const btnFabAdd = document.getElementById('btn-fab-add-subject');
    const btnEmptyAdd = document.getElementById('btn-empty-add-subject');
    const btnSetupAdd = document.getElementById('btn-setup-mode-add-subject');

    [btnQuickAdd, btnDashAdd, btnFullAdd, btnFabAdd, btnEmptyAdd, btnSetupAdd].forEach(btn => {
      if (btn) btn.addEventListener('click', openAddSubjectModal);
    });

    const subjectForm = document.getElementById('form-subject');
    if (subjectForm) {
      subjectForm.addEventListener('submit', handleSubjectFormSubmit);
    }

    const subjectTypeSelect = document.getElementById('subject-type-input');
    if (subjectTypeSelect) {
      subjectTypeSelect.addEventListener('change', (e) => {
        updateSubjectModalComponentVisibility(e.target.value);
        updateSubjectFormPreview();
      });
    }

    const btnCancelSubject = document.getElementById('btn-cancel-subject');
    const btnCloseSubject = document.getElementById('btn-close-subject-modal');
    const modalSubject = document.getElementById('modal-subject');
    [btnCancelSubject, btnCloseSubject].forEach(btn => {
      if (btn) btn.addEventListener('click', () => closeModal(modalSubject));
    });

    // Subject Form Live Preview Listeners (Theory & Lab fields)
    [
      'subject-theory-total-classes-input', 'subject-theory-attended-input', 'subject-theory-missed-input', 'subject-theory-target-input',
      'subject-lab-total-classes-input', 'subject-lab-attended-input', 'subject-lab-missed-input', 'subject-lab-target-input'
    ].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.addEventListener('input', updateSubjectFormPreview);
      }
    });

    const searchInput = document.getElementById('subjects-search-input');
    const searchFilterAlt = document.getElementById('filter-subject-search');
    const statusFilter = document.getElementById('filter-subject-status');
    const typeFilter = document.getElementById('filter-subject-type');
    const sortFilter = document.getElementById('filter-subject-sort');

    if (searchInput) searchInput.addEventListener('input', renderFullSubjects);
    if (searchFilterAlt) searchFilterAlt.addEventListener('input', renderFullSubjects);
    if (statusFilter) statusFilter.addEventListener('change', renderFullSubjects);
    if (typeFilter) typeFilter.addEventListener('change', renderFullSubjects);
    if (sortFilter) sortFilter.addEventListener('change', renderFullSubjects);

    const subjectsSegBar = document.getElementById('subjects-segment-bar');
    if (subjectsSegBar && statusFilter) {
      subjectsSegBar.querySelectorAll('.subjects-seg-btn').forEach(btn => {
        btn.addEventListener('click', () => {
          statusFilter.value = btn.getAttribute('data-status') || 'all';
          renderFullSubjects();
        });
      });
    }

    const btnSubjectsFilterToggle = document.getElementById('btn-subjects-filter-toggle');
    const subjectsFilterDrawer = document.getElementById('subjects-filter-drawer');
    if (btnSubjectsFilterToggle && subjectsFilterDrawer) {
      btnSubjectsFilterToggle.addEventListener('click', () => {
        const willOpen = Boolean(subjectsFilterDrawer.hidden);
        subjectsFilterDrawer.hidden = !willOpen;
        btnSubjectsFilterToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (btnSubjectsFilterToggle.classList) btnSubjectsFilterToggle.classList.toggle('is-open', willOpen);
      });
    }

    const btnSubjectsFilterReset = document.getElementById('btn-subjects-filter-reset');
    if (btnSubjectsFilterReset) {
      btnSubjectsFilterReset.addEventListener('click', () => {
        if (typeFilter) typeFilter.value = 'all';
        if (sortFilter) sortFilter.value = 'default';
        renderFullSubjects();
      });
    }

    // Timetable days navigation tabs
    document.querySelectorAll('.day-tab').forEach(tab => {
      tab.addEventListener('click', (e) => {
        const day = parseInt(e.currentTarget.getAttribute('data-day'), 10);
        AppState.selectedTimetableDay = day;
        renderTimetable();
      });
    });

    const btnOpenSlot = document.getElementById('btn-open-add-slot-modal');
    const btnAddCurrentDay = document.getElementById('btn-add-slot-for-current-day');
    if (btnOpenSlot) btnOpenSlot.addEventListener('click', () => openAddSlotModal(AppState.selectedTimetableDay));
    if (btnAddCurrentDay) btnAddCurrentDay.addEventListener('click', () => openAddSlotModal(AppState.selectedTimetableDay));

    const slotForm = document.getElementById('form-timetable-slot');
    if (slotForm) slotForm.addEventListener('submit', handleSlotFormSubmit);

    const slotSubjectSelect = document.getElementById('slot-subject-select');
    const slotComponentSelect = document.getElementById('slot-component-select');
    if (slotSubjectSelect) {
      slotSubjectSelect.addEventListener('change', () => {
        updateSlotComponentDropdownVisibility();
        autoCalculateSlotModalEndTime(false);
      });
    }
    if (slotComponentSelect) {
      slotComponentSelect.addEventListener('change', () => {
        autoCalculateSlotModalEndTime(false);
      });
    }

    const btnCancelSlot = document.getElementById('btn-cancel-slot');
    const btnCloseSlot = document.getElementById('btn-close-slot-modal');
    const modalSlot = document.getElementById('modal-timetable-slot');
    [btnCancelSlot, btnCloseSlot].forEach(btn => {
      if (btn) btn.addEventListener('click', () => closeModal(modalSlot));
    });

    const modalSlotDetails = document.getElementById('modal-slot-details');
    const btnCloseSlotDetails = document.getElementById('btn-close-slot-details-modal');
    const btnCloseSlotDetailsFooter = document.getElementById('btn-close-slot-details-footer');
    [btnCloseSlotDetails, btnCloseSlotDetailsFooter].forEach(btn => {
      if (btn) btn.addEventListener('click', () => closeModal(modalSlotDetails));
    });
    if (modalSlotDetails) {
      modalSlotDetails.addEventListener('click', (e) => {
        if (e.target === modalSlotDetails) {
          closeModal(modalSlotDetails);
        }
      });
    }

    // Calendar View Switchers (Day, Week, Month)
    const btnViewDay = document.getElementById('btn-view-day');
    const btnViewWeek = document.getElementById('btn-view-week');
    const btnViewMonth = document.getElementById('btn-view-month');

    if (btnViewDay) {
      btnViewDay.addEventListener('click', () => {
        AppState.timetableActiveView = 'day';
        renderTimetable();
      });
    }
    if (btnViewWeek) {
      btnViewWeek.addEventListener('click', () => {
        AppState.timetableActiveView = 'week';
        renderTimetable();
      });
    }
    if (btnViewMonth) {
      btnViewMonth.addEventListener('click', () => {
        AppState.timetableActiveView = 'month';
        renderTimetable();
      });
    }

    // Calendar Navigation (Prev, Next, Today)
    const btnCalPrev = document.getElementById('btn-cal-prev');
    const btnCalNext = document.getElementById('btn-cal-next');
    const btnCalToday = document.getElementById('btn-cal-today');

    if (btnCalPrev) {
      btnCalPrev.addEventListener('click', () => {
        const view = AppState.timetableActiveView || 'month';
        const d = AppState.calendarCurrentDate || new Date();
        if (view === 'month') {
          AppState.calendarCurrentDate = new Date(d.getFullYear(), d.getMonth() - 1, 1);
        } else if (view === 'week') {
          AppState.calendarCurrentDate = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 7);
        } else {
          AppState.calendarCurrentDate = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
        }
        renderTimetable();
      });
    }

    if (btnCalNext) {
      btnCalNext.addEventListener('click', () => {
        const view = AppState.timetableActiveView || 'month';
        const d = AppState.calendarCurrentDate || new Date();
        if (view === 'month') {
          AppState.calendarCurrentDate = new Date(d.getFullYear(), d.getMonth() + 1, 1);
        } else if (view === 'week') {
          AppState.calendarCurrentDate = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 7);
        } else {
          AppState.calendarCurrentDate = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
        }
        renderTimetable();
      });
    }

    if (btnCalToday) {
      btnCalToday.addEventListener('click', () => {
        AppState.calendarCurrentDate = new Date();
        AppState.calendarSelectedDate = formatDateKey(new Date());
        renderTimetable();
      });
    }

    // Calendar Filters
    const calSubFilter = document.getElementById('cal-filter-subject');
    const calCompFilter = document.getElementById('cal-filter-component');
    const calStatusFilter = document.getElementById('cal-filter-status');
    const calToggleHol = document.getElementById('cal-toggle-holidays');
    const calToggleEvt = document.getElementById('cal-toggle-events');

    if (calSubFilter) {
      calSubFilter.addEventListener('change', (e) => {
        AppState.calendarFilters.subjectId = e.target.value;
        renderTimetable();
      });
    }
    if (calCompFilter) {
      calCompFilter.addEventListener('change', (e) => {
        AppState.calendarFilters.componentType = e.target.value;
        renderTimetable();
      });
    }
    if (calStatusFilter) {
      calStatusFilter.addEventListener('change', (e) => {
        AppState.calendarFilters.status = e.target.value;
        renderTimetable();
      });
    }
    if (calToggleHol) {
      calToggleHol.addEventListener('change', (e) => {
        AppState.calendarFilters.showHolidays = e.target.checked;
        renderTimetable();
      });
    }
    if (calToggleEvt) {
      calToggleEvt.addEventListener('change', (e) => {
        AppState.calendarFilters.showEvents = e.target.checked;
        renderTimetable();
      });
    }

    // Academic Event Modal Listeners
    const btnOpenEventModal = document.getElementById('btn-open-add-event-modal');
    const formEvent = document.getElementById('form-academic-event');
    const btnCancelEvent = document.getElementById('btn-cancel-event');
    const btnCloseEvent = document.getElementById('btn-close-event-modal');
    const btnDeleteEvent = document.getElementById('btn-delete-event');
    const modalEvent = document.getElementById('modal-academic-event');

    if (btnOpenEventModal) btnOpenEventModal.addEventListener('click', () => openAddEventModal());
    if (formEvent) formEvent.addEventListener('submit', handleAcademicEventFormSubmit);
    if (btnCancelEvent) btnCancelEvent.addEventListener('click', () => closeModal(modalEvent));
    if (btnCloseEvent) btnCloseEvent.addEventListener('click', () => closeModal(modalEvent));
    if (btnDeleteEvent) {
      btnDeleteEvent.addEventListener('click', () => {
        if (AppState.activeEditEventId) {
          deleteAcademicEvent(AppState.activeEditEventId);
          closeModal(modalEvent);
        }
      });
    }

    // Session Attendance Modal Listeners
    const modalSession = document.getElementById('modal-calendar-session');
    const btnCloseSession = document.getElementById('btn-close-session-modal');
    const btnCloseSessionFooter = document.getElementById('btn-close-session-footer');
    const btnSessionAttended = document.getElementById('btn-session-mark-attended');
    const btnSessionMissed = document.getElementById('btn-session-mark-missed');
    const btnSessionUnrecorded = document.getElementById('btn-session-mark-unrecorded');

    if (btnCloseSession) btnCloseSession.addEventListener('click', () => closeModal(modalSession));
    if (btnCloseSessionFooter) btnCloseSessionFooter.addEventListener('click', () => closeModal(modalSession));

    if (btnSessionAttended) {
      btnSessionAttended.addEventListener('click', () => {
        if (btnSessionAttended.disabled || !AppState.activeSessionData) return;
        const { sessionKey, dateKey, slotId, subjectId, componentId } = AppState.activeSessionData;
        const slotObj = AppState.timetable.find(s => s.id === slotId);
        const liveStatus = resolveSessionTimingStatus(dateKey, slotObj, AppState.calendarSessions[sessionKey] || null, new Date());
        if (liveStatus === 'upcoming' || liveStatus === 'in_progress' || liveStatus === 'cancelled' || liveStatus === 'holiday') {
          openCalendarSessionModal(sessionKey, dateKey, slotId, subjectId, componentId);
          return;
        }
        setSessionAttendance(sessionKey, dateKey, slotId, subjectId, componentId, 'attended');
        closeModal(modalSession);
      });
    }

    if (btnSessionMissed) {
      btnSessionMissed.addEventListener('click', () => {
        if (btnSessionMissed.disabled || !AppState.activeSessionData) return;
        const { sessionKey, dateKey, slotId, subjectId, componentId } = AppState.activeSessionData;
        const slotObj = AppState.timetable.find(s => s.id === slotId);
        const liveStatus = resolveSessionTimingStatus(dateKey, slotObj, AppState.calendarSessions[sessionKey] || null, new Date());
        if (liveStatus === 'upcoming' || liveStatus === 'in_progress' || liveStatus === 'cancelled' || liveStatus === 'holiday') {
          openCalendarSessionModal(sessionKey, dateKey, slotId, subjectId, componentId);
          return;
        }
        setSessionAttendance(sessionKey, dateKey, slotId, subjectId, componentId, 'missed');
        closeModal(modalSession);
      });
    }

    if (btnSessionUnrecorded) {
      btnSessionUnrecorded.addEventListener('click', () => {
        if (btnSessionUnrecorded.disabled || !AppState.activeSessionData) return;
        const { sessionKey, dateKey, slotId, subjectId, componentId } = AppState.activeSessionData;
        setSessionAttendance(sessionKey, dateKey, slotId, subjectId, componentId, 'not_recorded');
        closeModal(modalSession);
      });
    }

    const btnCancelDate = document.getElementById('btn-session-cancel-date');
    if (btnCancelDate) {
      btnCancelDate.addEventListener('click', () => {
        if (btnCancelDate.disabled || !AppState.activeSessionData) return;
        const { sessionKey, dateKey, slotId, subjectId, componentId } = AppState.activeSessionData;
        const recorded = AppState.calendarSessions[sessionKey];
        const isCancelled = recorded && recorded.status === 'cancelled';
        if (isCancelled) {
          setSessionAttendance(sessionKey, dateKey, slotId, subjectId, componentId, 'not_recorded', 'Restored class');
          showToast('Class restored for this date', 'safe');
        } else {
          setSessionAttendance(sessionKey, dateKey, slotId, subjectId, componentId, 'cancelled', 'Cancelled for this date');
          showToast('Class cancelled for this date (no absence penalty)', 'info');
        }
        closeModal(modalSession);
      });
    }

    // Weekly Timetable Subview Switchers & Setup Workflow
    const btnSubWeekly = document.getElementById('btn-subview-weekly');
    const btnSubCalendar = document.getElementById('btn-subview-calendar');
    if (btnSubWeekly) {
      btnSubWeekly.addEventListener('click', () => {
        AppState.timetableSubView = 'weekly';
        renderTimetable();
      });
    }
    if (btnSubCalendar) {
      btnSubCalendar.addEventListener('click', () => {
        AppState.timetableSubView = 'calendar';
        renderTimetable();
      });
    }

    const btnFinalizeTT = document.getElementById('btn-finalize-timetable');
    const btnBannerFinalize = document.getElementById('btn-banner-finalize');
    const btnEditTT = document.getElementById('btn-edit-timetable');
    const btnToggleSun = document.getElementById('btn-toggle-sunday');

    [btnFinalizeTT, btnBannerFinalize].forEach(btn => {
      if (btn) btn.addEventListener('click', handleFinalizeTimetable);
    });
    if (btnEditTT) {
      btnEditTT.addEventListener('click', handleToggleEditTimetable);
    }
    if (btnToggleSun) {
      btnToggleSun.addEventListener('click', () => {
        AppState.timetableShowSunday = !AppState.timetableShowSunday;
        saveStateToStorage();
        renderTimetable();
        showToast(AppState.timetableShowSunday ? 'Sunday added to weekly schedule' : 'Sunday hidden from weekly schedule', 'info');
      });
    }

    // Semester Dates Configuration Modal Listeners
    const btnOpenSem = document.getElementById('btn-open-semester-modal');
    const formSem = document.getElementById('form-semester-settings');
    const btnCancelSem = document.getElementById('btn-cancel-semester');
    const btnCloseSem = document.getElementById('btn-close-semester-modal');
    const modalSem = document.getElementById('modal-semester-settings');

    if (btnOpenSem) btnOpenSem.addEventListener('click', openSemesterModal);
    if (formSem) formSem.addEventListener('submit', handleSemesterSettingsSubmit);
    [btnCancelSem, btnCloseSem].forEach(btn => {
      if (btn) btn.addEventListener('click', () => closeModal(modalSem));
    });

    // Mobile Topbar Compact Timetable Controls
    const btnTtTopSem = document.getElementById('btn-tt-topbar-semester');
    const btnTtTopEdit = document.getElementById('btn-tt-topbar-edit');
    const btnTtTopMore = document.getElementById('btn-tt-topbar-more');
    const ttTopMenu = document.getElementById('topbar-tt-menu');
    const btnTtMenuAddSlot = document.getElementById('btn-tt-menu-add-slot');
    const btnTtMenuAddEvent = document.getElementById('btn-tt-menu-add-event');
    const btnTtMenuFinalize = document.getElementById('btn-tt-menu-finalize');
    const btnTtMenuTheme = document.getElementById('btn-tt-menu-theme');
    const btnTtMobAddSlot = document.getElementById('btn-tt-mob-add-slot');
    const btnTtMobDoneEdit = document.getElementById('btn-tt-mob-done-edit');

    const closeTtTopMenu = () => {
      if (ttTopMenu) ttTopMenu.hidden = true;
      if (btnTtTopMore) btnTtTopMore.setAttribute('aria-expanded', 'false');
    };

    if (btnTtTopSem && btnOpenSem) {
      btnTtTopSem.addEventListener('click', () => {
        closeTtTopMenu();
        btnOpenSem.click();
      });
    }
    if (btnTtTopEdit) {
      btnTtTopEdit.addEventListener('click', () => {
        closeTtTopMenu();
        const targetEdit = document.getElementById('btn-edit-timetable');
        if (targetEdit) targetEdit.click();
      });
    }
    if (btnTtMobAddSlot) {
      btnTtMobAddSlot.addEventListener('click', () => {
        const targetBtn = document.getElementById('btn-open-add-slot-modal');
        if (targetBtn) targetBtn.click();
      });
    }
    if (btnTtMobDoneEdit) {
      btnTtMobDoneEdit.addEventListener('click', () => {
        const targetEdit = document.getElementById('btn-edit-timetable');
        if (targetEdit) targetEdit.click();
      });
    }
    if (btnTtTopMore && ttTopMenu) {
      btnTtTopMore.addEventListener('click', (e) => {
        e.stopPropagation();
        const willOpen = Boolean(ttTopMenu.hidden);
        ttTopMenu.hidden = !willOpen;
        btnTtTopMore.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
        if (willOpen) {
          const curTheme = document.documentElement && document.documentElement.getAttribute
            ? document.documentElement.getAttribute('data-theme')
            : 'dark';
          const lbl = document.getElementById('label-tt-menu-theme');
          if (lbl) lbl.textContent = curTheme === 'light' ? 'Dark Mode' : 'Light Mode';
        }
      });
      if (document.addEventListener) {
        document.addEventListener('click', (e) => {
          if (ttTopMenu.hidden) return;
          const wrap = document.getElementById('topbar-tt-more-wrap');
          if (wrap && wrap.contains && !wrap.contains(e.target)) {
            closeTtTopMenu();
          }
        });
        document.addEventListener('keydown', (e) => {
          if (e.key === 'Escape' && !ttTopMenu.hidden) {
            closeTtTopMenu();
          }
        });
      }
    }
    if (btnTtMenuAddSlot) {
      btnTtMenuAddSlot.addEventListener('click', () => {
        closeTtTopMenu();
        const targetBtn = document.getElementById('btn-open-add-slot-modal');
        if (targetBtn) targetBtn.click();
      });
    }
    if (btnTtMenuAddEvent) {
      btnTtMenuAddEvent.addEventListener('click', () => {
        closeTtTopMenu();
        const targetBtn = document.getElementById('btn-open-add-event-modal');
        if (targetBtn) targetBtn.click();
      });
    }
    if (btnTtMenuFinalize) {
      btnTtMenuFinalize.addEventListener('click', () => {
        closeTtTopMenu();
        const targetBtn = document.getElementById('btn-finalize-timetable');
        if (targetBtn) targetBtn.click();
      });
    }
    if (btnTtMenuTheme) {
      btnTtMenuTheme.addEventListener('click', () => {
        closeTtTopMenu();
        const themeBtn = document.getElementById('btn-toggle-theme');
        if (themeBtn) themeBtn.click();
      });
    }

    // Slot End Time Auto-Calculation & Overlap Live Checks
    const slotDayEl = document.getElementById('slot-day-select');
    const slotStartEl = document.getElementById('slot-start-time');
    const slotEndEl = document.getElementById('slot-end-time');
    if (slotDayEl) {
      slotDayEl.addEventListener('change', checkAndDisplaySlotOverlap);
      slotDayEl.addEventListener('input', checkAndDisplaySlotOverlap);
    }
    if (slotStartEl) {
      const onSlotStartChange = () => {
        slotEndTimeManuallyEdited = false;
        autoCalculateSlotModalEndTime(true);
      };
      slotStartEl.addEventListener('change', onSlotStartChange);
      slotStartEl.addEventListener('input', onSlotStartChange);
    }
    if (slotEndEl) {
      const onSlotEndChange = () => {
        slotEndTimeManuallyEdited = true;
        checkAndDisplaySlotOverlap();
      };
      slotEndEl.addEventListener('change', onSlotEndChange);
      slotEndEl.addEventListener('input', onSlotEndChange);
    }

    // Tomorrow Planner Toggles
    const btnSelectAllTomorrow = document.getElementById('btn-planner-select-all');
    const btnMaxSafeTomorrow = document.getElementById('btn-planner-max-safe');
    const btnClearTomorrow = document.getElementById('btn-planner-clear-all');

    if (btnSelectAllTomorrow) {
      btnSelectAllTomorrow.addEventListener('click', () => {
        const tomorrow = getTomorrowDate();
        const tomorrowSlots = getTomorrowScheduledClasses(tomorrow);
        AppState.tomorrowSelectedMissIds = new Set(tomorrowSlots.map(s => s.id));
        renderTomorrowPlanner();
      });
    }

    if (btnMaxSafeTomorrow) {
      btnMaxSafeTomorrow.addEventListener('click', () => {
        const tomorrow = getTomorrowDate();
        const tomorrowSlots = getTomorrowScheduledClasses(tomorrow);
        AppState.tomorrowSelectedMissIds = computeMaxSafeBunkSlotIds(AppState.subjects, tomorrowSlots);
        renderTomorrowPlanner();
      });
    }

    if (btnClearTomorrow) {
      btnClearTomorrow.addEventListener('click', () => {
        AppState.tomorrowSelectedMissIds = new Set();
        renderTomorrowPlanner();
      });
    }

    const btnOpenRecord = document.getElementById('btn-open-record-modal');
    const btnConfirmRecord = document.getElementById('btn-confirm-record-attendance');
    const btnCancelRecord = document.getElementById('btn-cancel-record');
    const btnCloseRecord = document.getElementById('btn-close-record-modal');
    const modalRecord = document.getElementById('modal-record-attendance');
    const dupConfirmCb = document.getElementById('record-duplicate-confirm-cb');

    if (btnOpenRecord) btnOpenRecord.addEventListener('click', openRecordAttendanceModal);
    if (btnConfirmRecord) btnConfirmRecord.addEventListener('click', handleConfirmRecordAttendance);
    if (dupConfirmCb && btnConfirmRecord) {
      dupConfirmCb.addEventListener('change', (e) => {
        btnConfirmRecord.disabled = !e.target.checked;
      });
    }

    [btnCancelRecord, btnCloseRecord].forEach(btn => {
      if (btn) btn.addEventListener('click', () => closeModal(modalRecord));
    });

    const btnUndoRecord = document.getElementById('btn-planner-undo-record');
    if (btnUndoRecord) btnUndoRecord.addEventListener('click', handleUndoRecordAttendance);

    const btnConfirmDelete = document.getElementById('btn-confirm-delete');
    const btnCancelDelete = document.getElementById('btn-cancel-delete');
    const btnCloseDelete = document.getElementById('btn-close-delete-modal');
    const modalDelete = document.getElementById('modal-delete-confirm');

    if (btnConfirmDelete) btnConfirmDelete.addEventListener('click', handleConfirmDelete);
    [btnCancelDelete, btnCloseDelete].forEach(btn => {
      if (btn) {
        btn.addEventListener('click', () => {
          AppState.pendingSubjectDeleteId = null;
          AppState.pendingSlotDeleteId = null;
          closeModal(modalDelete);
        });
      }
    });

    // Simulator controls
    const simSubjectSelect = document.getElementById('sim-subject-select');
    const simAttendSlider = document.getElementById('sim-attend-slider');
    const simAttendInput = document.getElementById('sim-attend-input');
    const simMissSlider = document.getElementById('sim-miss-slider');
    const simMissInput = document.getElementById('sim-miss-input');
    const btnResetSim = document.getElementById('btn-reset-simulator');

    if (simSubjectSelect) simSubjectSelect.addEventListener('change', updateSimulatorCalculation);

    if (simAttendSlider && simAttendInput) {
      simAttendSlider.addEventListener('input', (e) => {
        simAttendInput.value = e.target.value;
        updateSimulatorCalculation();
      });
      simAttendInput.addEventListener('input', (e) => {
        simAttendSlider.value = e.target.value;
        updateSimulatorCalculation();
      });
    }

    if (simMissSlider && simMissInput) {
      simMissSlider.addEventListener('input', (e) => {
        simMissInput.value = e.target.value;
        updateSimulatorCalculation();
      });
      simMissInput.addEventListener('input', (e) => {
        simMissSlider.value = e.target.value;
        updateSimulatorCalculation();
      });
    }

    document.querySelectorAll('[data-attend-add]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const add = parseInt(e.currentTarget.getAttribute('data-attend-add'), 10) || 0;
        const current = parseInt(simAttendInput.value || 0, 10);
        simAttendInput.value = current + add;
        if (simAttendSlider) simAttendSlider.value = current + add;
        updateSimulatorCalculation();
      });
    });

    document.querySelectorAll('[data-miss-add]').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const add = parseInt(e.currentTarget.getAttribute('data-miss-add'), 10) || 0;
        const current = parseInt(simMissInput.value || 0, 10);
        simMissInput.value = current + add;
        if (simMissSlider) simMissSlider.value = current + add;
        updateSimulatorCalculation();
      });
    });

    if (btnResetSim) {
      btnResetSim.addEventListener('click', () => {
        if (simAttendSlider) simAttendSlider.value = 0;
        if (simAttendInput) simAttendInput.value = 0;
        if (simMissSlider) simMissSlider.value = 0;
        if (simMissInput) simMissInput.value = 0;
        updateSimulatorCalculation();
      });
    }

    // Settings Form
    const themeSelectEl = document.getElementById('setting-theme-select');
    if (themeSelectEl) {
      themeSelectEl.addEventListener('change', (e) => {
        const theme = e.target.value || 'dark';
        AppState.settings.theme = theme;
        saveStateToStorage();
        applyTheme(theme);
        showToast(`Theme updated to ${theme}`, 'info');
      });
    }

    const remindersToggleEl = document.getElementById('setting-class-reminders-toggle');
    if (remindersToggleEl) {
      remindersToggleEl.addEventListener('change', async (e) => {
        if (e.target.checked) {
          const perm = getNotificationPermissionState();
          if (perm === 'granted') {
            AppState.settings.classRemindersEnabled = true;
            saveStateToStorage();
            renderClassReminderSettings();
            checkAndFireClassReminders(new Date());
            if (isSessionTimingWatcherActive) scheduleSessionTimingWatcher(new Date());
          } else {
            await requestClassNotificationPermission(true);
          }
        } else {
          AppState.settings.classRemindersEnabled = false;
          saveStateToStorage();
          renderClassReminderSettings();
          if (isSessionTimingWatcherActive) scheduleSessionTimingWatcher(new Date());
        }
      });
    }

    const btnReqNotifPerm = document.getElementById('btn-request-notif-permission');
    if (btnReqNotifPerm) {
      btnReqNotifPerm.addEventListener('click', () => {
        requestClassNotificationPermission(true);
      });
    }

    const btnSendTestNotif = document.getElementById('btn-send-test-reminder');
    if (btnSendTestNotif) {
      btnSendTestNotif.addEventListener('click', () => {
        sendTestClassNotification();
      });
    }

    const btnExportIcs = document.getElementById('btn-export-ics');
    if (btnExportIcs) {
      btnExportIcs.addEventListener('click', () => {
        exportTimetableAsIcs();
      });
    }

    const holidayNatToggle = document.getElementById('setting-holiday-india-national');
    if (holidayNatToggle) {
      holidayNatToggle.addEventListener('change', (e) => {
        toggleHolidayPreference('includeIndiaNational', e.target.checked);
      });
    }

    const holidayTnToggle = document.getElementById('setting-holiday-tamil-nadu');
    if (holidayTnToggle) {
      holidayTnToggle.addEventListener('change', (e) => {
        toggleHolidayPreference('includeTamilNadu', e.target.checked);
      });
    }

    const settingsForm = document.getElementById('settings-form');
    if (settingsForm) {
      settingsForm.addEventListener('submit', (e) => {
        e.preventDefault();
        const margin = parseFloat(document.getElementById('setting-caution-margin').value) || 2.0;
        const target = parseInt(document.getElementById('setting-default-target').value, 10) || 75;
        const theme = document.getElementById('setting-theme-select').value || 'dark';

        AppState.settings.cautionMargin = Math.max(0.5, Math.min(10, margin));
        AppState.settings.defaultTarget = Math.max(1, Math.min(100, target));
        AppState.settings.theme = theme;

        saveStateToStorage();
        applyTheme(theme);
        renderApp();
        showToast('Settings saved successfully', 'safe');
      });
    }

    // Export & Import
    const btnExport = document.getElementById('btn-export-data');
    const importInput = document.getElementById('import-file-input');

    if (btnExport) btnExport.addEventListener('click', exportDataAsJson);
    if (importInput) importInput.addEventListener('change', handleImportFile);

    // Reset Data Modal
    const btnOpenReset = document.getElementById('btn-open-reset-modal');
    const resetTypeInput = document.getElementById('reset-type-confirm');
    const btnConfirmReset = document.getElementById('btn-confirm-reset-data');
    const btnCancelReset = document.getElementById('btn-cancel-reset');
    const btnCloseReset = document.getElementById('btn-close-reset-modal');
    const modalReset = document.getElementById('modal-reset-data');

    if (btnOpenReset) btnOpenReset.addEventListener('click', openResetDataModal);
    if (resetTypeInput && btnConfirmReset) {
      resetTypeInput.addEventListener('input', (e) => {
        btnConfirmReset.disabled = e.target.value.trim().toUpperCase() !== 'RESET';
      });
    }
    if (btnConfirmReset) btnConfirmReset.addEventListener('click', handleConfirmResetData);
    [btnCancelReset, btnCloseReset].forEach(btn => {
      if (btn) btn.addEventListener('click', () => closeModal(modalReset));
    });

    // Settings Academic Configuration button
    const btnSettingsOpenSem = document.getElementById('btn-settings-open-sem');
    if (btnSettingsOpenSem) btnSettingsOpenSem.addEventListener('click', openSemesterModal);

    // Setup Wizard Re-run button in Settings
    const btnRerunSetup = document.getElementById('btn-rerun-setup');
    if (btnRerunSetup) {
      btnRerunSetup.addEventListener('click', () => {
        openSetupWizard();
      });
    }

    // Setup Wizard Form & Button Listeners
    const formSetupSub = document.getElementById('setup-add-subject-form');
    if (formSetupSub) {
      const segGroup = document.getElementById('setup-structure-segment');
      const segTypeSelect = document.getElementById('setup-subject-type');
      const syncStructureSegment = (val) => {
        if (!segGroup) return;
        const normalized = val === 'Theory+Lab' ? 'Theory + Lab' : (val || 'Theory');
        segGroup.querySelectorAll('.setup-segment-btn').forEach(btn => {
          const isMatch = btn.getAttribute('data-value') === normalized;
          btn.classList.toggle('active', isMatch);
          btn.setAttribute('aria-checked', isMatch ? 'true' : 'false');
        });
      };
      if (segGroup && segTypeSelect) {
        segGroup.querySelectorAll('.setup-segment-btn').forEach(btn => {
          btn.addEventListener('click', () => {
            const val = btn.getAttribute('data-value') || 'Theory';
            segTypeSelect.value = val;
            syncStructureSegment(val);
            if (typeof Event === 'function' && segTypeSelect.dispatchEvent) {
              segTypeSelect.dispatchEvent(new Event('change', { bubbles: true }));
            }
          });
        });
        segTypeSelect.addEventListener('change', () => {
          syncStructureSegment(segTypeSelect.value);
        });
      }

      const targetInputEl = document.getElementById('setup-subject-target');
      const btnTargetDec = document.getElementById('btn-setup-target-dec');
      const btnTargetInc = document.getElementById('btn-setup-target-inc');
      const clampSetupTarget = (val) => {
        const parsed = parseInt(val, 10);
        if (isNaN(parsed)) return 75;
        return Math.max(50, Math.min(100, parsed));
      };
      if (targetInputEl && btnTargetDec) {
        btnTargetDec.addEventListener('click', () => {
          const cur = clampSetupTarget(targetInputEl.value);
          targetInputEl.value = String(Math.max(50, cur - 5));
        });
      }
      if (targetInputEl && btnTargetInc) {
        btnTargetInc.addEventListener('click', () => {
          const cur = clampSetupTarget(targetInputEl.value);
          targetInputEl.value = String(Math.min(100, cur + 5));
        });
      }
      if (targetInputEl) {
        targetInputEl.addEventListener('blur', () => {
          targetInputEl.value = String(clampSetupTarget(targetInputEl.value));
        });
      }

      formSetupSub.addEventListener('submit', (e) => {
        e.preventDefault();
        const nameInp = document.getElementById('setup-subject-name');
        const typeSelect = document.getElementById('setup-subject-type');
        const targetInp = document.getElementById('setup-subject-target');
        const errName = document.getElementById('setup-err-sub-name');

        const name = (nameInp ? nameInp.value.trim() : '');
        if (!name) {
          if (errName) {
            errName.textContent = 'Please enter a subject name.';
            errName.style.display = 'block';
          }
          return;
        }

        // Duplicate check (case-insensitive)
        const isDuplicate = SetupWizardState.subjects.some(s => s.name.trim().toLowerCase() === name.toLowerCase());
        if (isDuplicate) {
          if (errName) {
            errName.textContent = `A subject named "${name}" already exists.`;
            errName.style.display = 'block';
          }
          return;
        }

        if (errName) errName.style.display = 'none';

        const rawStructType = typeSelect ? typeSelect.value : 'Theory';
        const structType = rawStructType === 'Theory+Lab' ? 'Theory + Lab' : rawStructType;
        const targetVal = Math.max(50, Math.min(100, parseInt(targetInp ? targetInp.value : 75, 10) || 75));
        const subId = generateId();

        const components = [];
        if (structType === 'Theory') {
          components.push({
            id: generateId(),
            type: 'Theory',
            requiredPercentage: targetVal,
            attended: 0,
            missed: 0,
            conducted: 0,
            totalClasses: 40
          });
        } else if (structType === 'Lab') {
          components.push({
            id: generateId(),
            type: 'Lab',
            requiredPercentage: targetVal,
            attended: 0,
            missed: 0,
            conducted: 0,
            totalClasses: 8
          });
        } else {
          // Theory + Lab
          components.push({
            id: generateId(),
            type: 'Theory',
            requiredPercentage: targetVal,
            attended: 0,
            missed: 0,
            conducted: 0,
            totalClasses: 40
          });
          components.push({
            id: generateId(),
            type: 'Lab',
            requiredPercentage: targetVal,
            attended: 0,
            missed: 0,
            conducted: 0,
            totalClasses: 8
          });
        }

        SetupWizardState.subjects.push({
          id: subId,
          name,
          type: structType,
          components
        });

        if (nameInp) nameInp.value = '';
        renderSetupStep1();
      });
    }

    const formSetupSlot = document.getElementById('setup-add-slot-form');
    if (formSetupSlot) {
      formSetupSlot.addEventListener('submit', (e) => {
        e.preventDefault();
        const daySelect = document.getElementById('setup-slot-day');
        const subSelect = document.getElementById('setup-slot-subject');
        const startInp = document.getElementById('setup-slot-start');
        const endInp = document.getElementById('setup-slot-end');
        const overlapErr = document.getElementById('setup-slot-overlap-err');

        const day = Number(daySelect ? daySelect.value : 1);
        const subVal = subSelect ? subSelect.value : '';
        const startTime = startInp ? startInp.value : '09:00';
        const endTime = endInp ? endInp.value : '10:00';
        const editingId = SetupWizardState.editingSlotId;

        if (!subVal || !startTime || !endTime || startTime >= endTime) {
          if (overlapErr) {
            overlapErr.textContent = 'Please choose valid times (End time must be after Start time).';
            overlapErr.style.display = 'block';
          }
          return;
        }

        // Overlap detection in Setup Wizard (excluding the slot currently being edited)
        const hasOverlap = SetupWizardState.slots.some(s => {
          if (editingId && s.id === editingId) return false;
          if (Number(s.dayOfWeek) !== day) return false;
          return s.startTime < endTime && startTime < s.endTime;
        });

        if (hasOverlap) {
          if (overlapErr) {
            overlapErr.textContent = 'Conflicting slot detected at this time on the selected day.';
            overlapErr.style.display = 'block';
          }
          return;
        }

        if (overlapErr) overlapErr.style.display = 'none';

        pushSetupSlotUndo();
        const [sId, cId, cType] = subVal.split('::');

        if (editingId) {
          const idx = SetupWizardState.slots.findIndex(s => s.id === editingId);
          if (idx !== -1) {
            SetupWizardState.slots[idx] = {
              ...SetupWizardState.slots[idx],
              subjectId: sId,
              componentId: cId || sId,
              componentType: cType || 'Theory',
              dayOfWeek: day,
              startTime,
              endTime
            };
          }
          SetupWizardState.editingSlotId = null;
        } else {
          SetupWizardState.slots.push({
            id: generateId(),
            subjectId: sId,
            componentId: cId || sId,
            componentType: cType || 'Theory',
            dayOfWeek: day,
            startTime,
            endTime,
            label: ''
          });
        }

        renderSetupStep3();
      });
    }

    const btnSetupCancelEdit = document.getElementById('btn-setup-cancel-edit');
    if (btnSetupCancelEdit) {
      btnSetupCancelEdit.addEventListener('click', cancelEditSetupSlot);
    }

    // Auto-calculate end time on start time, subject/component, and day changes in Setup Wizard Step 3
    const setupSlotDay = document.getElementById('setup-slot-day');
    const setupSlotSub = document.getElementById('setup-slot-subject');
    const setupSlotStart = document.getElementById('setup-slot-start');

    if (setupSlotStart) {
      setupSlotStart.addEventListener('input', autoCalculateSetupSlotEndTime);
      setupSlotStart.addEventListener('change', autoCalculateSetupSlotEndTime);
    }
    if (setupSlotSub) {
      setupSlotSub.addEventListener('change', autoCalculateSetupSlotEndTime);
    }
    if (setupSlotDay) {
      setupSlotDay.addEventListener('change', autoCalculateSetupSlotEndTime);
    }

    const btnSetupNext = document.getElementById('btn-setup-next');
    const btnSetupBack = document.getElementById('btn-setup-back');
    const btnSetupComp = document.getElementById('btn-setup-complete');
    const btnCloseWizard = document.getElementById('btn-close-setup-wizard');

    if (btnSetupNext) {
      btnSetupNext.addEventListener('click', () => {
        goToSetupStep(SetupWizardState.currentStep + 1);
      });
    }

    if (btnSetupBack) {
      btnSetupBack.addEventListener('click', () => {
        goToSetupStep(SetupWizardState.currentStep - 1);
      });
    }

    if (btnSetupComp) {
      btnSetupComp.addEventListener('click', handleCompleteSetup);
    }

    if (btnCloseWizard) {
      btnCloseWizard.addEventListener('click', closeSetupWizard);
    }

    document.querySelectorAll('.setup-step').forEach(st => {
      st.addEventListener('click', (e) => {
        const step = parseInt(e.currentTarget.getAttribute('data-step'), 10);
        if (step && step < SetupWizardState.currentStep) {
          goToSetupStep(step);
        }
      });
    });

    // Quick Attendance Date Controls
    const btnQuickPrev = document.getElementById('btn-quick-prev-day');
    const btnQuickNext = document.getElementById('btn-quick-next-day');
    const btnQuickQueue = document.getElementById('btn-quick-pending-queue');
    if (btnQuickPrev) {
      btnQuickPrev.addEventListener('click', () => {
        const d = parseDateKey(AppState.quickAttendanceDate || formatDateKey(new Date()));
        d.setDate(d.getDate() - 1);
        AppState.quickAttendanceDate = formatDateKey(d);
        AppState.quickAttendanceViewMode = 'date';
        renderQuickAttendance();
      });
    }
    if (btnQuickNext) {
      btnQuickNext.addEventListener('click', () => {
        const todayKey = formatDateKey(new Date());
        const d = parseDateKey(AppState.quickAttendanceDate || todayKey);
        d.setDate(d.getDate() + 1);
        const nextKey = formatDateKey(d);
        AppState.quickAttendanceDate = nextKey;
        AppState.quickAttendanceViewMode = (nextKey === todayKey) ? 'queue' : 'date';
        renderQuickAttendance();
      });
    }
    if (btnQuickQueue) {
      btnQuickQueue.addEventListener('click', () => {
        AppState.quickAttendanceDate = formatDateKey(new Date());
        AppState.quickAttendanceViewMode = 'queue';
        renderQuickAttendance();
      });
    }

    // Calendar Edit Day Modal Listeners
    const btnEditDay = document.getElementById('btn-edit-calendar-day');
    const btnCloseEditDay = document.getElementById('btn-close-edit-day');
    const btnApplyHol = document.getElementById('btn-apply-unexpected-holiday');
    const btnRestoreDay = document.getElementById('btn-apply-restore-day');

    if (btnEditDay) btnEditDay.addEventListener('click', openEditCalendarDayModal);
    if (btnCloseEditDay) {
      btnCloseEditDay.addEventListener('click', () => {
        closeModal(document.getElementById('modal-edit-calendar-day'));
      });
    }

    document.querySelectorAll('.edit-day-tab-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const tabKey = e.currentTarget.getAttribute('data-tab');
        document.querySelectorAll('.edit-day-tab-btn').forEach(b => {
          b.classList.remove('active', 'btn-primary');
          b.classList.add('btn-outline');
        });
        e.currentTarget.classList.add('active', 'btn-primary');
        e.currentTarget.classList.remove('btn-outline');

        document.querySelectorAll('.edit-day-tab-content').forEach(c => c.style.display = 'none');
        const targetContent = document.getElementById(`tab-edit-day-${tabKey}`);
        if (targetContent) targetContent.style.display = 'block';
      });
    });

    if (btnApplyHol) btnApplyHol.addEventListener('click', handleApplyUnexpectedHoliday);
    if (btnRestoreDay) btnRestoreDay.addEventListener('click', handleRestoreNormalDay);

    // Mobile More Sheet Listeners
    const btnMobileMore = document.getElementById('btn-mobile-more');
    const mobileMoreSheet = document.getElementById('mobile-more-sheet');
    const mobileMoreBackdrop = document.getElementById('mobile-more-backdrop');
    const btnCloseMobileMore = document.getElementById('btn-close-mobile-more');

    const closeMobileMore = () => {
      if (mobileMoreSheet) {
        mobileMoreSheet.classList.remove('open');
        mobileMoreSheet.style.display = 'none';
      }
    };

    if (btnMobileMore) {
      btnMobileMore.addEventListener('click', (e) => {
        e.preventDefault();
        if (mobileMoreSheet) {
          mobileMoreSheet.style.display = 'block';
          mobileMoreSheet.classList.add('open');
        }
      });
    }
    if (mobileMoreBackdrop) mobileMoreBackdrop.addEventListener('click', closeMobileMore);
    if (btnCloseMobileMore) btnCloseMobileMore.addEventListener('click', closeMobileMore);
    if (mobileMoreSheet) {
      mobileMoreSheet.querySelectorAll('.mobile-more-link').forEach(link => {
        link.addEventListener('click', closeMobileMore);
      });
    }

    document.querySelectorAll('dialog.modal').forEach(modal => {
      modal.addEventListener('click', (e) => {
        const rect = modal.getBoundingClientRect();
        const isInDialog = (
          rect.top <= e.clientY && e.clientY <= rect.top + rect.height &&
          rect.left <= e.clientX && e.clientX <= rect.left + rect.width
        );
        if (!isInDialog) {
          closeModal(modal);
        }
      });
    });

    // Modal scroll trapping & complete background scroll lock
    window.addEventListener('wheel', (e) => {
      const openModal = document.querySelector('dialog.modal[open]');
      if (!openModal) return;

      const targetStepper = e.target.closest ? e.target.closest('.setup-stepper') : null;
      if (targetStepper && targetStepper.scrollWidth > targetStepper.clientWidth) {
        if (e.deltaX !== 0) {
          const atLeft = targetStepper.scrollLeft <= 0 && e.deltaX < 0;
          const atRight = Math.ceil(targetStepper.scrollLeft + targetStepper.clientWidth) >= targetStepper.scrollWidth && e.deltaX > 0;
          if (atLeft || atRight) e.preventDefault();
          return;
        }
        if (e.deltaY !== 0) {
          targetStepper.scrollLeft += e.deltaY;
          e.preventDefault();
          return;
        }
      }

      const targetModalBody = e.target.closest ? e.target.closest('.modal-body') : null;
      if (targetModalBody) {
        const canScroll = targetModalBody.scrollHeight > targetModalBody.clientHeight;
        if (canScroll) {
          // If at top and scrolling up, or at bottom and scrolling down, prevent background scroll leak
          const atTop = targetModalBody.scrollTop <= 0 && e.deltaY < 0;
          const atBottom = (targetModalBody.scrollTop + targetModalBody.clientHeight >= targetModalBody.scrollHeight - 1) && e.deltaY > 0;
          if (atTop || atBottom) {
            e.preventDefault();
          }
          return;
        }
      }

      // If wheel event target is anywhere else in the open modal (header, footer, backdrop, inputs, padding)
      const activeBody = openModal.querySelector('.modal-body');
      if (activeBody && activeBody.scrollHeight > activeBody.clientHeight) {
        activeBody.scrollTop += e.deltaY;
      }
      // Never let the wheel event reach or scroll the background page
      e.preventDefault();
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      const openModal = document.querySelector('dialog.modal[open]');
      if (!openModal) return;

      const targetModalBody = e.target.closest ? e.target.closest('.modal-body') : null;
      const targetStepper = e.target.closest ? e.target.closest('.setup-stepper') : null;
      const inScrollableStepper = targetStepper && targetStepper.scrollWidth > targetStepper.clientWidth;
      if (!targetModalBody && !inScrollableStepper) {
        e.preventDefault();
      }
    }, { passive: false });
  }

  /* ==========================================================================
     15. Live Class Boundary Auto-Refresh & Application Bootstrapping
     ========================================================================== */
  let sessionTimingTimerId = null;
  let isSessionTimingWatcherActive = false;
  let lastAttendanceTimingSignature = '';
  let lastAttendanceRefreshDateKey = '';

  function getTodayTimingSignature(referenceNow = new Date()) {
    const now = referenceNow instanceof Date ? referenceNow : new Date();
    const todayKey = formatDateKey(now);
    const sessions = getDateSessions(todayKey, now);
    return `${todayKey}|${sessions.map(s => {
      const rec = AppState.calendarSessions[s.sessionKey] || null;
      const hiddenFlag = isTodayScheduleCardHidden(rec, now) ? 'H' : 'V';
      return `${s.sessionKey}:${s.status}:${hiddenFlag}`;
    }).join(',')}`;
  }

  function getNextSessionBoundaryDelayMs(referenceNow = new Date()) {
    const now = referenceNow instanceof Date ? referenceNow : new Date();
    const nowMs = now.getTime();
    const y = now.getFullYear();
    const m = now.getMonth();
    const d = now.getDate();
    const todayDow = now.getDay();
    const todayKey = formatDateKey(now);

    const candidateTimestamps = [
      new Date(y, m, d + 1, 0, 0, 0, 150).getTime()
    ];

    (AppState.timetable || []).forEach(slot => {
      if (!slot || Number(slot.dayOfWeek) !== todayDow) return;
      [slot.startTime, slot.endTime].forEach(timeStr => {
        if (!timeStr || typeof timeStr !== 'string') return;
        const parts = timeStr.trim().split(':');
        const hh = parseInt(parts[0], 10);
        const mm = parseInt(parts[1], 10);
        if (isNaN(hh) || isNaN(mm)) return;
        const boundaryMs = new Date(y, m, d, hh, mm, 0, 150).getTime();
        if (boundaryMs > nowMs) {
          candidateTimestamps.push(boundaryMs);
        }
      });

      const recorded = AppState.calendarSessions[`${todayKey}_${slot.id}`] || null;
      const markedMs = getSessionMarkedTimestampMs(recorded);
      if (markedMs !== null) {
        const hideAtMs = markedMs + TODAY_MARKED_HIDE_DELAY_MS + 150;
        if (hideAtMs > nowMs) {
          candidateTimestamps.push(hideAtMs);
        }
      }

      const remindersActive = Boolean(
        AppState.settings &&
        AppState.settings.classRemindersEnabled &&
        getNotificationPermissionState() === 'granted' &&
        !isDateHoliday(todayKey).isHoliday
      );
      if (remindersActive && slot.startTime && (!recorded || recorded.status === 'not_recorded')) {
        const parts = String(slot.startTime).trim().split(':');
        const hh = parseInt(parts[0], 10);
        const mm = parseInt(parts[1], 10);
        if (!isNaN(hh) && !isNaN(mm)) {
          const leadMs = Math.max(1, Math.floor(Number(AppState.settings.classReminderMinutes) || 15)) * 60 * 1000;
          const reminderAtMs = new Date(y, m, d, hh, mm, 0, 0).getTime() - leadMs + 150;
          if (reminderAtMs > nowMs) {
            candidateTimestamps.push(reminderAtMs);
          }
        }
      }
    });

    const earliest = Math.min(...candidateTimestamps);
    return Math.max(1000, Math.min(earliest - nowMs, 60000));
  }

  let syncTimerDepth = 0;

  function scheduleSessionTimingWatcher(referenceNow = new Date()) {
    if (sessionTimingTimerId) {
      clearTimeout(sessionTimingTimerId);
      sessionTimingTimerId = null;
    }
    const now = referenceNow instanceof Date ? referenceNow : new Date();
    if (!lastAttendanceRefreshDateKey) lastAttendanceRefreshDateKey = formatDateKey(now);
    if (!lastAttendanceTimingSignature) lastAttendanceTimingSignature = getTodayTimingSignature(now);

    let setTimeoutReturned = false;
    const delayMs = getNextSessionBoundaryDelayMs(now);
    sessionTimingTimerId = setTimeout(() => {
      if (!setTimeoutReturned || syncTimerDepth > 0) {
        return;
      }
      syncTimerDepth++;
      try {
        refreshAttendanceTimingViews();
      } finally {
        syncTimerDepth--;
      }
    }, delayMs);
    setTimeoutReturned = true;
    if (sessionTimingTimerId && typeof sessionTimingTimerId.unref === 'function') {
      sessionTimingTimerId.unref();
    }
  }

  function refreshAttendanceTimingViews(options = {}) {
    const now = options.now instanceof Date ? options.now : new Date();
    const newTodayKey = formatDateKey(now);
    const newSig = getTodayTimingSignature(now);
    const dateChanged = Boolean(lastAttendanceRefreshDateKey && newTodayKey !== lastAttendanceRefreshDateKey);

    if (dateChanged && AppState.quickAttendanceDate === lastAttendanceRefreshDateKey) {
      AppState.quickAttendanceDate = newTodayKey;
    }

    const shouldRender = Boolean(options.force) || dateChanged || newSig !== lastAttendanceTimingSignature;
    lastAttendanceRefreshDateKey = newTodayKey;
    lastAttendanceTimingSignature = newSig;

    if (shouldRender) {
      if (AppState.currentView === 'dashboard') {
        renderDashboard();
      } else if (AppState.currentView === 'quick-attendance') {
        renderQuickAttendance({ now });
      } else if (AppState.currentView === 'timetable' || AppState.currentView === 'calendar') {
        renderTimetable();
      }

      const modalSession = document.getElementById('modal-calendar-session');
      const isModalOpen = Boolean(
        modalSession && (modalSession.open || (typeof modalSession.hasAttribute === 'function' && modalSession.hasAttribute('open')))
      );
      if (isModalOpen && AppState.activeSessionData) {
        const { sessionKey, dateKey, slotId, subjectId, componentId } = AppState.activeSessionData;
        openCalendarSessionModal(sessionKey, dateKey, slotId, subjectId, componentId, { now });
      }
    }

    if (!options.skipSchedule && isSessionTimingWatcherActive) {
      scheduleSessionTimingWatcher(now);
    }
    checkAndFireClassReminders(now);
    return shouldRender;
  }

  let isSwUpdateRefreshing = false;

  function registerServiceWorker() {
    if (
      typeof window === 'undefined' ||
      typeof navigator === 'undefined' ||
      !navigator.serviceWorker ||
      typeof navigator.serviceWorker.register !== 'function' ||
      !window.isSecureContext
    ) {
      return;
    }

    const doRegister = () => {
      let sawController = Boolean(navigator.serviceWorker.controller);

      if (typeof navigator.serviceWorker.addEventListener === 'function') {
        navigator.serviceWorker.addEventListener('controllerchange', () => {
          if (!sawController) {
            sawController = true;
            return;
          }
          if (isSwUpdateRefreshing) return;
          isSwUpdateRefreshing = true;
          if (window.location && typeof window.location.reload === 'function') {
            window.location.reload();
          }
        });
      }

      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {
        // Ignore registration errors in restricted environments
      });
    };

    if (typeof document !== 'undefined' && document.readyState === 'complete') {
      doRegister();
    } else if (typeof window.addEventListener === 'function') {
      window.addEventListener('load', doRegister, { once: true });
    }
  }

  function initApp() {
    loadStateFromStorage();
    applyTheme(AppState.settings.theme);
    applySidebarState(AppState.sidebarState, { persist: false });

    const today = new Date().getDay();
    AppState.selectedTimetableDay = today === 0 ? 0 : today;

    initEvents();

    const initialHash = window.location.hash.replace('#', '') || 'dashboard';
    switchView(initialHash);

    isSessionTimingWatcherActive = true;
    scheduleSessionTimingWatcher();
    checkAndFireClassReminders();

    // If initial setup is not completed and no subjects exist, guide the user via Setup Wizard
    if (!AppState.isSetupCompleted && AppState.subjects.length === 0) {
      openSetupWizard();
    }

    registerServiceWorker();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }

  // Expose engine functions globally for verification/testing
  window.__BunkMateEngine = {
    calculateSubjectStats,
    calculateParentSubjectStats,
    calculateOverallAttendance,
    simulateTomorrowAttendance,
    loadStateFromStorage,
    saveStateToStorage,
    migrateSubject,
    normalizeTimetable,
    normalizeHistory,
    findSubject,
    findComponent,
    findSubjectAndComponent,
    getAllComponents,
    quickUpdateComponent,
    handleSubjectFormSubmit,
    handleSlotFormSubmit,
    handleConfirmRecordAttendance,
    handleUndoRecordAttendance,
    handleConfirmDelete,
    openModal,
    closeModal,
    generateNotifications,
    updateNotificationCenter,
    toggleNotificationPanel,
    openNotificationPanel,
    closeNotificationPanel,
    positionNotificationPanel,
    markAllNotificationsAsRead,
    markNotificationAsRead,
    getDateSessions,
    getPendingAttendanceSessions,
    isSessionEndTimePassed,
    resolveSessionTimingStatus,
    getNextSessionBoundaryDelayMs,
    getSessionMarkedTimestampMs,
    isTodayScheduleCardHidden,
    TODAY_MARKED_HIDE_DELAY_MS,
    checkAndFireClassReminders,
    requestClassNotificationPermission,
    sendTestClassNotification,
    renderClassReminderSettings,
    buildTimetableIcsContent,
    exportTimetableAsIcs,
    refreshAttendanceTimingViews,
    scheduleSessionTimingWatcher,
    getDateAcademicEvents,
    getTomorrowScheduledClasses,
    getTomorrowDate,
    isDateHoliday,
    getEffectiveHolidayDetails,
    getEnabledBuiltInHolidays,
    isDateWorkingDayOverride,
    setWorkingDayOverride,
    toggleHolidayPreference,
    renderHolidaySettings,
    setSessionAttendance,
    saveAcademicEvent,
    deleteAcademicEvent,
    getTimetableSetupState,
    checkSlotOverlap,
    handleFinalizeTimetable,
    handleToggleEditTimetable,
    handleWeeklySlotCardClick,
    openViewSlotModal,
    openAddSlotModal,
    openEditSlotModal,
    autoCalculateSlotModalEndTime,
    openCalendarSessionModal,
    renderWeeklyTimetable,
    renderAcademicCalendar,
    openSemesterModal,
    handleSemesterSettingsSubmit,
    renderTimetable,
    renderMonthView,
    renderWeekView,
    renderDayView,
    renderSelectedDayAgenda,
    formatDateKey,
    parseDateKey,
    formatDisplayDate,
    formatMonthYear,
    getComponentScheduleBudget,
    computeCappedComponentSchedules,
    isSlotBeforeTrackingCutoff,
    applyMidSemesterTrackingDates,
    reconcileDailySessions,
    generateSemesterTimetableSessions,
    applyTimetableSlotWithEffectiveDate,
    renderQuickAttendance,
    openEditCalendarDayModal,
    handleApplyUnexpectedHoliday,
    handleRestoreNormalDay,
    SetupWizardState,
    openSetupWizard,
    closeSetupWizard,
    renderSetupStep2,
    renderSetupStep5,
    handleCompleteSetup,
    goToSetupStep,
    renderSetupStep3,
    startEditSetupSlot,
    cancelEditSetupSlot,
    deleteSetupSlot,
    undoSetupSlotChange,
    handleCompleteSetup,
    APP_MODES,
    getEffectiveAppMode,
    isSetupConfigurationValid,
    renderDashboard,
    renderDashboardSubjectCards,
    renderFullSubjects,
    renderSubjectsGridCards,
    getSubjectsGridColumnCount,
    refreshSubjectsGridLayouts,
    renderSetupModeDashboard,
    handleCompleteSetupFromDashboard,
    calculateEndTime,
    autoCalculateSetupSlotEndTime,
    parseTimeToMinutes,
    calculateDaySlotPositions,
    renderSimulationBreakdown,
    createSubjectCardHtml,
    SIDEBAR_STATES,
    applySidebarState,
    toggleSidebarState,
    cycleSidebarState: toggleSidebarState,
    openMobileSidebar,
    closeMobileSidebar,
    toggleMobileSidebar,
    registerServiceWorker,
    AppState
  };

})();
