# Atlas design and local inspection

## Reading the interface

Three tilted orbits and a price point form the Atlas mark. The landing illustration repeats the same shape at the scale of a liquidity pool. The brighter center layers identify the active range. The price control moves the marker on the cutaway and reports whether that tick earns fees. These inputs have no link to the keeper, the pool or a transaction quote. The separate strip below reads vault inventory and a timestamped price from the local chain.

The pool is an orthographic projection of a cut torus. The outer and inner edges of each plane are sampled as quadratic curves. A plane's radius varies with its elevation, and a sine wave displaces the contour along the ring. Denser sampling near the upper and lower rims keeps their outlines smooth. The price point uses the same projection as the contours, so the marker crosses the band at the half-open interval [−200, +200). The diagram is an illustration of range eligibility. It does not model the quantity of liquidity at each tick.

The two shells and the moving highlight use CSS animation. IntersectionObserver pauses them when the illustration is outside the viewport. Pointer parallax is mouse-only. A pause control and the system's reduced-motion setting disable ambient motion. A standalone, locally served [static pool](../public/brand-pool.svg) preserves the artwork when JavaScript is disabled. The financial workspace does not load this hero component.

The senior and junior example uses whole GNOT. Five [example recoveries](../fixtures/priority.json) populate the cash-flow table. The chart computes the senior cap and junior residual from the selected recovery. The separate [parity test](../tests/priority.test.mjs) compares the examples with independent Gno expectations.

## Local typography

The web app bundles Latin fonts through pinned Fontsource packages. The license notices ship alongside the artwork.

| Face | Use | License |
| --- | --- | --- |
| Space Grotesk | Display type and wordmark | [SIL OFL](../public/brand-licenses/space-grotesk.txt) |
| Inter | Interface text | [SIL OFL](../public/brand-licenses/inter.txt) |
| IBM Plex Mono | Figures and technical labels | [SIL OFL](../public/brand-licenses/ibm-plex-mono.txt) |

## First inspection

The first Chromium captures used a separate development entry at 360, 390, 768, 1280 and 1440 CSS pixels. The market strip reports that observations are unavailable there. The first pass exposed tight headline descenders, a misplaced price marker, irregular contour spacing at the bottom rim and an awkward keyboard path into the mobile menu. The corrections increased line spacing, projected the marker onto the pool wall, adjusted sampling and moved focus into the menu on open. Closing with Escape returns focus to the trigger.

The follow-up standalone run exercised both Chromium and Firefox at 360 and 1440 pixels. Each run exercised keyboard or touch, the tick slider, the three strategy steps, and all five recovery examples. The automated WCAG A and AA rules returned no violations in these four landing checks. Automated checks alone cannot establish full accessibility conformance.

## Integrated checks

The first integrated Chromium run checked all 13 routes against a seeded local profile. It recorded an accessibility violation on the Scenario lab page at both 1440 and 390 pixels. The Portfolio link relied on color alone. The fix underlines links within paragraph text. Reviewing the mobile strip also showed how a two-line vault value pushed the pool tick out of alignment. The narrow layout now aligns each value to the top of the row. Mobile table rows were reworked to present labels alongside amounts. Mobile app and dialog screenshots now use the actual viewport to prevent fixed controls from masking unrelated content in a full-page composite.

The clean-profile Firefox run after these changes passed 67 layout checks, 29 axe scans and 35 link checks. The 67 layouts comprise five widths for 13 routes plus the landing and portfolio pages with fonts unavailable. The updated market strip shows aligned rows and actual zero balances from the unseeded profile. The empty portfolio distinguishes the disposable native bank from assets credited to the app.

The only manual-review rule from that run was text contrast over gradients and overlays. Using the WCAG relative luminance formula on the theme colors, muted text over the lightest end of the portfolio gradient measures 7.52:1, and drawer navigation over the raised surface measures 7.83:1. The landing tick scale has at least 5.07:1 against a conservative maximum background of RGB (36, 48, 62), calculated by compositing the peak blue gradient and dot mask over graphite. These checks cover the reviewed surfaces and do not constitute a formal accessibility audit.

Run `node tests/visual.mjs http://127.0.0.1:18475` against the test profile to repeat the browser-only review. The optional final argument `chromium` or `firefox` selects one engine. The runner checks routes, visible controls, responsive widths, navigation, focus, modal dismissal, motion preferences and chart controls. It also checks the UI when fonts fail, one state read fails, or JavaScript is disabled. All successful reads come from local services. It does not send a signing request. Financial writes are covered separately by the integration suite.

Each engine writes its report and PNGs under `evidence/ui`. Reports distinguish completed scans, accessibility failures, rules flagged for human review, and deliberately blocked fonts. The command exits with failure when a required assertion fails.
