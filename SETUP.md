# eMitra portal: how to put it live with Google Drive (free)

The website and its data run entirely inside your shop's Google account.
- Customer documents go into a **private Google Drive folder** called "eMitra portal data (private)". Each request gets its own folder.
- Requests are kept in a **Google Sheet** called "eMitra portal requests".
- Documents are **deleted automatically 30 days after a job is marked Completed**. The signed approval copy is kept.
- Cost: ₹0. It uses your free 15 GB Google storage.

You need these 3 files (in the `apps-script` folder): `Code.gs`, `Core.gs`, `Index.html`.

## Steps (about 10 minutes, on a computer)

1. Log in to the shop's Google account and open **script.google.com**. Click **New project**. Rename it "eMitra portal".
2. In the editor you will see a file named `Code.gs`. Delete everything in it and paste the full content of **Code.gs**. Press Ctrl+S.
   (There is no PIN in the code. You set it on the owner page in step 7.)
3. Click **+** next to "Files" → **Script**. Name it `Core`. Paste the full content of **Core.gs**. Save.
4. Click **+** → **HTML**. Name it `Index`. Paste the full content of **Index.html**. Save.
5. At the top, choose the function **setup** in the dropdown and press **Run**.
   Google asks for permission. Choose your account → **Advanced** → **Go to eMitra portal (unsafe)** → **Allow**.
   This warning appears for every private script you write yourself. It only gives the script access to your own Drive and Sheets.
6. Make **two links** (two deployments of the same project):
   - **Customer link:** **Deploy** → **New deployment** → gear icon → **Web app**. Description "Customers". Execute as: **Me**. Who has access: **Anyone**. Deploy and copy the URL.
   - **Owner link:** **Deploy** → **New deployment** → **Web app** again. Description "Owner". Execute as: **Me**. Who has access: **Only myself**. Deploy and copy the URL. Keep this one private and bookmark it on Mohit's phone and PC, signed in to the shop's Google account.
7. Open the **owner link** → **Owner**. The first time, it asks you to **create your PIN** (8 to 32 characters: letters, numbers or symbols). Once website owner login is switched on (see "Owner login on sugamseva.com" below), Mohit logs in daily at **https://sugamseva.com/#owner** instead. Then go to **Settings** and add your **UPI ID** and **phone / WhatsApp number**. Check services and fees in **Services**, and post notices in **Updates**.
8. Share the **customer link** with customers: WhatsApp status, Google Business profile, or print it as a QR code at the counter.

## Keep the admin page for Mohit only

The site already does this on its own:
- Owner tools open **only for the shop's Google account** (contactsugamseva@gmail.com), checked by Google's server on every action.
- On the website (`sugamseva.com/#owner`) owner login needs **two things**: **Sign in with Google** as the shop Gmail (any other Google account is refused, and Google checks this, not the page), and then the **PIN**. Someone who learns the PIN still can't log in without the shop's Google account, and someone with the Google account still needs the PIN. The PIN is checked on Google's server, stored only as a coded (hashed) copy, and never written in the page or the code. A **new** first PIN on the website also needs the one-time **setup code**.
- **Wrong PINs on the website:** 5 wrong tries lock website owner login for 15 minutes; 10 in 6 hours lock it for 6 hours and send an email to the shop Gmail. The private Google **owner link** (step 6) is a backup with its own separate limit, so it still works during a lock.
- The PIN is asked once, then the login **ends by itself after 15 minutes without use**.
- **5 wrong PINs** on the Google owner link block it for 15 minutes.
- Every login, wrong PIN and change is written to **Owner activity** (Owner → Settings) and to the "Owner log" tab of the Sheet.
- Changing the PIN (Settings) needs the **current PIN**, and logs out every other device that was logged in.
- While Mohit is typing a long form, the login stays alive. Unsaved form details are also kept in that browser until they are saved.

## Owner login on sugamseva.com (Google sign-in + PIN)

Google's own owner link only opens for the Google account signed in **first** in that browser. With more than one Gmail signed in it shows "Sorry, unable to open the file at present". So daily owner login is on the shop's own website, **https://sugamseva.com/#owner**: tap **Sign in with Google**, pick the shop Gmail from Google's list (other signed-in Gmails don't matter), then type the PIN. Mohit's existing PIN keeps working. The Google owner link stays as a backup.

**Switching it on (one time, about 10 minutes):**
1. Signed in as the shop Gmail, open **console.cloud.google.com** → accept the terms → **New project** "Sugam Seva website".
2. **Google Auth Platform → Get started**: app name "Sugam Seva", support email = shop Gmail, Audience **External**, contact email, agree → Create. Then **Audience → Test users → Add users** → the shop Gmail → Save (the app can stay in "Testing").
3. **Clients → Create client → Web application**. Authorized JavaScript origins: `https://sugamseva.com` and `https://www.sugamseva.com`. Copy the **Client ID** (it is public, not a secret; ignore the client secret).
4. Paste the Client ID into `googleClientId: ''` at the top of `apps-script/Code.gs`, run `python build.py`, and push to GitHub (this updates the website).
5. In the Apps Script editor, replace **Code.gs**, **Core.gs** and **Index.html** with the new files and save. Choose **checkGoogleSignIn** → **Run** → **Review permissions → Allow** (new permission: "connect to an external service", used only to check the Google sign-in). The log should say "reachable (400)" with the Client ID.
6. **Deploy → Manage deployments** → "Customers" → pencil → Version **New version** → Deploy. Then update "Owner" with the same code and **Only myself** access. The links stay the same. With clasp, create a separate owner-only version as described in README.md. Never assign a public manifest version to the private link.

**Undo:** Manage deployments → both deployments → pick the previous version → Deploy, and revert the website commit on GitHub.

## Customer privacy

- When a customer sends documents, they get a **request ID and a 6-digit code**. To see their request they need the ID, their mobile number and this code. The code is also shown to Mohit on the request page, and is included in the WhatsApp message he sends from there.
- After 8 wrong tries for one request ID, that request is locked for an hour.
- Only photos (JPG, PNG) and PDF files are accepted.
- 30 days after a job is completed, the documents, the signature picture and the filled form details are deleted. The request ID, name, mobile, dates and the approval code stay as a record.

Please do these once:
1. Turn on **2-Step Verification** for the shop's Google account: myaccount.google.com → Security → 2-Step Verification. Then nobody can open the Google account (or the owner page) without Mohit's phone.
2. Give the **owner link** and the PIN **only to Mohit**. Customers get the customer link.
3. On a shared cafe computer, don't stay signed in to the shop Google account. Press **Log out** on the owner page and sign out of Google when you're done, or use the owner link only on Mohit's own phone.
4. Look at **Owner activity** now and then. If you see something you didn't do, change the PIN (Settings) and the Google password.

## Chat with customers

- Every customer page has a **Chat with us** button. Anyone can start a private chat with Mohit: name and message are needed, the mobile number is optional.
- Mohit sees and answers chats in **Owner → Chats**. A number on the menu shows chats with new messages, and the browser tab shows it too, for example "(2)". Each chat is separate: only Mohit and that one customer can read it.
- The customer's phone keeps the chat, so they see the reply when they open the website again on the same phone. If they gave a mobile number, Mohit can also WhatsApp or call them from the chat.
- Chats are saved in a new **Chats** tab of the same private Sheet. It appears by itself the first time someone starts a chat. Chats are deleted 30 days after the last message.
- Customers are reminded not to send Aadhaar numbers, OTPs or document photos in chat. Documents still go through a service request.
- Limits against spam: 400 characters a message, 8 messages a minute per customer, 30 new chats an hour for the whole site.

### Chat extras

- **Email alert:** Mohit gets an email at the shop's Google account when a visitor starts a chat, and again if they write after 30 minutes or more. At most one email per chat every 30 minutes, and at most 20 an hour for the whole site. It is on by default; turn it off in **Owner → Settings → Chat and email alerts**. Visit bookings send the same kind of email.
  - **One-time step:** in the Apps Script editor, choose **testEmail** in the function list and press **Run**. Google asks for permission to send email as you: allow it. A test email arrives. Without this step the chat still works, but no emails are sent. **Settings → Send a test email** checks it any time.
- **Quick replies:** in a chat, tap a ready-made reply under the messages to put it in the reply box, change it if needed, then press Send. Nothing is sent by the tap alone. **Edit quick replies** changes the list (one per line, up to 20).
- **Closed hours message:** in **Owner → Settings → Shop hours**, tick the "shop closed" option and set the opening time, closing time and open days (Indian time). Outside those hours the chat tells visitors the shop is closed and when it opens next; they can still leave a message. You can write your own closed message. The shop hours also appear as the first quick reply. It is off until you turn it on.

## Visit booking, last dates, app icon and Google reviews

- **Visit booking:** customers press **Book a visit**, choose a day and a free time inside your shop hours, and give their name and mobile number. You see them in **Owner → Visits** (Today, Coming up, Earlier) and mark each one **Came**, **Did not come** or **Cancel**; **Undo** puts it back. Each booking has WhatsApp and Call buttons; WhatsApp opens with a ready confirmation message for you to send. Turn it on in **Owner → Settings → Visit booking** and choose how long each visit is, how many people at one time and how many days ahead. It uses the days and times in **Shop hours**. One mobile number can hold 2 upcoming visits. Bookings are saved in a new **Visits** tab of the private Sheet, which appears by itself, and are deleted 30 days after the visit date. You get an email for each booking (see Email alert).
- **Last dates:** in **Owner → Updates**, add a form's last date (for example a scholarship form) and, if you want, link it to a service. The home page shows it with a countdown and an **Apply now** button until the date passes; dates 3 days away or less are shown in red. Up to 30 dates.
- **Phone app icon:** customers see **Add to phone** on the home page with simple steps for Android and iPhone, so the website opens from their home screen in one tap. On the browser demo it installs like an app with its own icon. On the Google Apps Script site it adds a home-screen shortcut to the website link.
- **Google review request:** paste your Google review link in **Owner → Settings → Google reviews** (Google Maps or Google Business Profile → "Ask for reviews" or "Share review form"). When a job is marked completed, the customer sees a **Rate us on Google** button, the WhatsApp message to the customer includes the link, and it is added to your chat quick replies. Leave it empty to hide all of these.

## Online payment with Razorpay (optional)

Customers pay by UPI, card, net banking or wallet, and the payment is confirmed by itself. The UPI QR and cash keep working.

1. Publish the current `Code.gs`, `Core.gs` and `Index.html` to both deployments first (new version of each; keep the owner link on "Only myself").
2. In the Razorpay dashboard, create API keys (Key ID and Key Secret). Test keys start with `rzp_test_`, real ones with `rzp_live_`.
3. Open the owner app > Settings > Online payment (Razorpay), enter both, tick "Let customers pay online" and press Save online payment. The keys are checked with Razorpay before they are saved.

Never put the Key Secret in this repository, a chat or an email. It is kept in the Apps Script project's Script Properties and never shown again. If it leaks, make a new key in the Razorpay dashboard and save it here.

- With test keys, customers see a "Test mode" note and a test payment never counts as received. Switch to live keys, or untick online payment, as soon as the trial ends.
- The server asks Razorpay for the result, so a browser cannot fake a payment. If the customer closes the page too early, a check every 15 minutes (`razorpayCheck` trigger, made when the keys are saved) still finds the payment. No Razorpay webhook is needed.
- If a request is paid twice (for example cash and online), the owner gets an alert. Refunds are made in the Razorpay dashboard; the portal does not record them.

## Later

- **When I send you an updated file:** paste it over the old one, then **Deploy → Manage deployments → pencil icon → Version: New version → Deploy**. The link stays the same.
- **Do not share** the "eMitra portal data (private)" folder or the Sheet with anyone, and never set them to "Anyone with the link".
- **Forgot your PIN?** In the Apps Script editor choose **resetOwnerPin** and press **Run**. It removes the PIN, logs out every device and shows a new one-time **setup code** in the Execution log. Open `https://sugamseva.com/#owner`, sign in with Google, enter the setup code and choose a new PIN (8 to 32 characters).
- **Why it is safe:** the owner tools work only for the shop's own Google account. Even someone who knows the PIN cannot log in from another account. The PIN itself is never written in the code, the Sheet or the web page. Only a coded (hashed) copy is kept in Script Properties.
- 5 wrong PIN tries lock owner login for 15 minutes.
- PDFs up to 1.5 MB are accepted. Photos are made smaller automatically.
- The page cannot be shown inside another website (safety against click-jacking). If you later want to put it inside your own website on purpose, tell me and I'll change one line in Code.gs.
- If a customer's payment does not reach your account, open the request and press **Payment not received**. The customer sees a message and can pay again.
- Google shows a small line at the top: "This application was created by a Google Apps Script user". That is normal. It can go away later if you connect your own domain.

---

# Hindi / हिंदी

वेबसाइट और सारा डेटा आपकी दुकान के Google खाते में ही रहेगा।
- ग्राहकों के दस्तावेज़ Google Drive के **निजी फ़ोल्डर** "eMitra portal data (private)" में जाएँगे। हर आवेदन का अलग फ़ोल्डर बनेगा।
- आवेदनों की सूची **Google Sheet** "eMitra portal requests" में रहेगी।
- काम **पूरा** मार्क करने के **30 दिन बाद दस्तावेज़ अपने आप हट जाएँगे**। साइन की हुई स्वीकृति कॉपी रहेगी।
- खर्च: ₹0।

## स्टेप्स (कंप्यूटर पर, लगभग 10 मिनट)

1. दुकान के Google खाते से **script.google.com** खोलें → **New project** → नाम "eMitra portal" रखें।
2. `Code.gs` में सब मिटाकर **Code.gs** फ़ाइल पूरी पेस्ट करें। Ctrl+S दबाएँ। (कोड में कोई PIN नहीं है, वह स्टेप 7 में बनेगा।)
3. Files के पास **+** → **Script** → नाम `Core` → **Core.gs** पेस्ट करें → सेव।
4. **+** → **HTML** → नाम `Index` → **Index.html** पेस्ट करें → सेव।
5. ऊपर फ़ंक्शन **setup** चुनें → **Run**। अनुमति माँगे तो: खाता चुनें → **Advanced** → **Go to eMitra portal (unsafe)** → **Allow**। यह चेतावनी हर निजी स्क्रिप्ट में आती है।
6. **दो लिंक** बनाएँ:
   - **ग्राहक लिंक:** **Deploy** → **New deployment** → **Web app** → Execute as: **Me**, Who has access: **Anyone** → Deploy।
   - **संचालक लिंक:** फिर से **New deployment** → **Web app** → Execute as: **Me**, Who has access: **Only myself** → Deploy। यह लिंक किसी को न दें, दुकान के Google खाते वाले फ़ोन/PC में बुकमार्क करें।
7. **संचालक लिंक** खोलें → **संचालक**। पहली बार अपना **PIN बनाएँ** (8 से 32 अक्षर: अक्षर, अंक या चिह्न)। वेबसाइट लॉगिन चालू होने के बाद रोज़ का लॉगिन **https://sugamseva.com/#owner** से करें। फिर **सेटिंग्स** में **UPI ID** और **फ़ोन नंबर** डालें, **सेवाएँ** में शुल्क जाँचें, **सूचनाएँ** में नोटिस डालें।
8. **ग्राहक लिंक** ग्राहकों को भेजें: WhatsApp, Google Business, या काउंटर पर QR छापकर।

**सुरक्षा (केवल मोहित के लिए):** संचालक पेज केवल दुकान के Google खाते से खुलता है, 15 मिनट इस्तेमाल न हो तो अपने आप लॉग आउट हो जाता है, 5 गलत PIN पर 15 मिनट बंद हो जाता है, और हर लॉगिन/बदलाव **सेटिंग्स → संचालक गतिविधि** में दिखता है। कृपया दुकान के Google खाते पर **2-Step Verification** चालू करें (myaccount.google.com → Security)। संचालक लिंक और PIN केवल मोहित को दें। साझा कंप्यूटर पर काम के बाद **लॉग आउट** करें और Google से साइन आउट करें। PIN बदलने के लिए मौजूदा PIN चाहिए, और बदलते ही बाकी सभी डिवाइस से लॉग आउट हो जाता है।

**ग्राहक की गोपनीयता:** दस्तावेज़ भेजने पर ग्राहक को **आवेदन संख्या और 6 अंकों का कोड** मिलता है। आवेदन देखने के लिए संख्या, मोबाइल नंबर और कोड तीनों चाहिए। कोड मोहित को आवेदन पेज पर दिखता है और वहाँ से भेजे WhatsApp संदेश में भी जाता है। एक आवेदन पर 8 बार गलत कोशिश होने पर वह एक घंटे के लिए बंद हो जाता है। केवल फोटो (JPG, PNG) और PDF स्वीकार होते हैं। काम पूरा होने के 30 दिन बाद दस्तावेज़, साइन की फोटो और फॉर्म की जानकारी हट जाती है। भुगतान खाते में न आए तो आवेदन खोलकर **भुगतान नहीं मिला** दबाएँ। ग्राहक को संदेश दिखेगा और वह फिर से भुगतान कर सकेगा।

**ग्राहकों से चैट:** हर ग्राहक पेज पर **हमसे चैट करें** बटन है। कोई भी मोहित से निजी चैट शुरू कर सकता है (नाम और संदेश ज़रूरी, मोबाइल नंबर वैकल्पिक)। मोहित **संचालक → चैट** में जवाब देते हैं; नए संदेशों की गिनती मेनू और ब्राउज़र टैब पर दिखती है। हर चैट केवल मोहित और वही ग्राहक देख सकते हैं। चैट उसी Sheet के **Chats** टैब में रहती है (पहली चैट पर अपने आप बनता है) और आखिरी संदेश के 30 दिन बाद हट जाती है। ग्राहकों को याद दिलाया जाता है कि चैट में आधार नंबर, OTP या दस्तावेज़ की फोटो न भेजें।

**चैट की नई सुविधाएँ:** (1) **ईमेल अलर्ट:** कोई चैट शुरू करे, या 30 मिनट बाद फिर लिखे, तो दुकान के Google खाते में ईमेल आता है। इसे चालू करने के लिए Apps Script editor में **testEmail** चुनकर एक बार **Run** दबाएँ और ईमेल भेजने की अनुमति दें। **संचालक → सेटिंग्स → चैट और ईमेल अलर्ट** में इसे बंद कर सकते हैं। (2) **तुरंत जवाब:** चैट में तैयार जवाब दबाएँ, वह जवाब के बॉक्स में आ जाएगा; बदलकर भेजें दबाएँ। **तुरंत जवाब बदलें** से सूची बदलें। (3) **दुकान बंद का संदेश:** सेटिंग्स → दुकान का समय में दुकान का समय और दिन चुनें। समय के बाहर चैट में दिखेगा कि दुकान बंद है और कब खुलेगी; लोग फिर भी संदेश छोड़ सकते हैं।

**विज़िट बुकिंग, आखिरी तारीखें, ऐप आइकन और Google रिव्यू:** (1) **विज़िट बुकिंग:** ग्राहक **विज़िट बुक करें** दबाकर दुकान के समय में खाली समय चुनते हैं। आप **संचालक → विज़िट** में देखकर **आ गए**, **नहीं आए** या **रद्द** चुनें। **सेटिंग्स → विज़िट बुकिंग** में चालू करें; यह **दुकान का समय** वाले दिन और समय इस्तेमाल करता है। बुकिंग Sheet के नए **Visits** टैब में अपने आप सेव होती हैं और विज़िट के 30 दिन बाद हट जाती हैं। (2) **आखिरी तारीखें:** **संचालक → सूचनाएँ** में किसी फॉर्म की आखिरी तारीख जोड़ें; होम पेज पर उलटी गिनती और **अभी आवेदन करें** बटन दिखेगा। (3) **ऐप आइकन:** ग्राहक होम पेज पर **फ़ोन में जोड़ें** दबाकर वेबसाइट को फ़ोन की होम स्क्रीन पर जोड़ सकते हैं। (4) **Google रिव्यू:** **सेटिंग्स → Google रिव्यू** में अपना रिव्यू लिंक डालें। काम पूरा होने पर ग्राहक को **Google पर रेटिंग दें** बटन दिखेगा।

**ध्यान दें:** "eMitra portal data (private)" फ़ोल्डर और Sheet किसी के साथ शेयर न करें। **PIN भूल गए?** Apps Script में **resetOwnerPin** चुनकर **Run** दबाएँ, Execution log में नया सेटअप कोड मिलेगा। फिर `sugamseva.com/#owner` पर Google से साइन इन करके कोड डालें और नया PIN बनाएँ।

**संचालक लॉगिन:** रोज़ का लॉगिन वेबसाइट पर `https://sugamseva.com/#owner` से करें: पहले दुकान के Google खाते (contactsugamseva@gmail.com) से साइन इन, फिर PIN। कोई दूसरा Google खाता काम नहीं करेगा, और केवल PIN जानने से भी कोई लॉगिन नहीं कर सकता। 5 बार गलत PIN पर 15 मिनट, और 6 घंटे में 10 बार गलत पर 6 घंटे के लिए लॉगिन बंद होता है और दुकान के Gmail पर ईमेल आता है। Google वाला संचालक लिंक केवल बैकअप है ("Sorry, unable to open the file" दिखे तो उसका कारण ब्राउज़र में कई Gmail होना है)।
