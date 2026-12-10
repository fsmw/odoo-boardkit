Install this module (it auto-installs when Boardkit Dashboard and Invoicing are
both installed).

As a Dashboard Manager, open _All Dashboards > Boards_, click _From template_,
and choose **Invoicing Overview**. Optionally rename the board in the wizard.

The board opens with the date filter on _This Month_. Outstanding AR and
Overdue tiles ignore that filter so they always show open balances. Use the
toggle filters (Posted, Customer Invoices, Vendor Bills, Overdue) to narrow
the other cards.

The recent invoices list keeps amounts in their original currency and includes
all invoice states. The templates expose Currency and State alongside the amounts;
Payment Status is not a substitute for invoice State. Do not sum different
currencies or reconcile this unfiltered list directly to posted-only indicators.
Template changes affect newly created boards; existing boards require a separate,
reviewed configuration change.

The Bank Overview export contains the selected visible journal's current summary
and up to ten recent visible transactions, not a full bank statement or an export
filtered by the dashboard's date range. Balance and transaction Amount have
separate columns, each row identifies its currency, and Scope describes these
limits. Exporting does not reconcile any transaction. If no journal is accessible,
the export contains an informational row, not an invented zero balance.

Paid indicators use invoice payment states; they are not evidence of an external
bank receipt or a report by payment date.

When installed with demo data, a published board is created from this template and placed first (sequence `-1`) under the related app menu.
