# Mobile app vs React web app

Every web page (`asynkdevang/src/pages`) compared with its Flutter screen
(`madhuram_app/lib/pages`). Both apps use the same backend.

Rules agreed for the mobile app:
- Every user can **view** every page.
- **Create / edit / delete / approve** only shows when the admin grants it in Access Control
  (admins always can).
- Attendance capture keeps the mobile app's own logic.

## In the mobile app

| Web page | Mobile |
|---|---|
| Dashboard | stats, project overview, detailed stats, plus mobile's chart, activity and attendance |
| Projects | list, search, create / edit with the site map, delete |
| BOQ Management | list, import, bulk edit, merge, installation usage, details |
| Sample Management + Preview | create / edit, duplicate, documents, bulk delete, PDF, linked records, BOQ usage |
| Purchase Requests | create / edit, duplicate, bulk delete, Excel, history |
| Vendor Comparison + Selected Vendors | create / edit, quotation file reading, Excel, approve, edit rates |
| Purchase Orders | create / edit, duplicate, price change logs, PDF, history |
| Delivery Challans | create / edit, duplicate, PO quantity limits, invoice upload, Create MIR, history |
| MIR | Lodha / Hiranandani forms and printed PDF, duplicate, history |
| ITR | form with PO / MIR / sample autofill, list filters, status update, printed PDF |
| Installations | create / edit, duplicate, bulk delete, PDF |
| Billing | Lodha / Hiranandani builders, bill sheet editor, next RA, Excel |
| Vendors | create / edit with several contacts, details, history |
| User Management, Access Control | add / edit / delete / bulk delete; page and function switches |
| Live Location, Activity History, Notifications, Search | yes |
| Attendance (admin register) | register, status, filters, leave, Excel |

## Known differences

- Attendance register exports Excel only, not PDF.
- Excel files must be `.xlsx`; old `.xls` files have to be saved as `.xlsx` first.
- Bill editor: cell and formula editing only. No insert / delete row and no formatting tools.
- A bill uploaded from Excel keeps values, formulas and merged cells, but not colours.
- Formulas the editor does not know (e.g. `VLOOKUP`) keep the value they had.
- Bills kept only inside a web browser cannot be opened on the phone.
- Rustomjee MIR cannot be saved: the server has no such format.
- ITR edit changes the reference number, project name and discipline only. (The web's Edit button
  opens an empty create form.)
- BOQ bulk edit sends one `PUT` per changed row.

## Mobile-only (kept, hidden from sidebar)
MER, Stock Overview, Product Master, Stock Transfers, Consumption, Returns, Repository,
Reports, Audit Logs, vendor price lists.
