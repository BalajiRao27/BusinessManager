# BusinessManager — development build

Online-only Android WebView client and Python 3.12 server. The database is on the server, not on the phone. Use synthetic records until production controls and live integrations are verified.

## Start here on your personal Windows laptop

1. Extract the whole ZIP into a writable local folder. This source package has no customer records, trial accounts or signing keys. It is not an installable app.
2. Install Python 3.12 with PATH enabled. Open PowerShell in the folder containing this README. Run `python -m unittest -v`, then double-click `Trial.cmd` and visit http://127.0.0.1:8753/ to create a fresh test account.
3. For Android, install Android Studio with SDK 36, platform tools, an API 35+ emulator, JDK 17 and Gradle 8.13. Set JAVA_HOME and ANDROID_HOME and put Gradle and platform-tools on PATH. Start one emulator, then double-click `CheckAndroid.cmd`. The automated server stops after the test; follow Android development below for interactive use.
4. Before using real data or paying for hosting, complete the release checklist below. The display name is BusinessManager. The provisional Android ID `app.aibusinessmanager.ledger` is separate from the display name. Confirm it is unique and appropriate before the first Play upload.

### Suggested hosting and distribution

For a small staging pilot, [Render Web Services](https://render.com/docs/web-services) supplies an HTTPS `onrender.com` address without buying a domain. For SQLite use a single paid instance with a [persistent disk](https://render.com/docs/disks), not the default ephemeral filesystem. The current server binds only to loopback and stores SQLite beside the source; it is **not** a Render deployment. First add a production HTTP adapter listening on the platform port, move the database to the mounted disk, and test backup restoration. Use the same HTTPS origin for server APP_ORIGIN and Android appOrigin. Do not expose either local preview or seed a hosted database with trial data.

Register through [Google Play Console](https://play.google.com/apps/publish/signup), complete identity and device verification, and use internal testing with a signed Android App Bundle before wider distribution. For a new personal account, see Google's [closed testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465). Use only your personal machine and approved accounts for release credentials. Keep an offline backup of the upload key and never include it in the project archive.

## Local preview

On Windows, double-click `Launch.cmd`, leave the console open and visit http://127.0.0.1:8752/ in your browser. This uses the same database as the default server, but avoids port 8751. Android debug builds still use 8751.

In PowerShell in this directory:

```powershell
python -m unittest -v
python server.py
```

Open http://127.0.0.1:8751/ (not localhost), create an account and enter a sale. Keep the process running. Stop it with Ctrl+C. All accounts and records persist in `business.sqlite`. Dates use India Standard Time. Amounts are INR. Monthly sales less recorded expenses is not a cash-flow statement. Invoices are simple receipts, not GST tax invoices. Reminders appear in-app; sending WhatsApp messages requires user action.

## Using the workspace

On phones, switch screens with the bottom navigation. On larger desktops use the sidebar. Home shows sales less expenses for the current calendar month, outstanding invoices across all months and seven calendar days of sales including today (IST). Payments reduce the outstanding amount but are not counted as new sales. In Ledger, combine name search with the entry type filter. Choose Invoice to open the printable receipt, or Record payment to collect a balance.

## Business tools

Home displays the active workspace plan. Pro highlights the 30-day forecast, upcoming scheduled expenses and report exports. Business highlights inventory, shop comparison and the forecast; reports and schedules remain under Business tools. Switching a trial plan returns to the personal Main shop dashboard, without resetting the ledger or extending the trial. A team workspace uses its owner's access level.

Choose **Home > Business tools**. While the dashboard is visible and idle it checks for changes every 30 seconds. The daily summary uses IST and separates collections (including payments against earlier invoices) from sales. This is an in-app briefing, not background push delivery.

- **Customers:** review sales, payments and overdue invoices grouped by phone or, when missing, name. Check shared identifiers manually.
- **30-day forecast:** sums unpaid amounts due tomorrow through day 30 and subtracts scheduled expenses for that window. It excludes amounts already due, opening bank balance, new sales and unplanned costs.
- **Monthly reports:** select a month, download an Excel workbook, or use Print / Save PDF. Recorded profit = sales less included GST less recorded expenses. Purchases, costs and other taxes must be recorded separately as appropriate.
- **Monthly GST (Business):** choose a shop on Home, open Monthly GST and select a month. Download GST PDF saves a one-page image-based summary; Print with invoices includes the sales register. The report groups all seller GSTINs in that shop and uses each sale's invoice date and recorded tax split, including unpaid invoices. Sales without a GST rate are flagged and excluded, not assumed exempt. Receipts and expenses do not add output GST. This is not a return or net tax payable calculation; it does not account for input tax credits.
- **Recurring expenses:** the owner can schedule a fixed monthly expense from today onwards. Each ledger refresh posts missing due dates once, using the last day of a shorter month. No money is transferred. Stop a schedule to prevent further entries. A plan lapse pauses posting; reactivation catches up unpaid schedule dates.
- **Stock room:** Business owners create products and restock. On a sale choose one item, quantity and the total invoice amount. The server deducts units only when the sale saves. No automatic expense or inventory valuation is inferred.
- **Shops:** the owner can add shops on Business. Existing records stay in Main shop. Switch on Home, or compare totals under Shops. All team members share access across shops. AI reports cover personal shops together.

**New entry:** choose Voice entry for English, Hindi, Telugu or Tamil. Use the example structure with numeric amounts; actual speech availability depends on the device's recognizer. For expenses, Scan expense bill extracts an explicitly labelled total from pasted text, Android ML Kit Latin script OCR, or a browser with TextDetector. Always verify the extracted figures. No photo upload is required.

**GST:** Business supports one inclusive rate per sale. Supply the invoice total including GST, seller GSTIN, addresses, HSN/SAC and place of supply. Tax is rounded to paise, split across CGST/SGST or shown as IGST. This is a printable tax breakdown, not a verified GST compliance, filing or e-invoicing service. Confirm applicable rates and invoice requirements with an accountant before commercial use.

## Owner payment review

The Match a payment shortcut appears for eligible owners with unpaid invoices. WhatsApp schedule appears when there are messages to review. Grow and How it works are under Home > Business tools.

Pro and Business: open Home > Match a payment. A supported example is `Received ₹10,000 from Ravi Kumar`, optionally followed by `919876543210 UTR 123456789012`. A ten-digit Indian phone is matched with country code 91. The alert is parsed on the device; only a single matching name, matching phone when available and sufficient open balance yields a suggestion. Otherwise choose manually. Verify the actual incoming credit, amount, customer and reference in the bank or payment app before approving. A notification is not proof of settlement. The owner's approval posts one payment to one invoice. A previously approved reference cannot be posted again in that workspace. Manual ledger entries without references cannot be automatically deduplicated. Do not record the same payment both ways.

On Android, Account > Manage payment alerts is optional. Android's notification access is broad: review the system disclosure before granting it on a personal device. The app filters for selected PhonePe, Paytm and Google Pay package names, looks for the supported incoming wording in title or text, and offers a generic tap-to-review notification. Payer text is held in memory for up to 15 minutes, not stored in the ledger as raw text. Device restart, app termination, unsupported formats, other languages, masked notifications or missing fields can require manual matching. No SMS, contact list or bank login is needed. Turn off in Account and revoke Notification access in Android settings. Validate provider packages, disclosures, release policies and actual devices before distribution.

## WhatsApp Business setup

Only a Business owner may enable messaging at sale creation. Check consent for that invoice only after the customer agrees. The number must include the country code. A single reminder is scheduled three calendar days before the due date (or today if closer), using the remaining balance at submission. Full settlement cancels an unsent reminder and schedules a paid invoice in text form, not a PDF. A message already handed to the provider cannot be recalled. Use Stop WhatsApp for this number to cancel pending messages across that owner's invoices. Process incoming opt-out requests promptly; automatic inbound message handling is not configured.

Home > WhatsApp schedule shows previews or submission statuses. Demo and unconfigured consents remain preview-only even after live setup. Live operation currently supports **one sending business per server**. Use an always-running production HTTPS backend; do not expose the development HTTP server directly. Set these in the server environment only:

- `APP_ORIGIN`: the HTTPS application origin; `WA_OWNER`: lowercase registered owner email.
- `WA_PHONE_ID`: Meta sending phone number ID; `WA_TOKEN`: server-side WhatsApp Cloud API access token; `WA_GRAPH_VERSION`: a currently supported Graph API version including `v`.
- `WA_LIVE=yes`: enable only after consent handling, template approval and staging verification. Never put the token in Android, JavaScript or source control.

Register the following utility templates in `en_US` with positional body parameters matching the preview wording:

```text
ledger_reminder
Hello {{1}}, {{2}} · Invoice #{{3}} has a balance of {{4}} due on {{5}}. Thank you!

ledger_receipt
Hello {{1}}, {{2}} · Invoice #{{3}} dated {{4}}. {{5}}. Total {{6}}. Paid {{7}}. Balance ₹0.00. Thank you!
```

The server checks the queue approximately every 30 seconds using India time. Meta charges may apply. Accepted means API acceptance only, not delivery. Check uncertain submissions in Meta before manually resending. No automatic retries after an uncertain result. Use delivery webhooks, verified sender onboarding and per-business credentials before operating a shared production service.

## Local subscription demo and AI

Run `Trial.cmd` or `python server.py --trial` and open http://127.0.0.1:8753/. Register a fictional account, then choose Account > Upgrade subscription > Try Pro or Try Business. Both share one 14-day period. The demo uses `trial.sqlite` and a separate cookie. No Play purchases, charges, renewals or changes to the regular ledger occur. Never expose the demo publicly.

On a personal development machine, install Ollama, start it and select a local model suitable for your hardware. Example PowerShell session with a small model:

```powershell
ollama pull llama3.2:3b
$env:LOCAL_MODEL='llama3.2:3b'
python verify_local.py ai
python server.py --trial
```

Check that the live reply reports INR 500. Stop any existing trial process before restarting with the model variable set. Test Home > Business tools > Grow > Compare months or Draft promotion > Ask assistant. The model runs on the Python server's machine, not on the Android phone. Use local models only, not remote providers.

## Browser regression tests

Run `node browser_tests.cjs` with Node 22, Python 3.12 and the Playwright package and browser binaries installed. The default engine is Chromium; set `$env:TEST_BROWSER='firefox'` or `$env:TEST_BROWSER='webkit'` for the other engines. Each run creates a separate temporary SQLite database and loopback server, not your preview ledger. Business membership is seeded for testing; voice input uses a supplied transcript. These checks do not transact with Google Play, send messages or require a live AI model.

The plan matrix checks Free, Pro and Business with the same sale and partial payment. The suite uses a simulated model response, pasted receipt text and payment alerts, and a preview WhatsApp queue. It checks the downloaded workbook totals and print layout; Chromium also renders a PDF. Device speech, photo OCR, notification capture, native printing and live service delivery require separate integration checks.

## Razorpay web checkout sandbox (no Play account needed)

This is a separate browser-only integration test, not a live merchant connection. It cannot collect money or activate a production plan. In the Razorpay Dashboard enable Test Mode and create monthly subscription plans for Pro (INR 299) and Business (INR 799), interval 1. Confirm Subscriptions is available for your account. On your personal laptop supply `RZP_TEST_KEY_ID` (must start with `rzp_test_`), `RZP_TEST_KEY_SECRET`, `RZP_TEST_PRO_PLAN` and `RZP_TEST_BUSINESS_PLAN` through private process environment variables. Never paste secrets into chat, source files, Android or screenshots.

Run `python server.py --razorpay-test` and visit http://127.0.0.1:8754/ . Register with fictional data. Choose Compare plans, test one plan, open the checkout link, complete the provider's test flow and return to Check test payment. The server verifies the linked subscription, paid count and cycle expiry. Reopening a pending checkout reuses the same subscription. Use separate accounts for the two plans. This mode uses its own cookie and `razor-test.sqlite`; no changes to trial or Play access. Manage test cancellation in the Razorpay dashboard and check status again before deleting test accounts.

Live web billing is not enabled. Before launch, implement a production HTTPS backend with verified webhooks, duplicate-event handling, reconciliation, cancellation and refund handling, and independent entitlement tracking for web and Play purchases. Keep external checkout out of Play builds unless approved under applicable Google Play programs. Live settlements are controlled by the merchant's verified Razorpay account, not by this test server.

## Android development

For an isolated automated check after setting up the prerequisites below, start one clean emulator and run `python verify_local.py android`. This builds the debug app and instrumentation tests, temporarily routes device port 8751 to a disposable database server and removes the route on completion. Use an emulator without a pre-existing port mapping. To run the APK interactively afterwards, follow the manual instructions below.

Install a licensed SDK with platform 36, platform tools, an API 35+ emulator, JDK 17 and Gradle 8.13. Set ANDROID_HOME and JAVA_HOME. Start one emulator and the local backend, then in another PowerShell:

```powershell
gradle wrapper --gradle-version 8.13
adb reverse tcp:8751 tcp:8751
.\gradlew.bat :app:assembleDebug :app:connectedDebugAndroidTest
```

Open the project root in Android Studio and run `app`. The debug APK needs the reverse port connection. Run instrumentation against a disposable development database; it creates a synthetic account. It simulates the speech transcript, not the microphone. The GitHub Actions workflow runs on push or manual dispatch if you choose to host this project in a private repository. It builds a debug APK only.

## Integration and release checklist

- Confirm the brand and permanent application ID **before** creating the Play listing. Configure icons, support contact, terms, privacy and a public account deletion URL.
- The included standard-library HTTP server is for development. Before live use, move request handling to a production server with HTTPS, request limits, rate limiting, email verification, password recovery, secure backups and monitored persistent storage. Do not expose the project directory. Set `APP_ORIGIN` to the exact HTTPS origin without a trailing slash. Never invite accounts based solely on an unverified email.
- For AI, run Ollama on the backend host at loopback port 11434 with an installed model and set `LOCAL_MODEL` to that model name before starting Python. The assistant uses the signed-in user's personal ledger aggregates and question. Test availability, latency and output accuracy. Without a model, only the basic marketing template works.
- In Play Console create subscriptions and monthly base plans. Link to RevenueCat, map products to `pro` and `business` entitlements, and add packages to a current offering. Supply `RC_SECRET` only in the backend environment (RevenueCat v1 subscriber API). Set `ALLOW_TEST_PURCHASES=1` only on an isolated staging server for license testers. The app refreshes access on purchase, restore or manual refresh. Add verified lifecycle webhooks and reconciliation for renewals, refunds, grace periods and cancellations before release.
- Configure `appOrigin` and `revenueCatKey` (public Google SDK key only) in your user Gradle properties. Use Android Studio's Generate Signed Bundle option with a protected upload key. Never commit secrets. Release builds require HTTPS.
- Validate on Play internal testing: sign-in across devices, invitation and revocation, real voice entry, print/PDF, WhatsApp handoff, network interruptions, billing purchase/restore/renewal/cancellation, AI, data deletion and accessibility. Complete Play policy and Data safety declarations before applying for production access.
