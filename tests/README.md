# Standalone export regressions

Run from the repository root with XlsxWriter installed:

```sh
python -m unittest discover -s tests -v
```

These synthetic tests execute selected methods extracted from the repository's
Python AST. They do not import Odoo or prove ORM permissions, routes, or browser
behavior. The workbook adapter mirrors OCB 18's worksheet-name sanitization.
They cover literal numeric precision, formula safety, bank payload shape,
deterministic list ordering, and currency/state columns in both invoice templates.

Odoo-integrated regression cases also live in
`boardkit_dashboard/tests/test_export_data.py` and
`boardkit_dashboard_account/tests/test_bank_overview.py`. Run those through the
normal isolated Odoo test workflow before release; standalone success is not a
substitute for the integrated suite.
