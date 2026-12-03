# Emerald design system

This document describes the tokens, colours, type, motion and shared components that make up Emerald's interface. It reflects the code as it is; when this file and the code disagree, the code wins and this file should be fixed.

Source of truth:

| Area | File |
| --- | --- |
| Spacing, radii, type, icons, motion, breakpoints | `src/theme/tokens.ts` |
| Colour roles, accents, course colours | `src/theme/colors.ts` |
| Active theme and accent | `src/theme/ThemeProvider.tsx` (`useTheme()`) |
| Shared components | `src/components/ui/*` (import from `@/components/ui`) |
| Layout information | `src/hooks/useLayout.ts` |
| Navigation chrome | `src/features/navigation/*`, `src/app/(tabs)/_layout.tsx` |
| Contrast checks | `tests/theme/contrast.test.ts` |

## Principles

- **A quiet study desk.** Chrome is graphite ink on paper. Surfaces are separated by small steps in tone and hairline borders, not by colour.
- **One accent, used rarely.** The accent marks the primary action, the current selection, links, and the one figure on a screen that matters. Everything else is neutral.
- **The course tab is the signature.** A course's colour appears as a narrow 3 px tab on the leading edge of anything that belongs to that course, like the coloured dividers in a ring binder. Course colours do not tint backgrounds, buttons or text.
- **Numbers hold still.** Figures, times and counts use tabular digits so they do not shift as they change.
- **Semantic roles, not hex values.** Components read a role (`colors.surface`, `colors.accent`) from `useTheme()`; they do not hard-code colours.

## Colour

### Theme selection

`ThemeProvider` reads two settings: `themePreference` (`'system' | 'light' | 'dark'`) and `accent`. With `'system'`, the app is light only when the OS reports light; any other value, including an unknown one, gives dark. Dark is also the context default. The provider sets the native root background (`expo-system-ui`) to `background`, and on web sets `color-scheme` on the document.

### Palette roles

| Role | Purpose | Light | Dark |
| --- | --- | --- | --- |
| `background` | App background | `#F7F9F7` | `#101412` |
| `chrome` | Sidebar, bottom bar | `#EEF2EF` | `#0C0F0D` |
| `surface` | Cards, panels, sheets, dialogs | `#FFFFFF` | `#191F1C` |
| `raised` | Inputs, secondary buttons, active rows | `#EDF1EE` | `#222A26` |
| `pressed` | Pressed state of neutral rows | `#E3E8E5` | `#2A332F` |
| `hairline` | Default borders and dividers | `rgba(16, 20, 18, 0.08)` | `rgba(227, 234, 230, 0.08)` |
| `hairlineStrong` | Borders of sheets, dialogs, popovers | `rgba(16, 20, 18, 0.14)` | `rgba(227, 234, 230, 0.14)` |
| `text` | Primary text | `#111614` | `#E3EAE6` |
| `textSecondary` | Supporting text, inactive labels | `#4A5551` | `#9EAAA4` |
| `textMuted` | Meta, placeholders, hints | `#66716C` | `#7E8A84` |
| `onPrimary` | Text on a filled primary button | `#FFFFFF` | accent `darkOn` |
| `primary` | Filled primary action | accent `light` | accent `dark` |
| `primaryPressed` | Pressed primary | accent `lightPressed` | accent `darkPressed` |
| `accent` | Accent as ink: selection, links, key figure | accent `light` | accent `darkInk` |
| `accentSoft` | Faint selection wash | accent RGB at 0.12 | accent RGB at 0.14 |
| `positive` | Success | `#15803D` | `#3FCF8E` |
| `warning` | Warning | `#9A6700` | `#D9A53A` |
| `danger` | Errors, destructive actions | `#C8312B` | `#F2706A` |
| `dangerSoft` | Danger button fill | `rgba(200, 49, 43, 0.08)` | `rgba(242, 112, 106, 0.12)` |
| `scrim` | Behind modals | `rgba(10, 14, 12, 0.42)` | `rgba(2, 5, 4, 0.62)` |
| `inverseSurface` | Toast background | `#111614` | `#E3EAE6` |
| `inverseText` | Toast text | `#F7F9F7` | `#101412` |
| `inverseAccent` | Toast action | accent `inverse` | accent `light` |
| `inverseDanger` | Toast error text | `#FF8A80` | `#B42318` |
| `chartMuted` | Non-highlighted chart series | `#D5DDD9` | `#2F3833` |
| `chartGrid` | Chart grid lines | `rgba(16, 20, 18, 0.06)` | `rgba(227, 234, 230, 0.06)` |

The `brand` constants behind these are: emerald `#10B981`, deep emerald `#047857`, jade `#34D399`, ink `#101412`, ink surface `#191F1C`, paper `#F7F9F7`, white `#FFFFFF`.

### Accent choices

The user picks one of five accents (`AccentId`). Emerald is the default.

| Accent | Light fill and ink (`light`) | Light pressed | Dark fill (`dark`) | Dark pressed | Dark ink (`darkInk`) | Text on dark fill (`darkOn`) | Inverse (`inverse`) |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Emerald | `#047857` | `#036A4C` | `#10B981` | `#0EA371` | `#34D399` | `#04261B` | `#34D399` |
| Teal | `#0F766E` | `#0B5F58` | `#14B8A6` | `#0FA394` | `#2DD4BF` | `#042F2B` | `#2DD4BF` |
| Sky | `#0369A1` | `#02598A` | `#38BDF8` | `#22AEEB` | `#7DD3FC` | `#06283A` | `#7DD3FC` |
| Amber | `#B45309` | `#9A4607` | `#F59E0B` | `#E08E06` | `#FBBF24` | `#3A2402` | `#FBBF24` |
| Rose | `#BE123C` | `#A10F33` | `#FB7185` | `#F25A71` | `#FDA4AF` | `#3D0A14` | `#FDA4AF` |

In the light theme the filled button is the deep tone with white text. In the dark theme the filled button is the bright tone with near-black text, and accent ink uses the lighter `darkInk` tone.

### Contrast guarantees

`tests/theme/contrast.test.ts` computes WCAG contrast and fails the build if any of these drop below 4.5:1:

- For every accent, in both themes: `onPrimary` on `primary`, and `accent` on `surface`.
- In both themes (emerald palette): `text` on `background`, `textSecondary` on `surface`, `textMuted` on `surface`.

Current ratios, for reference:

| Check | Emerald | Teal | Sky | Amber | Rose |
| --- | --- | --- | --- | --- | --- |
| Light: white on `primary` (same as accent on white) | 5.48 | 5.47 | 5.93 | 5.02 | 6.29 |
| Dark: `onPrimary` on `primary` | 6.38 | 5.83 | 7.14 | 6.82 | 6.23 |
| Dark: `accent` on `surface` | 8.71 | 9.00 | 10.04 | 10.03 | 8.86 |

| Check | Light | Dark |
| --- | --- | --- |
| `text` on `background` | 17.28 | 15.19 |
| `textSecondary` on `surface` | 7.75 | 6.97 |
| `textMuted` on `surface` | 5.07 | 4.67 |

Dark `textMuted` has the least headroom. Any change to neutrals or accents must keep the test passing.

### Course colours

Course colours are separate from accents. They are chosen to stay legible as a 3 px tab and as a dot on both paper and ink.

| id | Value | id | Value |
| --- | --- | --- | --- |
| emerald (default) | `#10B981` | violet | `#A855F7` |
| teal | `#14B8A6` | rose | `#F43F5E` |
| sky | `#38BDF8` | orange | `#F97316` |
| blue | `#3B82F6` | amber | `#EAB308` |
| indigo | `#6366F1` | slate | `#64748B` |

They are only rendered through `CourseTab`, `Dot`, and the colour picker in the course form. They are not tested for text contrast and must not be used as text or fill behind text.

### Fixed tones outside the palette

A few places use fixed colours on purpose: `BrandMark` (its own gem facets), the light-theme card shadow colour `#0B1410`, and notebook and document paper layers (page backgrounds stay white, with fixed ink tones, in both themes). New interface code should use palette roles.

## Typography

Families are loaded with `useFonts` in `src/app/_layout.tsx` from `@expo-google-fonts/inter` and `@expo-google-fonts/jetbrains-mono`.

| Token | Font |
| --- | --- |
| `fontFamily.regular` | `Inter_400Regular` |
| `fontFamily.medium` | `Inter_500Medium` |
| `fontFamily.semibold` | `Inter_600SemiBold` |
| `fontFamily.mono` | `JetBrainsMono_400Regular` |
| `fontFamily.monoMedium` | `JetBrainsMono_500Medium` |

No `Text` variant uses semibold; interface weight tops out at 500. Semibold is loaded for rich-text rendering.

### Text variants

Use `<Text variant=... tone=...>` from `@/components/ui`. Default variant is `body`, default tone `primary`.

| Variant | Font | Size / line height | Letter spacing | Typical use |
| --- | --- | --- | --- | --- |
| `caption` | Inter 400 | 12 / 16 | 0.1 | Field hints, bottom bar labels, sidebar group labels |
| `small` | Inter 400 | 13 / 18 | — | Eyebrows, secondary lines, empty-state body |
| `body` | Inter 400 | 15 / 22 | — | Default reading text |
| `bodyMedium` | Inter 500 | 15 / 22 | — | Emphasised body, empty-state title |
| `label` | Inter 500 | 13 / 18 | — | Buttons, field labels, tabs, nav rows |
| `title` | Inter 500 | 17 / 24 | — | Section headers, sheet and dialog titles |
| `heading` | Inter 500 | 22 / 28 | -0.2 | Page title on phones |
| `display` | Inter 500 | 30 / 36 | -0.5 | Page title on tablets |
| `figure` | JetBrains Mono 500 | 28 / 32 | — | The key number on a stat card |
| `mono` | JetBrains Mono 400 | 12 / 16 | — | Counts, meta, section-header detail |

Tones map to palette roles: `primary` → `text`, `secondary` → `textSecondary`, `muted` → `textMuted`, `accent`, `danger`, `warning`, `onPrimary`.

**Tabular figures.** Pass `tabular` to set `fontVariant: ['tabular-nums']`. Use it for any number that updates or aligns in a column: timers, counts, dates in pickers, stats. `Meta` and the `SectionHeader` detail already set it.

**Font scaling.** `Text` sets `maxFontSizeMultiplier={1.6}` by default (callers can override). The rich-text renderer uses the same cap. Layouts must still work at 1.6x: let rows wrap, avoid fixed heights on text containers, and prefer `minHeight`.

## Spacing, shape and icons

### Spacing (4 pt grid)

| Token | `space[0]` | `[1]` | `[2]` | `[3]` | `[4]` | `[5]` | `[6]` | `[8]` | `[10]` | `[12]` | `[16]` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| dp | 0 | 4 | 8 | 12 | 16 | 20 | 24 | 32 | 40 | 48 | 64 |

Common uses: card padding `space[5]`; sheet body padding `space[6]` with `space[5]` between fields; page content starts `space[6]` below the header.

### Radii

| Token | `xs` | `sm` | `md` | `lg` | `xl` | `pill` |
| --- | --- | --- | --- | --- | --- | --- |
| dp | 4 | 6 | 10 | 14 | 18 | 999 |

`md` is for buttons, inputs, icon buttons, nav rows and toasts; `lg` for cards and the date popover; `xl` for the tablet form sheet and confirm dialog; `sm` for calendar day cells. Nested corners stay concentric: `innerRadius(outer, padding)` returns `outer - padding`, never below 4 (the segmented control does this by hand with `radius.md - 3`).

### Elevation

Cards have a hairline border in both themes. In light mode only, they add a faint shadow (colour `#0B1410`, opacity 0.05, radius 3, offset 0/1, Android elevation 1). Dark mode uses tone and hairlines only.

### Icons

Icons come from `lucide-react-native` and always use `strokeWidth={iconStroke}` (1.75).

| Token | `iconSize.sm` | `iconSize.md` | `iconSize.lg` |
| --- | --- | --- | --- |
| dp | 16 | 18 | 22 |

`sm` sits inside buttons and fields, `md` is the default for icon buttons, navigation and empty states. Course icons (`CourseIcon`) map 20 fixed names to lucide icons, default size 18, and fall back to `BookOpen`.

## Motion

| Token | Value |
| --- | --- |
| `motion.easing` | `Easing.bezier(0.22, 1, 0.36, 1)` (reanimated) |
| `motion.duration.press` | 140 ms |
| `motion.duration.fast` | 180 ms |
| `motion.duration.base` | 240 ms |
| `motion.duration.enter` | 360 ms |
| `motion.pressScale` | 0.97 |
| `motion.riseDistance` | 8 |
| `motion.stagger` | 45 ms |

- **Press.** `PressableScale` scales to 0.97 over 140 ms on press-in and back to 1 over 180 ms on release, using the shared easing. Each press restarts the timing, so it is interruptible.
- **Static surfaces.** Pass `static` to turn the scale off for large or list-like targets (tabs, segmented options, sidebar rows, the date trigger).
- **Entrances.** The Overview screen gives its main sections one staggered rise (8 dp) on first render. Sheets fade in (scrim 180 ms, panel slides down-in 260 ms); toasts enter in 220 ms and leave in 150 ms. Tab switches use a fade.
- **Reduced motion.** `PressableScale` skips the scale when `useReducedMotion()` is true. The Overview entrance, flashcard fades and the Lab player also check it. Any new animation must do the same.

## Components

All are exported from `@/components/ui` unless noted.

| Component | Use it for | Notes |
| --- | --- | --- |
| `Text` | All text | Variant, tone, `tabular`, `align`. Never use React Native `Text` directly for interface copy. |
| `PressableScale` | Any custom tappable element | Press scale and reduced-motion handling built in. Style may be a function of `{ pressed }`. |
| `Button` | Labelled actions | Variants `primary`, `secondary` (default), `ghost`, `danger`; sizes `md` (44 high) and `sm` (36 high, `hitSlop` 4). Optional lucide `icon`, `loading` (spinner, `busy` state), `block` to stretch. Disabled at 0.45 opacity. One `primary` per view. |
| `IconButton` | Icon-only actions | `label` is required. Default 40 x 40, `hitSlop` pads the target to 48. Tones `default`, `accent`, `danger`; `selected` shows the `raised` fill. |
| `Card` | Grouped content on a page | `surface` fill, hairline, `radius.lg`, padding `space[5]` (`padded={false}` to remove). |
| `SectionHeader` | Title above a group of content | `title` variant with header role; optional mono `detail` and trailing `action`. |
| `EmptyState` | Lists and panes with nothing to show | Icon tile, title, optional body and action; `compact` for tight spaces. |
| `Divider` | Hairline between rows | Optional left `inset`. |
| `CourseTab` | Leading edge of course-owned items | 3 px wide, radius 2, default height 28 or `'100%'`. |
| `Dot` | Course colour in dense places | Default 8 dp circle. |
| `Meta` | Short key-value meta ("3 open") | Mono, muted, tabular. |
| `TextField` | Text input with label | Label, `required`, `helper`, `error` (danger border and live-region message). Min height 44, multiline 96. Focus border uses `primary`. |
| `FieldLabel` | Label for custom fields | Shows "required" in muted text and an optional hint. |
| `SegmentedControl` | Choosing one of 2 to 4 short options | Radiogroup role; `accessibilityLabel` is required. |
| `FieldGroup` | Grouping related fields | Optional muted title, `space[4]` gap. |
| `DateTimeField` | Picking a date or date and time | In-app month grid (same on Android, iOS, web, and inside modal routes). `mode` `date` or `datetime`; time defaults to 23:59; optional Clear. |
| `TimeStepper` | Adjusting a time of day | Hour and step buttons, each with its own label; value is a polite live region. |
| `TabStrip` | Switching views inside a page | Underlined text tabs with optional counts; the indicator is a 2 px `accent` bar. |
| `Screen` | Every top-level page | Safe-area header with optional `eyebrow`, `subtitle`, `actions`, `back`, `leading` (e.g. a `CourseTab`) and `toolbar`. Content capped at 1480 dp and centred. Title is `display` on tablets, `heading` on phones. |
| `FormSheet` | Every create and edit route | Tablet: centred panel (max 560 dp) over the scrim. Phone: full-screen sheet. Footer has Cancel, Save and optional Delete. Asks before discarding when `dirty`. `onSave` throws to keep the sheet open. |
| `OverlayHost` | Global confirm dialog and toast | Mount once at the root. Drive it through `confirm()`, `showToast()` and `showError()` in `@/stores/overlayStore`. Dialog max width 440; toasts use the inverse surface and dismiss after 4.5 s. |
| `BrandMark` (`@/components/BrandMark`) | The Emerald logo | Emerald-cut gem, eight facets around a flat table, in fixed tones; same geometry as `assets/brand/emerald-mark.svg`. Default 22 dp, not interactive. |
| `CourseIcon` (`@/components/CourseIcon`) | A course's chosen icon | See Icons above. |

## Accessibility

- **Names.** `IconButton` requires `label`, which becomes `accessibilityLabel`. `Button` uses its `label`. `TextField` uses its label. `SegmentedControl` requires a group label. Every toggle, stepper and clear action in shared components carries a specific label ("Clear Due date", "Time later by 5 minutes").
- **Roles and state.** Buttons use `button`; `TabStrip` and the bottom bar use `tab` / `tablist`; the sidebar uses `menu` / `menuitem`; segmented options use `radio` / `radiogroup`; page, section, sheet titles use `header`; the confirm dialog uses `alert`. Selection, disabled, busy and expanded states are set through `accessibilityState`.
- **Announcements.** Field errors, toasts and the time stepper value are polite live regions.
- **Hit areas.** `touchTarget` is 44. Medium buttons, fields, the date trigger and tabs are at least 44 high. Smaller visuals extend their target with `hitSlop`: `IconButton` pads to 48, small buttons by 4, the toast action by 8, the Clear action by 6. Bottom bar items are at least 56 high.
- **Contrast.** Enforced by `tests/theme/contrast.test.ts` (see Colour). Do not put text on course colours.
- **Font scaling.** Supported up to 1.6x through `Text`. Do not disable font scaling.
- **Motion.** Respect reduced motion (see Motion).

## Layout and adaptive navigation

| Token | Value |
| --- | --- |
| `breakpoints.tablet` | 768 dp |
| `breakpoints.wide` | 1100 dp |
| `layout.sidebarWidth` | 248 dp |
| `layout.sidebarCollapsedWidth` | 72 dp |
| `layout.contentMaxWidth` | 1480 dp |
| `layout.formMaxWidth` | 560 dp |

`useLayout()` (`src/hooks/useLayout.ts`) is the only place screens should read these from. It returns:

| Field | Rule |
| --- | --- |
| `isTablet` | window width at least 768 |
| `isWide` | window width at least 1100 |
| `isLandscape` | width greater than height |
| `gutter` | 16 on phones, 24 on tablets, 32 on wide |
| `contentWidth` | width minus the sidebar (248 or 72) on tablets; full width on phones |
| `twoColumns` | `contentWidth` at least 760 |

Decide column count with `twoColumns`, not `isTablet`: a portrait tablet has the sidebar but only about 550 dp of content.

**Phones (below 768).** The tab navigator renders `BottomBar` on `chrome`: Home, Notes, Courses and Calendar, plus More, which opens `/more` for every other destination. The active item uses `accent` for its icon.

**Tablets (768 and up).** The same navigator renders `Sidebar` on the left. It shows the `BrandMark` and wordmark, a Search row, destinations in groups (an unlabelled main group, then Study, Explore and You), and Settings with the focus indicator at the bottom. Users can collapse it to 72 dp (icons only, group labels become hairline rules); the choice is saved in `sidebarCollapsed`. When the window is shorter than 880 dp, rows tighten from 38 to 34 dp so every destination fits. The active row has a `raised` fill, hairline border and `accent` icon.

In both layouts, re-selecting the active destination returns it to its root, and Android back from a destination goes to Home.

## Do and don't

Do:

- Read colours from `useTheme().colors` and sizes from the tokens.
- Use `accent` / `primary` for the one primary action, the selection and the key figure on a screen.
- Mark course ownership with `CourseTab` on the leading edge (or `Dot` where space is tight).
- Use `tabular` for numbers that change or line up.
- Separate surfaces with tone steps and hairlines.
- Write labels, group names and tabs in sentence case ("Study", "Discard changes?").
- Give every icon-only control a label and every page a header.
- Wrap custom tappables in `PressableScale` and check reduced motion in new animations.

Don't:

- Use gradients, glows or coloured shadows. The only interface shadow is the faint neutral one on light-theme cards.
- Use emoji as icons; icons come from lucide at stroke 1.75.
- Use `textTransform: 'uppercase'` or wide letter spacing on labels. The largest tracking in the system is 0.1.
- Tint backgrounds, buttons or text with course colours, or use course colours for status.
- Fill large areas with the accent or use it for decoration.
- Use semibold or heavier weights for interface text.
- Add raw hex values to components outside the documented fixed-tone exceptions.
- Hard-code breakpoints or gutters; use `useLayout()`.
