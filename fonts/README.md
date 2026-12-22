Mukta 5.3.1 from [Fontsource](https://registry.npmjs.org/@fontsource/mukta/-/mukta-5.3.1.tgz). Unmodified Latin and Devanagari normal WOFF2 subsets, weights 400, 600 and 800. See LICENSE.

The portal serves a modified 400-weight subset in `mukta-devanagari-400-hi.woff2`, derived from the original 400 file under the included SIL Open Font License. It keeps the full Devanagari block available in that file, joiners, rupee sign, dotted circle and layout features. Other scripts use system fallback.

Reproduce from the repository root with FontTools 4.61.1 and Brotli 1.2.0. The verification also uses uharfbuzz 0.57.0.

```sh
python -m fontTools.subset fonts/mukta-devanagari-400-normal.woff2 --unicodes=U+0900-097F,U+200C-200D,U+20B9,U+25CC --flavor=woff2 --no-hinting --layout-features='*' --output-file=fonts/mukta-devanagari-400-hi.woff2
python tests/hindi-font.py
```
