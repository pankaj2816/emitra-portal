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
7. Open the **owner link** → **Owner**. The first time, it asks you to **create your PIN** (6 to 10 digits). Then go to **Settings** and add your **UPI ID** and **phone / WhatsApp number**. Check services and fees in **Services**, and post notices in **Updates**.
8. Share the **customer link** with customers: WhatsApp status, Google Business profile, or print it as a QR code at the counter.

## Keep the admin page for Mohit only

The site already does this on its own:
- Owner tools open **only for the shop's Google account**, checked by Google's server on every action.
- The PIN is asked once, then the login **ends by itself after 15 minutes without use**.
- **5 wrong PINs** block owner login for 15 minutes.
- Every login, wrong PIN and change is written to **Owner activity** (Owner → Settings) and to the "Owner log" tab of the Sheet.
- Changing the PIN (Settings) needs the **current PIN**, and logs out every other device that was logged in.
- While Mohit is typing a long form, the login stays alive. Unsaved form details are also kept in that browser until they are saved.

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

- **Email alert:** Mohit gets an email at the shop's Google account when a visitor starts a chat, and again if they write after 30 minutes or more. At most one email per chat every 30 minutes, and at most 20 an hour for the whole site. It is on by default; turn it off in **Owner → Settings → Chat**.
  - **One-time step:** in the Apps Script editor, choose **testEmail** in the function list and press **Run**. Google asks for permission to send email as you: allow it. A test email arrives. Without this step the chat still works, but no emails are sent. **Settings → Send a test email** checks it any time.
- **Quick replies:** in a chat, tap a ready-made reply under the messages to put it in the reply box, change it if needed, then press Send. Nothing is sent by the tap alone. **Edit quick replies** changes the list (one per line, up to 20).
- **Closed hours message:** in **Owner → Settings → Chat**, tick the "shop closed" option and set the opening time, closing time and open days (Indian time). Outside those hours the chat tells visitors the shop is closed and when it opens next; they can still leave a message. You can write your own closed message. The shop hours also appear as the first quick reply. It is off until you turn it on.

## Later

- **When I send you an updated file:** paste it over the old one, then **Deploy → Manage deployments → pencil icon → Version: New version → Deploy**. The link stays the same.
- **Do not share** the "eMitra portal data (private)" folder or the Sheet with anyone, and never set them to "Anyone with the link".
- **Forgot your PIN?** In the Apps Script editor open **Project Settings** (gear) → **Script Properties** → delete `PIN_HASH`. The next time you open the owner link, it asks for a new PIN.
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
7. **संचालक लिंक** खोलें → **संचालक**। पहली बार अपना **PIN बनाएँ** (6 से 10 अंक)। फिर **सेटिंग्स** में **UPI ID** और **फ़ोन नंबर** डालें, **सेवाएँ** में शुल्क जाँचें, **सूचनाएँ** में नोटिस डालें।
8. **ग्राहक लिंक** ग्राहकों को भेजें: WhatsApp, Google Business, या काउंटर पर QR छापकर।

**सुरक्षा (केवल मोहित के लिए):** संचालक पेज केवल दुकान के Google खाते से खुलता है, 15 मिनट इस्तेमाल न हो तो अपने आप लॉग आउट हो जाता है, 5 गलत PIN पर 15 मिनट बंद हो जाता है, और हर लॉगिन/बदलाव **सेटिंग्स → संचालक गतिविधि** में दिखता है। कृपया दुकान के Google खाते पर **2-Step Verification** चालू करें (myaccount.google.com → Security)। संचालक लिंक और PIN केवल मोहित को दें। साझा कंप्यूटर पर काम के बाद **लॉग आउट** करें और Google से साइन आउट करें। PIN बदलने के लिए मौजूदा PIN चाहिए, और बदलते ही बाकी सभी डिवाइस से लॉग आउट हो जाता है।

**ग्राहक की गोपनीयता:** दस्तावेज़ भेजने पर ग्राहक को **आवेदन संख्या और 6 अंकों का कोड** मिलता है। आवेदन देखने के लिए संख्या, मोबाइल नंबर और कोड तीनों चाहिए। कोड मोहित को आवेदन पेज पर दिखता है और वहाँ से भेजे WhatsApp संदेश में भी जाता है। एक आवेदन पर 8 बार गलत कोशिश होने पर वह एक घंटे के लिए बंद हो जाता है। केवल फोटो (JPG, PNG) और PDF स्वीकार होते हैं। काम पूरा होने के 30 दिन बाद दस्तावेज़, साइन की फोटो और फॉर्म की जानकारी हट जाती है। भुगतान खाते में न आए तो आवेदन खोलकर **भुगतान नहीं मिला** दबाएँ। ग्राहक को संदेश दिखेगा और वह फिर से भुगतान कर सकेगा।

**ग्राहकों से चैट:** हर ग्राहक पेज पर **हमसे चैट करें** बटन है। कोई भी मोहित से निजी चैट शुरू कर सकता है (नाम और संदेश ज़रूरी, मोबाइल नंबर वैकल्पिक)। मोहित **संचालक → चैट** में जवाब देते हैं; नए संदेशों की गिनती मेनू और ब्राउज़र टैब पर दिखती है। हर चैट केवल मोहित और वही ग्राहक देख सकते हैं। चैट उसी Sheet के **Chats** टैब में रहती है (पहली चैट पर अपने आप बनता है) और आखिरी संदेश के 30 दिन बाद हट जाती है। ग्राहकों को याद दिलाया जाता है कि चैट में आधार नंबर, OTP या दस्तावेज़ की फोटो न भेजें।

**चैट की नई सुविधाएँ:** (1) **ईमेल अलर्ट:** कोई चैट शुरू करे, या 30 मिनट बाद फिर लिखे, तो दुकान के Google खाते में ईमेल आता है। इसे चालू करने के लिए Apps Script editor में **testEmail** चुनकर एक बार **Run** दबाएँ और ईमेल भेजने की अनुमति दें। **संचालक → सेटिंग्स → चैट** में इसे बंद कर सकते हैं। (2) **तुरंत जवाब:** चैट में तैयार जवाब दबाएँ, वह जवाब के बॉक्स में आ जाएगा; बदलकर भेजें दबाएँ। **तुरंत जवाब बदलें** से सूची बदलें। (3) **दुकान बंद का संदेश:** सेटिंग्स → चैट में दुकान का समय और दिन चुनें। समय के बाहर चैट में दिखेगा कि दुकान बंद है और कब खुलेगी; लोग फिर भी संदेश छोड़ सकते हैं।

**ध्यान दें:** "eMitra portal data (private)" फ़ोल्डर और Sheet किसी के साथ शेयर न करें। PIN भूल जाएँ तो Apps Script में **Project Settings** → **Script Properties** → `PIN_HASH` हटाएँ, अगली बार नया PIN बनाने को कहेगा। संचालक टूल केवल दुकान के Google खाते से खुलते हैं, इसलिए PIN पता होने पर भी कोई और लॉगिन नहीं कर सकता।
