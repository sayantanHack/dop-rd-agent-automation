# DOP Agent Portal Automation — Windows Setup Guide

This guide explains how to run the Chromium/Playwright automation on Windows after cloning the project from Git.

> **Important:** CAPTCHA is manual. This automation does **not** bypass CAPTCHA, OTP, or any security check. You will enter CAPTCHA yourself whenever the script pauses.

---

## 1. What this automation does

The current final flow is:

```text
Open DOP Agent login page
→ Enter Agent ID and password
→ Wait for manual CAPTCHA entry
→ Retry login if CAPTCHA error appears
→ Click Accounts
→ Click Agent Enquire & Update Screen
→ Select Cash
→ Paste selected account numbers
→ Fetch accounts
→ Select matching accounts across all pages
→ Save selected accounts
→ On saved-installments page, select each radio row
→ Click Save until Modified becomes YES
→ Repeat across all saved-installment pages
→ Click Pay All Saved Installments
→ Capture payment reference number, e.g. C335951627
→ Copy reference number to clipboard
→ Open Reports
→ Search report by reference number and Success status
→ Download both PDF and XLS reports
→ Keep browser open until you press ENTER
```

---

## 2. Requirements

Install these first:

### Node.js LTS

Download and install Node.js LTS from:

```text
https://nodejs.org/
```

After installation, open **PowerShell** and check:

```powershell
node -v
npm -v
```

Both commands should show version numbers.

### Git

Download and install Git for Windows from:

```text
https://git-scm.com/download/win
```

Check installation:

```powershell
git --version
```

---

## 3. Clone the project

Open PowerShell and go to the folder where you want the project.

Example:

```powershell
cd C:\Users\YourName\Desktop
```

Clone your repository:

```powershell
git clone YOUR_GIT_REPOSITORY_URL
```

Go inside the project folder:

```powershell
cd YOUR_PROJECT_FOLDER
```

Example:

```powershell
cd chromium-dop-agent-automation
```

---

## 4. Install project dependencies

Run:

```powershell
npm install
```

Install Playwright Chromium:

```powershell
npx playwright install chromium
```

This downloads the browser engine used by the automation.

---

## 5. Configure the login URL

Open this file in Notepad or VS Code:

```text
config.dop-agent-final.json
```

Find:

```json
"startUrl": "PASTE_REAL_LOGIN_URL_HERE"
```

Replace it with the real DOP Agent login URL:

```json
"startUrl": "https://your-real-login-url-here"
```

Save the file.

---

## 6. Set Agent ID and password safely

Do **not** hardcode your password inside the JavaScript file.

Use Windows environment variables.

In PowerShell, run:

```powershell
setx DOP_AGENT_ID "your_agent_id"
setx DOP_AGENT_PASSWORD "your_password"
```

Example format:

```powershell
setx DOP_AGENT_ID "DOP.MI7431650100004"
setx DOP_AGENT_PASSWORD "YourPasswordHere"
```

After running `setx`, close PowerShell completely and open it again.

Check if variables are available:

```powershell
echo $env:DOP_AGENT_ID
```

For security, do not run `echo $env:DOP_AGENT_PASSWORD` in public/shared screens.

---

## 7. Prepare selected account numbers

Open:

```text
selected-accounts.txt
```

Add your account/book numbers.

You can write them one per line:

```text
020014100952
020014102090
020016106496
```

Or comma-separated:

```text
020014100952,020014102090,020016106496
```

Both formats are accepted.

The script will send the portal a comma-separated value like:

```text
020014100952,020014102090,020016106496
```

Save the file before running the automation.

---

## 8. Run the automation

From inside the project folder, run:

```powershell
node automate.js config.dop-agent-final.json
```

Or double-click:

```text
run-dop-agent-final.bat
```

---

## 9. CAPTCHA handling

When the browser opens the login page:

1. The script fills Agent ID.
2. The script fills Password.
3. The script focuses the CAPTCHA/Verification Code field.
4. You type the CAPTCHA manually in the browser.
5. Go back to PowerShell.
6. Press `ENTER`.

If CAPTCHA is wrong or the portal shows:

```text
Enter the characters that you see in the picture
```

the script will automatically:

```text
Re-enter Agent ID
Re-enter Password
Clear/focus CAPTCHA input
Wait for you to enter CAPTCHA again
Retry login
```

The retry limit is controlled in `config.dop-agent-final.json`:

```json
"maxCaptchaAttempts": 5
```

---

## 10. Safety pauses

The script includes safety pauses before major actions.

Recommended for live testing:

```json
"pauseBeforeFirstSave": true,
"pauseBeforePayAll": true,
"keepBrowserOpenUntilEnter": true
```

This means:

- It pauses before first Save.
- It pauses before Pay All Saved Installments.
- It does not close the browser immediately after finishing.

After you test successfully for a few days, you may choose to set some pauses to `false`.

---

## 11. Downloads

The automation downloads both:

```text
PDF File
XLS File
```

Downloaded files are saved in:

```text
downloads
```

The payment reference number is saved in:

```text
logs/payment-reference.txt
```

Screenshots and run logs are saved in:

```text
logs
logs/screenshots
```

---

## 12. Normal folder structure

After setup, your project should look similar to this:

```text
project-folder
├── automate.js
├── config.dop-agent-final.json
├── package.json
├── README.md
├── run-dop-agent-final.bat
├── selected-accounts.txt
├── browser-profile
├── downloads
└── logs
```

Some folders like `browser-profile`, `downloads`, and `logs` may appear only after the first run.

---

## 13. Important config selectors

Most selectors are already configured. Do not change unless the portal HTML changes.

### Login

```css
[id='AuthenticationFG.USER_PRINCIPAL']
[id='AuthenticationFG.ACCESS_CODE']
[id='AuthenticationFG.VERIFICATION_CODE']
#VALIDATE_RM_PLUS_CREDENTIALS_CATCHA_DISABLED
```

### Accounts navigation

```css
#Accounts
#sidebar a[id='Agent Enquire & Update Screen']
```

### Cash mode and account fetch

```css
input[name='CustomAgentRDAccountFG.PAY_MODE_SELECTED_FOR_TRN'][value='C']
[id='CustomAgentRDAccountFG.ACCOUNT_NUMBER_FOR_SEARCH']
#Button3087042
#SummaryList
```

### Pagination

Because these IDs contain dots, use attribute selectors:

```css
[id='Action.AgentRDActSummaryAllListing.GOTO_NEXT__']
[id='Action.AgentRDActSummaryAllListing.GOTO_PREV__']
```

### Saved installments

```css
#ListingTable31812881
input[name='CustomAgentRDAccountFG.SELECTED_INDEX']
#Button11874602
#PAY_ALL_SAVED_INSTALLMENTS
```

### Reports

```css
#sidebar a[id='Reports']
[id='CustomAgentRDAccountFG.EBANKING_REF_NUMBER']
[id='CustomAgentRDAccountFG.INSTALLMENT_STATUS']
#SearchBtn
[id='CustomAgentRDAccountFG.OUTFORMAT']
#GENERATE_REPORT
```

---

## 14. Troubleshooting

### Problem: `node` is not recognized

Node.js is not installed correctly or PowerShell was opened before installation.

Fix:

1. Install Node.js LTS.
2. Close PowerShell.
3. Open PowerShell again.
4. Run:

```powershell
node -v
```

---

### Problem: `playwright` browser missing

Run:

```powershell
npx playwright install chromium
```

---

### Problem: Login fails after CAPTCHA

Possible causes:

- CAPTCHA typed incorrectly.
- Password incorrect.
- Session expired.
- Page reloaded while entering CAPTCHA.

The script should retry CAPTCHA errors automatically. If it still fails, restart the script.

---

### Problem: Script moves too early

Increase small wait values in config:

```json
"afterFetchWaitMs": 3000,
"afterPageChangeWaitMs": 2500,
"afterSaveWaitMs": 3000
```

Try increasing to:

```json
"afterFetchWaitMs": 5000,
"afterPageChangeWaitMs": 5000,
"afterSaveWaitMs": 5000
```

---

### Problem: Account not selected

Check:

1. Is the account number present in `selected-accounts.txt`?
2. Is it exactly 12 digits?
3. Is it available in the portal for this agent?
4. Is the row disabled due to missing mobile number?

---

### Problem: Download not happening

Check:

1. Pop-ups/downloads are not blocked.
2. The report search result loaded successfully.
3. The `downloads` folder exists.
4. The selected format is correct.

The script downloads both PDF and XLS.

---

## 15. Recommended daily use

Every day:

```text
1. Pull latest code if needed.
2. Update selected-accounts.txt.
3. Open PowerShell in project folder.
4. Run node automate.js config.dop-agent-final.json.
5. Enter CAPTCHA manually.
6. Review safety pauses.
7. Let reports download.
8. Press ENTER at the end to close.
```

Command:

```powershell
node automate.js config.dop-agent-final.json
```

---

## 16. Git update workflow

If your code is stored in Git and you want latest changes:

```powershell
git pull
npm install
```

Then run again:

```powershell
node automate.js config.dop-agent-final.json
```

---

## 17. Security notes

- Do not commit passwords to Git.
- Do not commit `browser-profile`, `logs`, or `downloads`.
- Keep CAPTCHA manual.
- Do not share screenshots/logs publicly if they contain account numbers or payment references.

Recommended `.gitignore`:

```gitignore
node_modules/
browser-profile/
logs/
downloads/
.env
```

---

## 18. Final run checklist

Before running, confirm:

```text
Node.js installed
npm install completed
Chromium installed by Playwright
startUrl configured
DOP_AGENT_ID set
DOP_AGENT_PASSWORD set
selected-accounts.txt updated
PowerShell reopened after setx
```

Then run:

```powershell
node automate.js config.dop-agent-final.json
```
