# Exporting the visible item context

Item exports keep the global date/custom/dimension filters captured for the
visible payload and supplement them with only the effective per-item selection
returned by the server. Unapplied filter edits do not alter that snapshot:

- Bank Overview: the selected journal ID, including a non-default journal.
- Ungrouped list: its sort field and direction. Export still starts at row zero
  and is subject to the existing export row cap, not the current page offset.

Exports are blocked with a warning while that item is loading, while its board
is loading, or when there is no successful payload. A failed request invalidates
the old payload. Out-of-order item or batch responses cannot replace a newer
selection for that item; leaving/reloading a board clears pending item requests.

Selections are transient, not written to shared item configuration or personal
preferences. As before, a full dashboard refresh (including automatic refresh or
a global filter change) requests the configured/default view again. While it
loads, exports are blocked; after it completes, exports use the newly displayed
view. This does not promise persistence of the chosen journal across refreshes.

Server access checks, company scoping, invalid-journal fallback, bank history
limits, and list export limits are unchanged. CSV/XLSX exports are fresh server
reads, not a frozen copy of the screen; new source transactions can change rows
between display and download. No reconciliation is performed.

Regression layers:

- `node --test tests/runtime_export.test.cjs`: fixed source methods and mocked
  transport, including overlapping requests and error cases; not an Owl mount.
- `static/tests/export_context.test.js`: HOOT tests importing the actual Odoo
  module; also method-level, not a mounted UI.
- An isolated real-browser run must separately verify non-default populated
  bank selection and interactive list order in downloaded CSV/XLSX files.
