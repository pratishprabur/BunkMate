/**
 * BunkMate — Official 2027 Holiday Dataset (Local-First / Offline-Compatible)
 *
 * Strictly Stage 2 data module:
 * - No network requests, no backend, no live API dependency.
 * - Does NOT write to localStorage or mutate AppState.academicEvents.
 * - Compiles ONLY compulsory Central Government holidays (India) and general
 *   Tamil Nadu public holidays from official 2027 government notifications.
 *
 * Sources:
 * 1. Government of India, Department of Personnel and Training (DoPT)
 *    Office Memorandum F.No. 12/2/2023-JCA dated 16 July 2026
 *    (14 compulsory holidays for Central Government offices nationwide; Para 2).
 * 2. Government of Tamil Nadu, Public (Miscellaneous) Department
 *    G.O. (Ms.) No. 613 dated 6 October 2026
 *    Tamil Nadu Government Gazette Extraordinary No. 437
 *    (23 general public holidays under the Negotiable Instruments Act, 1881;
 *    excludes bank-only Annual Closing of Accounts on 2027-04-01).
 */
(function (root) {
  'use strict';

  const OFFICIAL_SOURCES = Object.freeze({
    india_national: Object.freeze({
      id: 'india_national_2027',
      authority: 'Government of India (DoPT)',
      document: 'Office Memorandum F.No. 12/2/2023-JCA',
      issuedDate: '2026-07-16',
      scopeLabel: 'India National Holidays',
      notes: 'The 3 national holidays of India: Republic Day (2027-01-26), Independence Day (2027-08-15), and Mahatma Gandhi\'s Birthday (2027-10-02). All 3 also appear in central_government_compulsory and tamil_nadu.'
    }),
    central_government_compulsory: Object.freeze({
      id: 'dopt_compulsory_2027',
      authority: 'Government of India (DoPT)',
      document: 'Office Memorandum F.No. 12/2/2023-JCA',
      issuedDate: '2026-07-16',
      scopeLabel: 'Central Government Compulsory Holidays (DoPT)',
      notes: 'Para 2 list of 14 compulsory holidays observed in Central Government offices nationwide during 2027 (3 national holidays + 11 remaining compulsory observances across 10 unique dates, as Independence Day and Milad-un-Nabi share 2027-08-15). Excludes 3 locally selected optional holidays (e.g. Delhi choices: Holi, Ram Navami, Janmashtami) and Annexure-II Restricted Holidays.'
    }),
    tamil_nadu: Object.freeze({
      id: 'tn_go_613_2027',
      authority: 'Government of Tamil Nadu (Public Department)',
      document: 'G.O. (Ms.) No. 613, Gazette Extraordinary No. 437',
      issuedDate: '2026-10-06',
      scopeLabel: 'Tamil Nadu Public Holidays',
      notes: '23 general public holidays under the Negotiable Instruments Act, 1881. Excludes bank-only Annual Closing of Accounts (2027-04-01).'
    })
  });

  const EXCLUDED_HOLIDAYS_2027 = Object.freeze([
    Object.freeze({
      title: 'Annual Closing of Accounts for Commercial Banks & Co-operative Banks',
      date: '2027-04-01',
      reason: 'bank_only',
      sourceRef: 'TN G.O. (Ms.) No. 613 (Sl. No. 9)',
      notes: 'Applicable exclusively to commercial and co-operative banks; not a holiday for general offices or colleges.'
    }),
    Object.freeze({
      title: 'Holi',
      date: '2027-03-23',
      reason: 'optional_regional_dopt',
      sourceRef: 'DoPT OM F.No. 12/2/2023-JCA (Annexure-I Delhi choice / Para 3.1 optional pool)',
      notes: 'Selected for Delhi/New Delhi offices from the 12 optional occasions; not one of the 14 compulsory nationwide holidays and not in TN G.O. 613.'
    }),
    Object.freeze({
      title: 'Ram Navami',
      date: '2027-04-15',
      reason: 'optional_regional_dopt',
      sourceRef: 'DoPT OM F.No. 12/2/2023-JCA (Annexure-I Delhi choice / Para 3.1 optional pool)',
      notes: 'Selected for Delhi/New Delhi offices from the 12 optional occasions; not one of the 14 compulsory nationwide holidays and not in TN G.O. 613.'
    }),
    Object.freeze({
      title: 'Restricted Holidays (Annexure-II)',
      date: null,
      reason: 'restricted_optional',
      sourceRef: 'DoPT OM F.No. 12/2/2023-JCA (Annexure-II)',
      notes: 'Optional individual-choice holidays (employees may pick 2); not compulsory public holidays.'
    })
  ]);

  const REF_BOTH = 'DoPT OM F.No. 12/2/2023-JCA (2026-07-16); TN G.O. (Ms.) No. 613, Gazette Extraordinary No. 437 (2026-10-06)';
  const REF_IN = 'DoPT OM F.No. 12/2/2023-JCA (2026-07-16)';
  const REF_TN = 'TN G.O. (Ms.) No. 613, Gazette Extraordinary No. 437 (2026-10-06)';

  const SRC_BOTH = 'Government of India (DoPT) & Government of Tamil Nadu (Public Department)';
  const SRC_IN = 'Government of India (DoPT)';
  const SRC_TN = 'Government of Tamil Nadu (Public Department)';

  // 26 unique-date official entries:
  // - 3 India national holidays (india_national): Republic Day, Independence Day, Gandhi Jayanti (also in central_government_compulsory & tamil_nadu).
  // - 13 unique dates in central_government_compulsory (covering all 14 DoPT compulsory observances; Independence Day & Milad-un-Nabi share 2027-08-15).
  // - 22 unique dates in tamil_nadu (covering all 23 general TN G.O. 613 public holidays; excludes bank-only 2027-04-01).
  // - Preserves official state vs. central dates where Muharram (06-15 vs 06-16) and Deepavali (10-28 vs 10-29) differ.
  const RAW_ENTRIES = [
    {
      id: 'in-tn-2027-01-01-new-years-day',
      title: "New Year's Day",
      date: '2027-01-01',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Friday. Tamil Nadu State Public Holiday under G.O. (Ms.) No. 613.'
    },
    {
      id: 'in-tn-2027-01-15-pongal',
      title: 'Pongal',
      date: '2027-01-15',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Friday. Tamil Nadu State Public Holiday.'
    },
    {
      id: 'in-tn-2027-01-16-thiruvalluvar-day',
      title: 'Thiruvalluvar Day',
      date: '2027-01-16',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Saturday. Tamil Nadu State Public Holiday.'
    },
    {
      id: 'in-tn-2027-01-17-uzhavar-thirunal',
      title: 'Uzhavar Thirunal',
      date: '2027-01-17',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Sunday. Tamil Nadu State Public Holiday.'
    },
    {
      id: 'in-tn-2027-01-22-thai-poosam',
      title: 'Thai Poosam',
      date: '2027-01-22',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Friday. Tamil Nadu State Public Holiday.'
    },
    {
      id: 'in-2027-01-26-republic-day',
      title: 'Republic Day',
      date: '2027-01-26',
      category: 'public_holiday',
      scope: 'india_national',
      scopes: ['india_national', 'central_government_compulsory', 'tamil_nadu'],
      holidayClass: 'national',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Tuesday. Observed nationwide (DoPT compulsory) and in Tamil Nadu (G.O. 613).'
    },
    {
      id: 'in-2027-03-10-id-ul-fitr',
      title: "Ramzan (Idu'l Fitr)",
      date: '2027-03-10',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory', 'tamil_nadu'],
      holidayClass: 'compulsory_central',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: true,
      conflictGroup: null,
      notes: 'Wednesday. Subject to moon sighting. Listed in both DoPT compulsory list and TN G.O. 613.'
    },
    {
      id: 'in-2027-03-26-good-friday',
      title: 'Good Friday',
      date: '2027-03-26',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory', 'tamil_nadu'],
      holidayClass: 'compulsory_central',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Friday. Observed nationwide (DoPT compulsory) and in Tamil Nadu (G.O. 613).'
    },
    {
      id: 'in-tn-2027-04-07-telugu-new-years-day',
      title: "Telugu New Year's Day",
      date: '2027-04-07',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Wednesday. Tamil Nadu State Public Holiday (Ugadi).'
    },
    {
      id: 'in-tn-2027-04-14-tamil-new-year-ambedkar-jayanti',
      title: "Tamil New Year's Day / Dr. B.R. Ambedkar's Birthday",
      date: '2027-04-14',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: "Wednesday. Combined entry in TN G.O. 613 for Tamil New Year's Day and Dr. B.R. Ambedkar's Birthday."
    },
    {
      id: 'in-2027-04-19-mahavir-jayanti',
      title: 'Mahavir Jayanti',
      date: '2027-04-19',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory', 'tamil_nadu'],
      holidayClass: 'compulsory_central',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Monday. Listed in both DoPT compulsory list and TN G.O. 613 (spelled Mahaveer Jayanthi in G.O. 613).'
    },
    {
      id: 'in-tn-2027-05-01-may-day',
      title: 'May Day',
      date: '2027-05-01',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Saturday. Tamil Nadu State Public Holiday.'
    },
    {
      id: 'in-2027-05-17-id-ul-zuha',
      title: "Bakrid (Idu'l Zuha)",
      date: '2027-05-17',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory', 'tamil_nadu'],
      holidayClass: 'compulsory_central',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: true,
      conflictGroup: null,
      notes: 'Monday. Subject to moon sighting. Listed in both DoPT compulsory list and TN G.O. 613.'
    },
    {
      id: 'in-nat-2027-05-20-buddha-purnima',
      title: 'Buddha Purnima',
      date: '2027-05-20',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory'],
      holidayClass: 'compulsory_central',
      source: SRC_IN,
      notificationRef: REF_IN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Thursday. DoPT compulsory holiday nationwide; not listed as a public holiday in TN G.O. 613.'
    },
    {
      id: 'in-tn-2027-06-15-muharram',
      title: 'Muharram (Yaom-E-Shahadath)',
      date: '2027-06-15',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: true,
      conflictGroup: 'muharram_2027',
      notes: 'Tuesday. Subject to moon sighting. TN G.O. 613 notifies 2027-06-15; DoPT OM lists 2027-06-16.'
    },
    {
      id: 'in-nat-2027-06-16-muharram',
      title: 'Muharram',
      date: '2027-06-16',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory'],
      holidayClass: 'compulsory_central',
      source: SRC_IN,
      notificationRef: REF_IN,
      moonDependent: true,
      conflictGroup: 'muharram_2027',
      notes: 'Wednesday. Subject to moon sighting. DoPT OM lists 2027-06-16; TN G.O. 613 notifies 2027-06-15.'
    },
    {
      id: 'in-2027-08-15-independence-day-milad-un-nabi',
      title: "Independence Day / Milad-un-Nabi (Prophet's Birthday)",
      date: '2027-08-15',
      category: 'public_holiday',
      scope: 'india_national',
      scopes: ['india_national', 'tamil_nadu', 'central_government_compulsory'],
      holidayClass: 'national',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: true,
      conflictGroup: null,
      notes: "Sunday. Both Independence Day and Milad-un-Nabi (Id-e-Milad, moon-dependent) fall on 2027-08-15 in both DoPT OM and TN G.O. 613."
    },
    {
      id: 'in-tn-2027-08-25-krishna-jayanthi',
      title: 'Krishna Jayanthi',
      date: '2027-08-25',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Wednesday. Tamil Nadu State Public Holiday. (Note: Janmashtami is optional/Delhi-choice in DoPT OM, not compulsory nationwide.)'
    },
    {
      id: 'in-tn-2027-09-04-vinayakar-chathurthi',
      title: 'Vinayakar Chathurthi',
      date: '2027-09-04',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Saturday. Tamil Nadu State Public Holiday under G.O. (Ms.) No. 613.'
    },
    {
      id: 'in-2027-10-02-gandhi-jayanthi',
      title: "Mahatma Gandhi's Birthday (Gandhi Jayanthi)",
      date: '2027-10-02',
      category: 'public_holiday',
      scope: 'india_national',
      scopes: ['india_national', 'central_government_compulsory', 'tamil_nadu'],
      holidayClass: 'national',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Saturday. Observed nationwide (DoPT compulsory) and in Tamil Nadu (G.O. 613).'
    },
    {
      id: 'in-tn-2027-10-08-ayutha-pooja',
      title: 'Ayutha Pooja',
      date: '2027-10-08',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Friday. Tamil Nadu State Public Holiday (Saraswathi Pooja / Ayutha Pooja).'
    },
    {
      id: 'in-2027-10-09-vijaya-dashami',
      title: 'Dussehra (Vijaya Dasami)',
      date: '2027-10-09',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory', 'tamil_nadu'],
      holidayClass: 'compulsory_central',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Saturday. Listed in both DoPT compulsory list (Vijaya Dashmi) and TN G.O. 613 (Vijaya Dasami).'
    },
    {
      id: 'in-tn-2027-10-28-deepavali',
      title: 'Deepavali',
      date: '2027-10-28',
      category: 'public_holiday',
      scope: 'tamil_nadu',
      scopes: ['tamil_nadu'],
      holidayClass: 'state_public',
      source: SRC_TN,
      notificationRef: REF_TN,
      moonDependent: false,
      conflictGroup: 'deepavali_2027',
      notes: 'Thursday. TN G.O. 613 notifies 2027-10-28. DoPT lists 2027-10-29 and allows Central offices in Naraka Chaturdasi states to observe the state holiday date.'
    },
    {
      id: 'in-nat-2027-10-29-diwali',
      title: 'Diwali (Deepavali)',
      date: '2027-10-29',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory'],
      holidayClass: 'compulsory_central',
      source: SRC_IN,
      notificationRef: REF_IN,
      moonDependent: false,
      conflictGroup: 'deepavali_2027',
      notes: 'Friday. DoPT central list date is 2027-10-29; TN G.O. 613 notifies 2027-10-28.'
    },
    {
      id: 'in-nat-2027-11-14-guru-nanaks-birthday',
      title: "Guru Nanak's Birthday",
      date: '2027-11-14',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory'],
      holidayClass: 'compulsory_central',
      source: SRC_IN,
      notificationRef: REF_IN,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Sunday. DoPT compulsory holiday nationwide; not listed as a public holiday in TN G.O. 613.'
    },
    {
      id: 'in-2027-12-25-christmas',
      title: 'Christmas Day',
      date: '2027-12-25',
      category: 'public_holiday',
      scope: 'central_government_compulsory',
      scopes: ['central_government_compulsory', 'tamil_nadu'],
      holidayClass: 'compulsory_central',
      source: SRC_BOTH,
      notificationRef: REF_BOTH,
      moonDependent: false,
      conflictGroup: null,
      notes: 'Saturday. Observed nationwide (DoPT compulsory) and in Tamil Nadu (G.O. 613).'
    }
  ];

  const FROZEN_ENTRIES = Object.freeze(
    RAW_ENTRIES.map(entry => Object.freeze({
      ...entry,
      endDate: entry.date,
      year: 2027,
      scopes: Object.freeze(entry.scopes.slice())
    }))
  );

  function cloneEntry(entry) {
    return {
      ...entry,
      scopes: entry.scopes.slice()
    };
  }

  /**
   * Pure retrieval helper for Stage 2 and later stages.
   * Does not read or write localStorage or AppState.
   *
   * @param {Object} [options]
   * @param {boolean} [options.includeIndiaNational=true]
   * @param {boolean} [options.includeCentralGovernmentCompulsory=true]
   * @param {boolean} [options.includeTamilNadu=true]
   * @param {string|null} [options.scope=null] - Restrict strictly to entries containing this scope.
   * @param {string|null} [options.startDate=null] - Inclusive YYYY-MM-DD filter.
   * @param {string|null} [options.endDate=null] - Inclusive YYYY-MM-DD filter.
   * @returns {Array<Object>} Sorted shallow-cloned holiday entries (no duplicate IDs or dates).
   */
  function getHolidays(options = {}) {
    const includeIndiaNational = options.includeIndiaNational !== undefined ? Boolean(options.includeIndiaNational) : true;
    const includeCentralGovernmentCompulsory = options.includeCentralGovernmentCompulsory !== undefined ? Boolean(options.includeCentralGovernmentCompulsory) : true;
    const includeTamilNadu = options.includeTamilNadu !== undefined ? Boolean(options.includeTamilNadu) : true;
    const strictScope = options.scope || null;
    const startDate = options.startDate || null;
    const endDate = options.endDate || null;

    return FROZEN_ENTRIES
      .filter(entry => {
        if (strictScope && !entry.scopes.includes(strictScope)) return false;
        const matchesEnabledScope =
          (includeIndiaNational && entry.scopes.includes('india_national')) ||
          (includeCentralGovernmentCompulsory && entry.scopes.includes('central_government_compulsory')) ||
          (includeTamilNadu && entry.scopes.includes('tamil_nadu'));
        if (!matchesEnabledScope) return false;
        if (startDate && entry.date < startDate) return false;
        if (endDate && entry.date > endDate) return false;
        return true;
      })
      .map(cloneEntry);
  }

  function getHolidayByDate(dateKey, options = {}) {
    if (!dateKey || typeof dateKey !== 'string') return null;
    const matches = getHolidays({ ...options, startDate: dateKey, endDate: dateKey });
    return matches.length > 0 ? matches[0] : null;
  }

  const dataset = Object.freeze({
    year: 2027,
    sources: OFFICIAL_SOURCES,
    excluded: EXCLUDED_HOLIDAYS_2027,
    entries: FROZEN_ENTRIES,
    getHolidays,
    getHolidayByDate
  });

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = dataset;
  }
  if (root) {
    root.BunkMateHolidays2027 = dataset;
  }
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
