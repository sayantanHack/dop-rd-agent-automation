Chromium DOP Agent Automation - FINAL COMPLETE VERSION
======================================================

This final version includes all requested features:

1. Fast functional waits
   - Does not wait for large/decorative images.
   - Waits for DOM, usable HTML, loadingImage hidden, and required selectors.

2. Login with manual CAPTCHA

3. Accounts -> Agent Enquire & Update Screen

4. Cash mode + comma-separated Account Id(s)
   selected-accounts.txt can be comma-separated or one-per-line.
   The portal receives comma-separated values.

5. First account selection pagination
   The script checks all available pages before first Save.

6. Saved-installment radio Save pagination
   After first Save, it checks every saved-installment page.
   For every row where Modified is not YES:
   - selects that row radio
   - clicks Save
   - waits for functional reload
   - repeats until all rows on the page become YES
   - checks Next page and repeats

7. Pay All Saved Installments

8. Payment reference capture
   Captures C + 9 digits, e.g. C335951627.
   Saves to logs/payment-reference.txt and copies to clipboard.

9. Reports search
   Clicks Reports from sidebar.
   Pastes C-code into List Reference No.
   Selects Status = Success.
   Clicks Search.

10. Downloads both files
   Downloads PDF and XLS into downloads/.

11. Browser stays open
   The script asks you to press ENTER before closing.

Setup
-----

npm install
npx playwright install chromium

Edit config.dop-agent-final.json:
  "startUrl": "YOUR_REAL_LOGIN_URL"

Set credentials:
  setx DOP_AGENT_ID "your_agent_id"
  setx DOP_AGENT_PASSWORD "your_password"

Close and reopen PowerShell.

Run:
  node automate.js config.dop-agent-final.json

or double-click:
  run-dop-agent-final.bat

Important safety switches
-------------------------

In config.dop-agent-final.json:

"pauseBeforeFirstSave": true
"pauseBeforePayAll": true
"keepBrowserOpenUntilEnter": true

Keep these true until the live run is fully verified.


CAPTCHA retry feature
---------------------
If the portal shows this CAPTCHA validation error:

  Enter the characters that you see in the picture

then the script does not stop immediately. It re-enters Agent ID and Password, clears/focuses the CAPTCHA field, waits for you to type the new CAPTCHA, and tries login again.

Config keys:

  "maxCaptchaAttempts": 5
  "captchaRetryErrorTexts": [
    "Enter the characters that you see in the picture",
    "characters that you see in the picture"
  ]

This feature only changes login retry handling. The account selection, pagination, saved installment modification, payment, report search, and PDF/XLS download flow remains the same.
