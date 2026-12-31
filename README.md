# eMitra Service Portal — Sugam Seva

Online service request portal for an eMitra Kendra: customers pick a service, upload documents, sign the approval, pay by UPI, track their request and chat privately with the owner (with email alerts, quick replies and a closed-hours message), book a time to visit the shop, see upcoming form last dates, add the site to their phone home screen and leave a Google review; the owner manages requests, chats, visits, services, fees, updates and last dates from a dashboard that opens only for the shop's Google account plus a PIN (stored hashed, never in the code). Hindi + English.

## Building a service

In the owner dashboard, open **Services** and choose **Add service**. Open an existing service and choose **Duplicate service** to start from a copy. Copies start hidden and get a separate ID on save.

Use **Add category** on the list or in the editor. Give it a unique English name and optionally a Hindi name. The category saves immediately and can be reused. Customers see it once a visible service uses it.

Choose **Add document** for each required or optional upload, up to 20. Enter a unique English name, optionally add Hindi, and uncheck **Required** for optional uploads. Choose photo, PDF, either, or on-screen signing with a photo alternative. Older rows keep the automatic signature rule until you pick an explicit type. Drag the handle or use the arrow buttons to change order.

**Icon · Auto** suggests a picture from the English or Hindi document name. Tap it to choose a fixed icon such as Aadhaar or PAN, or select **Auto** to restore suggestions. Check the customer preview and save the service. Icons do not affect accepted files or existing applications.

Use **Customer preview** before saving. Switch the dashboard language to review the other translation. The preview uses the customer form with uploads and sending disabled. Check **Show to customers** and save to publish. Changes apply to new applications. Corrections to existing applications use the requirements saved with each request.

Run `node tests/builder.mjs` with Chrome and playwright-core installed. The `--live` option loads the published demo and customer page and intercepts test submissions locally. It does not edit the live catalogue.

A new service keeps its ID if the owner retries a save in the same editor. The owner editor checks the previous saved values before changing or deleting a service. If another tab changed it, reopen the service to review those changes.

Run `node tests/submission-speed.mjs` to measure the live customer interface. It intercepts all document uploads and final writes with a fixed 500 ms response delay. Only catalogue reads and receipt lookups without documents reach the Google backend. Results exclude real Drive writes and notifications. For controlled tests run with `--local --previous` (before background uploads), `--local` (standard Send), and `--local --early` (temporary upload, replacement, mobile change, immediate Send, cache eviction, expiry and failure). Times measure the wait after Send and exclude time already spent uploading.

## Owner controls

- **Services → Manage categories** opens the category list. Edit either language. Removing a category moves all assigned services to the fallback category, including hidden services. The fallback can be renamed. The All filter is fixed.
- **Updates → Edit homepage and help** changes the homepage heading and introduction in English and Hindi, and manages up to 15 common questions. Blank homepage fields restore the original text for that language. Remove all questions to hide the FAQ or use Restore original questions and save. The initial static heading can appear before the live information loads.
- **Updates** manages notices and last dates. If another tab changed a notice or deadline, reopen it before saving again.
- **Visits → Reschedule** offers open times and checks capacity again on save. Confirm the move with the customer separately. Rescheduling sends no customer message. Earlier visits can be expanded. A booking must be closed before manual deletion. Deleting it also removes the customer's booking receipt.
- **Settings** controls shop details, hours, the UPI account, visit availability, login and alerts. Service fees are set in Services. Chat quick replies are managed in Chats.
- **Requests** supports the existing correction, review, approval, archive and manual removal workflow. Customer signatures, payment evidence and activity records are not freely editable. Unfinished applications are never automatically deleted.

## Files

| Path | What it is |
|---|---|
| `index.html` | Public customer page built from `src/shell.html` and `src/app.js`. It shows services and prices only after verification or from a recent verified cache. |
| `owner/index.html` | Owner entry point for the installed app and browser. |
| `demo.html` | Browser demo. Runs fully in the browser with sample data (nothing is uploaded anywhere). Demo owner PIN: `123456` (demo only; the real site has no PIN in its code). |
| `apps-script/` | Live version for Google Apps Script (`Code.gs`, `Core.gs`, `Index.html`). Stores requests in a Google Sheet and documents in a private Google Drive folder. |
| `src/` | Source files the two versions are built from. |
| `build.py` | Generates the customer, owner, demo and Apps Script pages and copies the shared core into `apps-script/Core.gs`. |
| `SETUP.md` | Step-by-step (English + Hindi) to put the real portal live on the shop's Google account. |

## Local verification

Run these commands from the repository root with Python 3 and Node.js 22 or newer.

```sh
npm ci --ignore-scripts
python -B build.py
node tests/portal.test.mjs
```

For the optional Chrome test, make `playwright-core` available to Node and run `node tests/browser.mjs`. The test intercepts page requests and uses a synthetic backend. It needs no production credentials. Run `node tests/speed-browser.mjs` with the same environment for the feature downloads, storage fallback, local fonts, QR, owner bookmark and timing privacy checks. The service worker has separate simulated tests in `tests/portal.test.mjs`.

## Page speed and monitoring

The build uses the locked Terser dependency for the inline homepage script. Regression tests enforce a homepage below 40,000 bytes with gzip and below 125,000 bytes before compression. The build splits the form and tracking into separate entry points with shared document controls. After 1.8 seconds a visible homepage on 4G-class connections can preload the form at idle time. Data Saver and slower connections skip preloading. The service worker reuses an exact versioned feature URL and bypasses that shortcut on reloads and retries.

With Chrome and playwright-core available, run `node tests/live-speed.cjs > before.json` before publishing and `node tests/live-speed.cjs before.json > after.json` afterwards. Each run makes three rounds of sixteen fresh and sixteen return visits to the public site and submits no customer records. Use temporary paths outside the checkout for measurements. The script prints comparisons on stderr. The script tracks service list and form readiness, initial Google POST, redirect and end-to-end time separately. Use the same browser locale for both languages. Report twelve untouched normal homepage loads separately from twelve immediate form opens, twelve delayed opens and twelve untouched loads on a simulated slower network and CPU. Group the 48 return visits by connection speed. The overall Google sample includes all 48 fresh visits. Each run records connection setup, response wait and transfer phases for the page, the Google POST and the redirect. Null means that Chrome did not expose a separate phase. No information is entered. Compare HTML and separate catalogue bytes together and account separately for deferred diagnostics and images. Network timings vary, so use several rounds under similar conditions.


Run the build after changing the views in `src/features/`. Publish those files and `fonts/` alongside the generated pages. The static pages load tracking, approval copies, file processing and uploads, visit history, booking, payment, chat and FAQ modules on demand. Help contacts stay inline. The public page prefers locally available Latin fonts, with a single downloaded Mukta weight as fallback and browser-generated bold. English is the default. Hindi first uses a locally installed Devanagari face when available, with the compact Hindi font as a fallback. Keep previously published feature directories for open tabs. Booking and chat panel styles travel with their modules on the public site. Google redirect preparation and updating shop metadata wait for the first frames. The catalogue request itself opens the first connection. The demo and Apps Script embed them. The public build omits blocks between `// @owner-begin` and `// @owner-end`. Access control remains on the server. On the public homepage, browsers reporting Save-Data, 2G or 3G use system fonts from the first layout. Keep src/pub-snapshot.json current when publishing catalogue changes.

The public page embeds a release catalogue that can be used when Apps Script confirms its version. With no recent verified cache, a loading message replaces service cards and direct application links wait for confirmation. If verification fails, the service area offers a retry. Tracking and help remain available. Retain the matching hashed JSON for older tabs. Hidden homepages wait for visibility before refreshing. Owner login can reuse the same five-minute public cache while requesting private data separately. Owner changes still refresh through Apps Script. A static file alone never extends the five-minute cache. The owner build keeps its embedded copy. Google replies with a small unchanged marker only on an exact match, otherwise it returns the complete current public projection. Earlier clients receive the full projection. Settings saves warm a new configuration generation after the sheet flush. Browsers reuse recent public information for five minutes. The server caches the projection for up to 30 minutes. Both respect midnight in India. Owner edits invalidate the server-side projection and refresh the editing browser. Other open browsers may show older details until the next refresh. Fees and document requirements are checked again on the server. Payment destinations come from the signed request response.

Visible homepage visits with an expired or missing catalogue timestamp hint both Google hostnames for early DNS resolution unless data saving is enabled or the browser reports a slow connection. Browsers can ignore these hints.

The customer homepage loads diagnostics separately and stores a draft under `ss-timing-v1`. Up to 12 pending batches stay in local storage until acknowledged. The server remembers the last 32 random batch numbers for retry suppression. After a catalogue response, the browser can send one previous batch separately. Failed or slow queued batches have priority. The monitoring module starts during idle time after the first frames, with one retry. Pending reports and the current draft compete by urgency. Unacknowledged retries back off for 30 seconds up to 16 minutes. A small fallback queues completed calls and the available first paint when the module is unavailable or a visitor leaves early. Timing fields cover DNS, connection, wait, first byte, first paint, largest paint, catalogue and service worker use. The optional paintBins array contains four groups of six counts for English refreshed, English cached, Hindi refreshed and Hindi cached visits. Each group's lower bounds are 0, 150, 300, 1000, 3000 and 6000 ms. Counts saturate at 999. Cached means the local catalogue was reused. The monitor skips owner, demo, hash entry, Global Privacy Control and Do Not Track visits. It adds no account, page URL, document or device identifiers. Apps Script prioritizes errors and calls taking at least two seconds. The independent server sample is 5% for measured catalogue checks without an attached report and 20% for other monitored operations. The operation count includes handled errors and counts individual calls, including individual upload parts. Older builds can still include a previous report with a catalogue check. The dashboard separates slow browser waits from slow server processing at 2, 4 and 6 seconds. A best-effort standalone report is attempted on failed or four-second requests and on roughly 10% of normal exits with a catalogue request. Unacknowledged batches can be retried on later checks. Server summaries reuse the same serialized data for durable and cached storage. These are best-effort observations and may omit one-time visitors or navigations without storage. Server processing excludes Google startup and redirect time. For eligible catalogue calls the browser subtracts the measured handler duration, including reporting, from the round trip. The remainder includes startup, network, redirects, browser scheduling and response parsing. Measured catalogue replies include handler phase timings in milliseconds. The browser cannot isolate Google startup from network delay. Cache lookup timings exclude reporting.

### Customer drafts and visits

Run `node tests/customer-layout.mjs` in Chrome or add `--edge` for Edge. It uses local files and a simulated catalogue with seven exam documents to check English and Hindi, catalogue retry, tracking feedback, the signature dialog and mobile chat. The test fixture does not define the shop's actual requirements.

Tracking and submission each offer an unchecked option to save request details and the code on this device. The current request can still reopen in the same tab. Use **Forget on device** to clear it. A late receipt only joins saved requests when the sender opted in. Stay on the form until the receipt appears to copy the code.

Use **Remove** to discard a selected file or a pending correction. It does not delete previously submitted documents. Removing a file after **Upload now** invalidates that temporary upload for submission. The usual temporary cleanup still applies. Send focuses the first invalid field or missing document and shows an inline explanation.

The service list separates required and optional documents. Only required uploads count toward readiness. To send a preview, attach a screenshot or PDF or fill in at least one form field with a letter or number. A fee or message alone is insufficient. Private drafts may still be empty.

Private owner edits preserve correction selections. Leaving an application clears its unsent files. Retrying from the same open form preserves them. A booking retry uses the same attempt token for unchanged details. On returning to the visits screen in that tab, the receipt lookup can restore a successful booking even if its time is full. Clearing browser storage may prevent recovery. Unfinished applications still require manual deletion by the owner.

Owner sign-in shows account verification, PIN checking and dashboard loading in the login card. Opening a request shows progress or a retry message by its row. Run `node tests/owner-feedback.mjs` or add `--edge` to exercise these states with local simulated responses.

A new or corrected application shows **Sent to shop**. Opening it, saving a private draft or attaching a private preview does not acknowledge receipt. The owner can select **Mark documents received**, or use a combined action to confirm receipt and send a preview or request corrections. Customer progress shows only milestone dates. Payment verification, submission to the government portal and completion are separate actions.

After a successful replacement booking, an earlier uncertain attempt is checked silently when the visit page reopens. A late receipt still appears in the visit list. The browser cannot recover a receipt from a tab whose stored attempt has already been discarded.

The signing screen shows the request's published fee, including zero, above the signature pad. A rejected booking clears only the matching retry attempt. Timeouts and lost replies retain the attempt for receipt recovery.

If manual deletion stops at a missing signature, open the pending request. Check the linked signature with the owning account and check Drive Trash. If access was lost, restore access and retry. Only tick the confirmation when you have verified permanent deletion of that exact file. Retry deletion and confirm the second tap. Each missing signature needs its own confirmation. Reachable files are still moved to Trash. Unrecognized Drive errors stay pending.

For completed requests only, the daily job removes documents after 30 days. If a missing signature blocks this job, use the same file check above, then **Retry 30-day cleanup**. This keeps the completed request and its approval record. If an older pending request has no file link yet, retry once to identify the file. Unfinished applications still require manual deletion.

The booking form retains unresolved attempts in the current tab. A rejected replacement does not discard an earlier uncertain result. Saved visits load in one batch. Availability uses a short-lived cache of occupied times, and the server checks the actual rows again under lock before booking.

For local diagnostics, inspect Chrome Performance user timings beginning with `portal:` for tracking, uploads, booking, owner loading and document reads. These durations stay in the browser and exclude customer details. Applications over 1.8 million encoded characters check the service fee and document list before uploading. The final write checks again under the lock.

### Homepage and slow-visit checks

Normal returns to the exact public homepage can use the service worker's saved page for up to two minutes. A reload, owner page, query string or restarted worker checks the network. Returning to a visible homepage rechecks the catalogue if expired and applies updates without replacing the search and tracking fields. The five-minute public catalogue policy and live booking and submission checks are independent.

**Settings → Website speed → View last 7 days** shows anonymous first-paint counts by language and catalogue reuse, including counts at or above three and six seconds. It also shows slowest first byte and catalogue call statistics. Server samples include cache hits, misses, configuration reads, processing times, cumulative counts at 2, 4 and 6 seconds, and average report preparation time before the final storage write. Server samples include checks without browser timing data. The seven-day window uses Indian dates when reports arrived, not necessarily the dates of individual visits. New browser reports group a latency-independent 10% draw, slow calls and failures separately. These groups overlap. Delivery may favor slower calls, so the mixed mean is approximate. Browser samples arrive separately or, for old clients, with later public catalogue checks, can be missing when storage is unavailable or the counter is busy, and do not include visitors who opt out. Only aggregate numbers go into the summary. A locked cache snapshot exposes recent samples to the owner immediately. Each selected report is saved before acknowledgement. For new operations the displayed mean uses the independent random sample. Priority records still contribute to error counts, slow counts and maxima. Earlier records lack the separate mean. The next checkpoint discards expired daily buckets. Reading the report requires an owner session.

Run `python tests/hindi-font.py` with the font tools described in `fonts/README.md` to compare Hindi shaping against the source. The subset is checked in, so normal builds do not require those tools.

## Updating an existing deployment

Publish the three files in `apps-script/` together before publishing the static pages and `sw.js`. When deploying with clasp, create **two separate versions** with identical source. Use `ANYONE_ANONYMOUS` for the customer version and `MYSELF` for the owner version, both with `USER_DEPLOYING`. Update each existing deployment ID only with its matching version. Confirm that a signed-out request to the private owner URL redirects to Google sign-in and that the customer endpoint returns the public catalogue. Keep the same separation for rollback. The new backend still accepts older clients. A new client can show a receipt from an older backend, but duplicate prevention requires both updates. No new sheet column is required.

Verify a test request and its receipt in staging, then check owner login, alerts and cancellation. If rolling back, restore the previous static files first and keep the matching Apps Script version available. Do not revert customer data when reverting code.

## Owner review and mobile transfers

The dashboard flags unfinished applications for manual review after 60 days without recorded activity, or 90 days for signed, paid and submitted applications. Keep and Archive only organize the review list. Restore brings an item back into review if it still qualifies. These controls do not change the service status or delete files. Only an explicit, confirmed deletion removes an unfinished request. Completed requests retain their existing 30-day cleanup.

The public website prepares selected files on the device. If the application is ready, use **Send** directly to avoid the extra Drive staging request. Early upload is optional and most useful while entering details. Once required files are ready and their combined encoded size exceeds 1.8 million characters, customers can enter a mobile number and choose **Upload now**. The shop’s Apps Script saves the documents in a new private Drive folder before Send. For larger transfers or slower links it first reassembles retryable blocks. The server checks sharing, validates the service and files, reserves a number and returns an opaque ticket tied to this submission, mobile number and service. Abandoned uploads can leave gaps in request numbers. Changing files or the number invalidates reuse. The browser uses the remaining server lifetime with a 15-second safety margin. On Send, the server checks that the folder is private and has the expected files, then checks expiry, the service and the fee again under the write lock. Missing files can be sent again from the current tab using the normal transfer method. A privacy failure or an uncertain save does not trigger a blind retry. Long document lists are stored across multiple properties to accommodate Hindi filenames.

Temporary uploads expire after 30 minutes. The five-minute worker checks the exact folder and the Requests sheet under the same lock before moving any expired unsubmitted folder to Drive trash. If someone adds other files or folders, the worker leaves them in place and trashes only the files recorded for that upload. A renamed folder or incomplete file list may require manual review. Cleanup can be delayed by Google. If a request exists, only the temporary marker is removed. Unfinished applications still require manual deletion. This is separate from the completed application retention policy. Only **Send** with the final agreement creates a request. The catalogue check can start on the upload button or the final agreement and is reused for up to 15 seconds. The server still checks requirements and fee before saving.

On the live site, a successful new submission schedules an owner alert after the request is committed. The browser sends a one-time wake-up ticket without waiting for notification delivery. A Google time trigger checks pending tickets every five minutes if the browser closes. The queue stores the request ID and claim deadline in Script Properties. No document content is queued. If scheduling is unavailable, alerts run during the save as before. Existing owner preferences and rate limits still apply. Transport errors are best effort.

Apps Script reserves 16 sequential numbers at a time under the write lock. Losing unused reservations can leave gaps. Do not lower the configuration counter or restore old Script Properties over current data. A new request creates its own Drive folder, while corrections and payments still find the existing folder. Look for **Submission ms** and **Request alert ms** in Apps Script logs. The browser response includes numeric `saveMs` fields for parsing, cache restoration, Drive, Sheets (including configuration access and lock waits), alert scheduling and total processing. These exclude the browser transfer and Google redirect.

For ordinary Send, on connections reported as 4G with data saving off, up to 3.6 million encoded characters go directly to the server. For slower or unclassified connections the threshold stays at 1.8 million. Larger applications use retryable blocks of up to 1.8 million base64 characters. On fast connections a lone block left after full pairs travels with the final save. Apps Script reads two blocks per cache call and reuses the Drive folder within each invocation. The progress meter advances when Apps Script acknowledges each block. Temporary transfer data expires from the user cache after 30 minutes and can be evicted earlier. If the server reports missing parts, the client can fall back to the original single POST with a size-aware deadline. If the final response is lost while online, the browser checks for the receipt once without uploading the documents again. If still unconfirmed, retry with the same details in the same tab. This is not a persistent upload queue.

Phone alerts use a visible fallback when detail lookup fails or exceeds 3.5 seconds. Verify notification sound and repeated delivery on an installed, locked phone. Browser simulations cannot verify device sound or OS permission behavior.

Before leaving a new application with entered details or selected documents, customers can choose to stay or discard the local draft. Browser refresh and tab closing use the native unsaved-work warning where available. This does not delete a submitted application.

## Advance payment and print service

The customer pays an advance after sending documents. The owner confirms it before sending the form preview. The balance is due after signing. Settings has one percentage for the shop (50 until changed, 0 turns it off) and each service can have its own amount in rupees. The owner can change or remove the advance for one request. Requests made before this feature keep the old flow. The advance is stored in `adv` on the request, apart from the balance in `pay`.

The Services page has a Print service box. The service appears to customers after the owner saves at least one price per page (black and white, colour, photo). The server works out the total from pages and copies, and the owner can correct it. Print orders have no form or signature. They are collected at the shop.

Run `node tests/advance.mjs` with Chrome and playwright-core for both flows, with an optional folder argument for screenshots.
