# eMitra Service Portal — Mohit Cyber Cafe

Online service request portal for an eMitra Kendra: customers pick a service, upload documents, sign the approval, pay by UPI, track their request and chat privately with the owner (with email alerts, quick replies and a closed-hours message), book a time to visit the shop, see upcoming form last dates, add the site to their phone home screen and leave a Google review; the owner manages requests, chats, visits, services, fees, updates and last dates from a dashboard that opens only for the shop's Google account plus a PIN (stored hashed, never in the code). Hindi + English.

## Files

| Path | What it is |
|---|---|
| `index.html` | Browser demo. Runs fully in the browser with sample data (nothing is uploaded anywhere). Demo owner PIN: `123456` (demo only; the real site has no PIN in its code). |
| `apps-script/` | Live version for Google Apps Script (`Code.gs`, `Core.gs`, `Index.html`). Stores requests in a Google Sheet and documents in a private Google Drive folder. |
| `src/` | Source files the two versions are built from. |
| `build.py` | Rebuilds `index.html` and `apps-script/Index.html` from `src/`. |
| `SETUP.md` | Step-by-step (English + Hindi) to put the real portal live on the shop's Google account. |

The GitHub Pages site shows the **demo** only. Real customer documents must go through the Apps Script version (see `SETUP.md`), never this public site.
