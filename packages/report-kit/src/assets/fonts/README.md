# Required font files

`report-kit` registers these with `@react-pdf/renderer`'s `Font.register` at
boot (see `../chrome/theme.ts`). They must be present here before
`renderReport()` is called — the module throws a clear error naming the
missing file rather than silently falling back to PDF standard-14 Helvetica.

**Why this matters, concretely:** PDF standard-14 Helvetica does not contain
U+20B9 (₹). The frontend's own `POPdf.tsx` renders `₹` under
`fontFamily: 'Helvetica'` with no font registered anywhere in that repo — the
real, currently-shipping Purchase Order PDFs have a broken rupee glyph on the
advance-payment line. Every report this package generates is currency-heavy,
so this is not optional.

## Setup

```bash
./scripts/build-report-fonts.sh        # from the repo root
bun run scripts/verify-report-fonts.ts # confirms all 4 are present and static
```

This downloads Noto Sans / Noto Sans Devanagari (Apache License 2.0 — safe to
bundle) and produces:

| File |
|---|
| `NotoSans-Regular.ttf` |
| `NotoSans-Bold.ttf` |
| `NotoSans-Italic.ttf` |
| `NotoSansDevanagari-Regular.ttf` |

Devanagari coverage is required because party/vendor/product names in the ERP
data may contain Devanagari text, and `@react-pdf` does not do per-glyph font
fallback — `chrome/theme.ts`'s cell renderer switches `fontFamily` explicitly
based on a `/[ऀ-ॿ]/` test, but only if `NotoSansDevanagari` is
actually registered.

## Why a build script instead of a direct download — a real gotcha, verified

Google Fonts' current distribution of these families is **variable-axis
only** (one file with a `wght` 100–900 axis, plus a separate Italic variable
file) — there is no static per-weight TTF hosted anywhere reliable anymore.

This matters because `@react-pdf/renderer`'s `Font.register` has no option to
select a variation-axis position — it just takes a file path. Registering the
*same* variable-font file twice, once at `fontWeight: 400` and once at
`fontWeight: 700`, does **not** produce two distinct weights: both
registrations resolve to the file's default instance, and bold text silently
renders as regular weight with no error. This was confirmed empirically
(`pdffonts` on the output PDF showed only one embedded subset for both
registrations) before writing `build-report-fonts.sh`.

The fix is `fonttools varLib.instancer --static`, which genuinely pins the
axis and re-saves distinct static glyph outlines — after the fix, `pdffonts`
shows 4 separate embedded subsets. `build-report-fonts.sh` runs this via
`uvx --from fonttools fonttools varLib.instancer`, so it needs
[`uv`](https://docs.astral.sh/uv/) installed but no persistent Python
environment for this one-off asset build.

`verify-report-fonts.ts` checks for a leftover `fvar` table as a guard against
someone "simplifying" this back to a plain download — a variable font passing
a naive existence check would pass CI and then silently ship the same bug.

**Never** `Font.register({ src: 'https://...' })` a remote URL — report
generation must not depend on outbound internet access from wherever this
service is deployed.
