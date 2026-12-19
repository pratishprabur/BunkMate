# BunkMate — Smart Attendance & Bunk Planner

**BunkMate** is a clean, modern, installable **Progressive Web App (PWA)** attendance calculator and bunk planner designed for university and college students. It uses a **total-semester-classes-based attendance model** to answer: **“Can I take tomorrow off?”**, how many classes can still be missed, and how many upcoming classes must be attended.

Built with vanilla **HTML5, CSS3, and JavaScript**, BunkMate operates 100% client-side with zero frameworks, backends, databases, or tracking. All data is persisted privately in browser `localStorage`, and an offline-ready Service Worker keeps the app usable even without internet access.

---

## 🌟 Key Features

### 1. Total-Semester-Classes Attendance Model with Independent Theory & Lab Components
- **Subject Component Configurations**:
  1. **Theory only**: Single independent tracker for theory lectures.
  2. **Lab only**: Single independent tracker for laboratory/practical sessions.
  3. **Theory + Lab**: Two independent attendance components under a single parent subject, each with its own total semester classes, attended count, missed count, and minimum required attendance percentage (default 75%).
- **Strict Compliance Separation**:
  - Theory and Lab metrics are calculated and evaluated 100% independently.
  - High attendance in Theory never compensates for attendance shortages in Lab, or vice versa.
  - Parent subjects are flagged if either component falls below its configured requirement.
- **Planned Class Limits & Mid-Semester Support**:
  - Recurring weekly timetable sessions stop generating independently for each component once its planned semester class count is fulfilled (and never extend past the semester end date).
  - Supports both beginning-of-semester tracking (`0` prior counts) and mid-semester tracking (`remaining = total - priorAttended - priorMissed`) without fabricating historical records or double-counting.
  - Sundays, holidays, and cancelled classes do not consume planned teaching counts or affect attended/missed totals.
- **Core Metrics Maintained per Component**:
  - Classes held so far: $H = A + M$
  - Classes remaining in semester: $R = T - H$
  - Current attendance percentage: $(A / H) \times 100$ (displays *"No classes recorded yet"* when $H = 0$, never `NaN` or `Infinity`)
- **Safe Bunk Allowance (per Component)**:
  - Maximum total absences allowed across semester: $\lfloor T \times (100 - P) / 100 \rfloor$
  - Additional classes that can be missed: $\max(0, \min(R, \text{Max total absences} - M))$
  - If current attendance is below $P\%$, safe bunks is strictly 0 and recovery requirements are displayed.
- **Required Attendance for Remaining Semester**:
  - Shows minimum remaining classes to attend: $\max(0, \lceil T \times P / 100 \rceil - A)$.
  - Projected final attendance if every remaining class is attended: $((A + R) / T) \times 100$.
  - Projected final attendance if the full bunk allowance is used: $((A + (R - \text{Safe Bunks})) / T) \times 100$.

### 2. Centralized Quick Attendance & Pending Queue
- **Single Attendance Entry Point**: **Quick Attendance** serves as the centralized place to mark lectures **Attended** or **Absent** (with full **Undo** support), keeping Dashboard **Subject Attendance Overview** cards purely informational.
- **Automatic Oldest-First Pending Queue**: Detects past unmarked scheduled lectures across dates (without arbitrary date limits) and groups them chronologically with oldest pending lectures first, followed by today's classes.
- **Non-Blocking Flexibility**: Today's attendance can be marked even while older lectures remain pending.
- **End-Time Attendance Visibility**: Marking buttons appear **only after a scheduled class's local `endTime` has passed** (before start shows `Upcoming`, during class hides marking buttons, and cancelled/holiday sessions never allow marking), updating automatically without requiring a page refresh across Dashboard Today's Schedule, Quick Attendance, Academic Calendar agenda, and the session details modal.

### 3. Weekly Timetable & Academic Calendar
- **Normal vs. Edit Mode**: Weekly Timetable opens in read-only **Normal Mode** (clicking a lecture opens a clean read-only Class Details popup). Switching to **Edit Timetable** reveals Add/Edit/Delete controls.
- **Automatic End-Time Defaults**: Selecting a start time or switching between Theory and Lab auto-fills the end time in both **Setup Wizard Step 3** and **Add/Edit Timetable Class**:
  - **Theory**: `+40 minutes` from start time (e.g., `09:00` → `09:40`)
  - **Lab**: `+1 hr 40 mins` (`100 minutes`) from start time (e.g., `09:00` → `10:40`)
  - Manual overrides to end time are preserved; editing a saved slot retains its existing end time unless the start time is changed.
- **Academic Calendar & History**: Supports Day, Week, and Month views, date-specific edits (unexpected holidays, cancelling individual classes, restoring a normal day), and holiday/event tracking.

### 4. Compact Notification Centre
- **Bell-Anchored Dropdown**: Opens directly beneath the header bell icon, adapts cleanly to mobile and desktop viewports, scrolls independently when needed, and closes on outside tap or `Escape`.
- **Underline Category Tabs**: `All`, `Alerts`, and `Upcoming` tabs with live count pills and unread indicator dots.
- **Focused Alerts & Reminders**:
  - **Alerts**: Below-target and risk-warning items with inline SVG icons, mini percentage progress bars, concise target text, and `Review attendance →` links.
  - **Upcoming**: Shows **today's remaining and tomorrow's scheduled classes only** (excluding day-after-tomorrow onward) with `View timetable →` links.
- **Persistent State**: Individual read/unread state and **Mark all read** persist in `localStorage`.

### 5. Tomorrow Planner (“Can I take tomorrow off?”)
- **Accessible Secondary Workflow**: Accessible via sidebar navigation, the mobile **More** sheet, and the Dashboard shortcut tile (**Check tomorrow’s schedule →**).
- **Real-Time Calendar Sync**: Automatically identifies tomorrow's calendar date and day of week in the user's local timezone (handling weekends, month-ends, and leap years).
- **Fixed Semester Total Simulation**: Simulates attending/missing tomorrow's scheduled sessions without altering total semester counts or double-counting classes.
- **Scenario Comparison & Safe Logging**: Compares **Attend All Classes**, **Current Selected Absences**, and **Full Day Off**, clearly distinguishes pre-existing shortages, and requires explicit confirmation (**Record Tomorrow's Attendance**) with duplicate protection and **Undo**.

### 6. What-If Sandbox Simulator
- Interactive simulator to test hypothetical future attendance patterns ($+N$ attended, $+B$ missed), dynamically bounded by remaining classes ($N + B \le R$).
- **Streamlined Single-Screen Mobile View**: On mobile (`<= 768px`), **Projected Outcome** sits at the top above compact inline `[slider] [+1] [+3] [+5] [input]` controls so percentage changes stay visible right above your thumb without scrolling.
- Displays clean single-line **Current Attendance** and **Projected Attendance** circular rings, delta pill, target progress bar (desktop), status badge, and concise scenario status without mutating saved data.

### 7. Collapsible & Responsive Sidebar Navigation
- **Topbar Sidebar Toggle**: A persistent toggle button in the top navigation bar alternates desktop layouts cleanly between two states and remembers the selection across views and browser reloads in `localStorage`:
  1. **Expanded (Default)**: Full `260px` sidebar showing BunkMate branding, navigation icons and labels, subject count badge, the **Overall Health** summary card, and the **Saved locally** indicator.
  2. **Icon-Only**: Compact `76px` sidebar keeping the BunkMate logo compact, displaying navigation icons with active-page highlighting and accessible hover/focus tooltips, and hiding navigation labels and the Overall Health card.
- **Smooth Synchronized Transitions**: Sidebar width and main content margins animate smoothly without sudden layout jumps (and respect reduced-motion preferences).
- **Responsive Mobile Navigation**: On viewports `<= 768px`, the topbar button opens a full-label slide-out navigation drawer backed by a dimmed modal backdrop (closing on link tap, backdrop tap, `Escape`, or resize to desktop). A bottom navigation bar provides quick access to Home, Subjects, Timetable, Calendar, and the **More** tile sheet (`Tomorrow Planner`, `What-If Simulator`, `Settings & Data`).

### 8. Subject Attendance Overview Grid & Card Layout
- **Non-Stretched Masonry Multi-Column Grid**: Subject cards on both the Dashboard (**Subject Attendance Overview**) and **Subjects Management** view render inside an independent-column masonry grid (3 columns on desktop, 2 columns on medium viewports, and 1 column on mobile) with consistent column widths, spacing, and natural content-based card heights—shorter standalone cards are never stretched vertically to match taller grouped cards.
- **Independent Component Cards**: For **Theory + Lab** subjects, Theory and Lab components are rendered as separate inner cards inside the parent card and evaluated strictly independently, with no redundant combined attendance total or combined percentage summary row.
- **Clean Separation of Concerns**:
  - **Subject Attendance Overview (Dashboard)**: Informational only — displays percentage, progress track with target marker, attended/missed/total held counts, and safe bunk or shortage recovery info.
  - **Manage All (Subjects view)**: Add, search/filter/sort, edit, and delete subjects.
  - **Secondary Tools & Shortcuts**: Minimal icon-on-top box grid (`2×2` on mobile/tablet, `4` columns on desktop) without subtitle clutter.

### 9. Progressive Web App (PWA) & Offline Support
- **Installable Standalone App**: Configured via [manifest.webmanifest](manifest.webmanifest) (`name` / `short_name`: `BunkMate`, `display: "standalone"`, `start_url` / `scope: "./"`, `theme_color: "#0b111e"`, `background_color: "#080c15"`) with generated PNG icons in `assets/icons/` (`icon-192.png`, `icon-512.png`, `icon-512-maskable.png`, and `apple-touch-icon.png`).
- **Offline Caching & Safe Updates** ([sw.js](sw.js)):
  - Precaches the 10 core local app-shell assets under `bunkmate-pwa-v1` (external Google Fonts are excluded from install precache).
  - **Network-First** for HTML navigations, CSS, JS, and manifest (normalized keys + `ignoreSearch: true` offline fallback) so online updates arrive immediately and offline launches always work.
  - **Cache-First** for local `assets/` images and icons.
  - Best-effort **Stale-While-Revalidate** with an empty `200 text/css` offline fallback for Google Fonts so font outages never break rendering.
  - Cleans only outdated `bunkmate-pwa-*` caches on `activate` and **never accesses `localStorage`**.
- **Silent Auto-Refresh on Update**: Registers `./sw.js` only in secure contexts where `navigator.serviceWorker` is available; uses a `sawController` + one-time reload guard on `controllerchange` so updates refresh silently once without double-loading on initial install or looping.
- **Dynamic Status Bar Theme**: Updates `<meta name="theme-color" id="meta-theme-color">` automatically (`#0b111e` dark / `#ffffff` light).

### 10. Settings, Backup & Themes
- Configurable **Caution Margin** (default `2.0%`) and default required attendance percentage.
- **Dark Mode**, **Light Mode**, and **Follow System** theme selector (saved in `localStorage`).
- **Data Portability**: Full JSON export and import for device-to-device transfer.
- **Safe Reset**: Secure data wipe requiring typed `RESET` confirmation.
- **Quiet UI**: Popup toast notifications are disabled across desktop and mobile.

---

## 📐 Mathematical Formulas

| Metric | Formula | Behavior |
| :--- | :--- | :--- |
| **Classes Held ($H$)** | $A + M$ | Classes attended plus classes missed so far. |
| **Classes Remaining ($R$)** | $T - H$ | Upcoming classes planned in the semester. |
| **Current Attendance** | $(A / H) \times 100$ | Displays *"No classes recorded yet"* if $H = 0$. |
| **Max Total Absences Allowed** | $\lfloor T \times (100 - P) / 100 \rfloor$ | Always floored; never rounded upward. |
| **Additional Absences Allowed** | $\max(0, \min(R, \text{Max Total Absences} - M))$ | 0 if current attendance $< P\%$. Bounded by $R$. |
| **Min Remaining to Attend** | $\max(0, \lceil T \times P / 100 \rceil - A)$ | Target attendance needed across remaining classes. |
| **Final \% (All Attended)** | $((A + R) / T) \times 100$ | Maximum achievable attendance this semester. |
| **Final \% (Max Bunks Used)** | $((A + (R - \text{Safe Bunks})) / T) \times 100$ | Attendance if student takes all safe bunks. |
| **Overall Attendance** | $\frac{\sum A}{\sum H} \times 100$ | Weighted true total across all subjects. |

---

## 🚀 How to Run Locally

### Option 1: Local Development Server (Recommended for PWA Testing)
From the project folder, run:

```bash
# Using Python (LAN-accessible):
python -m http.server 8000 --bind 0.0.0.0

# Using Node.js:
npx serve .
```
Then visit `http://localhost:8000`. Chrome treats `localhost` as a secure context, so Service Worker registration, offline mode, and PWA installation all work out of the box.

> **Android Chrome Installation Note:** Plain HTTP on a LAN IP (e.g., `http://192.168.x.x:8000`) is **not** a secure context, so Android Chrome blocks Service Workers and full standalone PWA install prompts over LAN HTTP. To install BunkMate on Android, deploy the static files over **HTTPS** (e.g., GitHub Pages, Netlify, Cloudflare Pages, or Vercel), or forward the port over USB via `adb reverse tcp:8000 tcp:8000` and open `http://localhost:8000` on the phone.

### Option 2: Direct Browser Launch
Open [index.html](index.html) directly in a modern browser. Note that Service Workers are inactive over `file://`; Google Fonts (`Inter` and `JetBrains Mono`) gracefully fall back to system fonts when offline.

---

## 🧪 Automated Test Suites

All test scripts live in `scratch/` and run directly with Node.js (no build step required):

```bash
node scratch/test_pwa_setup.js
node scratch/test_pre_release_audit.js
node scratch/test_notification_centre_ui.js
node scratch/test_endtime_button_visibility.js
node scratch/test_planned_generation_limits.js
node scratch/test_pending_attendance_system.js
node scratch/test_sidebar_and_cards.js
node scratch/test_tomorrow_off_logic.js
node scratch/test_step3_endtime_and_ui.js
node scratch/test_setup_daily_features.js
node scratch/test_timetable_grid.js
node scratch/test_subject_target_pills.js
```
