const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const { spawnSync } = require('child_process');

const configPath = process.argv[2] || './config.dop-agent-final.json';
if (!fs.existsSync(configPath)) {
  console.error(`Config file not found: ${configPath}`);
  process.exit(1);
}
const CONFIG = JSON.parse(fs.readFileSync(configPath, 'utf8'));
const ROOT = process.cwd();

function resolvePath(p) { return path.isAbsolute(p) ? p : path.resolve(ROOT, p); }
function ensureDir(dir) { if (dir) fs.mkdirSync(resolvePath(dir), { recursive: true }); }
ensureDir(CONFIG.debug?.logFolder || './logs');
ensureDir(CONFIG.debug?.screenshotFolder || './logs/screenshots');
ensureDir(CONFIG.downloads?.folder || './downloads');
const runId = new Date().toISOString().replace(/[:.]/g, '-');
const logFile = path.join(resolvePath(CONFIG.debug?.logFolder || './logs'), `run-${runId}.log`);
function log(message) { const line = `[${new Date().toISOString()}] ${message}`; console.log(line); fs.appendFileSync(logFile, line + '\n'); }
function sleep(ms) { return new Promise(resolve => setTimeout(resolve, ms)); }
function askEnter(message) { return new Promise(resolve => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(`\n${message}\nPress ENTER to continue... `, () => { rl.close(); resolve(); }); }); }

function makeLocator(scope, selector) {
  if (!selector) throw new Error('Missing selector in config.');
  if (typeof selector === 'string') return scope.locator(selector);
  const by = selector.by || 'css';
  switch (by) {
    case 'css': return scope.locator(selector.value);
    case 'xpath': return scope.locator(`xpath=${selector.value}`);
    case 'text': return scope.getByText(selector.value, { exact: !!selector.exact });
    case 'label': return scope.getByLabel(selector.value, { exact: !!selector.exact });
    case 'role': return scope.getByRole(selector.role, selector.name ? { name: selector.name, exact: !!selector.exact } : {});
    default: throw new Error(`Unsupported selector type: ${by}`);
  }
}

async function screenshot(page, name) {
  if (!CONFIG.debug?.screenshots) return;
  const folder = resolvePath(CONFIG.debug?.screenshotFolder || './logs/screenshots');
  ensureDir(folder);
  const filePath = path.join(folder, `${Date.now()}-${name.replace(/[^a-z0-9-_]/gi, '_')}.png`);
  await page.screenshot({ path: filePath, fullPage: true }).catch(() => {});
  log(`Screenshot saved: ${filePath}`);
}

async function waitForFunctionalReady(page, marker, label = 'page') {
  const waits = CONFIG.waits || {};
  const timeout = waits.functionalTimeoutMs || 120000;
  await page.waitForLoadState('domcontentloaded', { timeout }).catch(() => {});
  await page.waitForFunction(() => ['interactive', 'complete'].includes(document.readyState), null, { timeout }).catch(() => {});
  if (marker) {
    await makeLocator(page, marker).first().waitFor({ state: 'visible', timeout });
    log(`Functional marker ready: ${label}`);
  }
  await page.waitForFunction(() => {
    const img = document.querySelector('#loadingImage');
    if (!img) return true;
    const style = window.getComputedStyle(img);
    return style.display === 'none' || style.visibility === 'hidden' || img.offsetParent === null;
  }, null, { timeout: waits.loadingImageTimeoutMs || 8000 }).catch(() => {});
  if (waits.useNetworkIdle) await page.waitForLoadState('networkidle', { timeout: waits.networkIdleTimeoutMs || 2500 }).catch(() => {});
  await sleep(waits.postActionDelayMs || 800);
}

async function clickSmart(page, selector, label, readyAfter) {
  log(`Clicking: ${label}`);
  const loc = makeLocator(page, selector).first();
  await loc.waitFor({ state: 'visible', timeout: 60000 });
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  await loc.click({ timeout: 60000 });
  await waitForFunctionalReady(page, readyAfter, label);
}
async function checkSmart(page, selector, label) {
  log(`Selecting/checking: ${label}`);
  const loc = makeLocator(page, selector).first();
  await loc.waitFor({ state: 'visible', timeout: 60000 });
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  await loc.check({ timeout: 60000 }).catch(async () => loc.click({ timeout: 60000 }));
}
async function clearAndType(page, selector, value, label, typingMode = 'fill', delayMs = 25) {
  if (!value) { log(`Skipping blank value for ${label}`); return; }
  const loc = makeLocator(page, selector).first();
  await loc.waitFor({ state: 'visible', timeout: 60000 });
  log(`Entering: ${label}`);
  await loc.click({ timeout: 60000 });
  await loc.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A').catch(() => {});
  await loc.press('Backspace').catch(() => {});
  if (typingMode === 'sequential') await loc.pressSequentially(String(value), { delay: delayMs }); else await loc.fill(String(value));
}

async function findEnabledButton(page, candidates) {
  for (const css of candidates || []) {
    const loc = page.locator(css).first();
    if (await loc.count() === 0) continue;
    const visible = await loc.isVisible().catch(() => false);
    if (!visible) continue;
    const disabledAttr = await loc.getAttribute('disabled').catch(() => null);
    const ariaDisabled = await loc.getAttribute('aria-disabled').catch(() => null);
    const disabled = await loc.isDisabled().catch(() => false);
    if (disabledAttr !== null || ariaDisabled === 'true' || disabled) continue;
    return loc;
  }
  return null;
}
async function getText(page, selector) {
  try { return (await makeLocator(page, selector).first().innerText({ timeout: 3000 })).replace(/\s+/g, ' ').trim(); } catch { return ''; }
}
function normalizeAccount(value) { return String(value || '').replace(/\D/g, ''); }
function loadTargetAccounts() {
  const filePath = resolvePath(CONFIG.depositAccounts.accountNumbersFile || './selected-accounts.txt');
  if (!fs.existsSync(filePath)) throw new Error(`Target account file not found: ${filePath}`);
  const raw = fs.readFileSync(filePath, 'utf8');
  const matches = raw.match(/\d{12}/g) || [];
  const unique = [...new Set(matches.map(normalizeAccount))];
  if (!unique.length) throw new Error(`No 12-digit account numbers found in ${filePath}`);
  log(`Loaded ${unique.length} target account(s): ${unique.join(',')}`);
  return unique;
}

async function isVisibleQuick(page, selector, timeout = 500) {
  try {
    return await makeLocator(page, selector).first().isVisible({ timeout });
  } catch {
    return false;
  }
}

async function waitForLoginOutcome(page, attempt) {
  const timeout = CONFIG.login.loginSuccessTimeoutMs || CONFIG.waits?.functionalTimeoutMs || 120000;
  const start = Date.now();
  const captchaTexts = (CONFIG.login.captchaRetryErrorTexts || []).map(t => String(t).toLowerCase());
  const failureTexts = (CONFIG.login.loginFailureTexts || []).map(t => String(t).toLowerCase());

  while (Date.now() - start < timeout) {
    if (CONFIG.login.loginSuccess && await isVisibleQuick(page, CONFIG.login.loginSuccess, 300)) {
      log(`Login success marker detected on attempt ${attempt}.`);
      return { status: 'success' };
    }

    const body = (await page.locator('body').innerText().catch(() => '')).toLowerCase();

    for (const text of captchaTexts) {
      if (text && body.includes(text)) {
        log(`CAPTCHA retry error detected on attempt ${attempt}: ${text}`);
        return { status: 'captcha_retry', message: text };
      }
    }

    for (const text of failureTexts) {
      if (text && body.includes(text)) {
        return { status: 'failure', message: text };
      }
    }

    await sleep(700);
  }

  return { status: 'timeout', message: `Login outcome was not detected within ${timeout}ms.` };
}

async function loginIfNeeded(page) {
  if (!CONFIG.login?.enabled) return;
  log('Login started');

  const agentId = process.env[CONFIG.credentials.agentIdEnv] || CONFIG.credentials.agentIdFallback || '';
  const password = process.env[CONFIG.credentials.passwordEnv] || CONFIG.credentials.passwordFallback || '';
  const maxAttempts = CONFIG.login.maxCaptchaAttempts || 5;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    log(`Login attempt ${attempt}/${maxAttempts}`);

    await waitForFunctionalReady(page, CONFIG.login.agentIdInput, 'login page');
    await waitForFunctionalReady(page, CONFIG.login.passwordInput, 'password input');

    await clearAndType(page, CONFIG.login.agentIdInput, agentId, 'Agent ID', CONFIG.login.typingMode, CONFIG.login.typingDelayMs);
    await clearAndType(page, CONFIG.login.passwordInput, password, 'Password', CONFIG.login.typingMode, CONFIG.login.typingDelayMs);

    if (CONFIG.login.captchaInput) {
      const captcha = makeLocator(page, CONFIG.login.captchaInput).first();
      await captcha.waitFor({ state: 'visible', timeout: 60000 });
      await captcha.click().catch(() => {});
      await captcha.press(process.platform === 'darwin' ? 'Meta+A' : 'Control+A').catch(() => {});
      await captcha.press('Backspace').catch(() => {});
    }

    if (CONFIG.login.manualCaptcha) {
      await screenshot(page, `captcha-ready-attempt-${attempt}`);
      await askEnter(CONFIG.login.manualCaptchaInstruction || 'Solve CAPTCHA manually.');
    }

    await screenshot(page, `before-login-click-attempt-${attempt}`);

    const loginButton = makeLocator(page, CONFIG.login.loginButton).first();
    await loginButton.waitFor({ state: 'visible', timeout: 60000 });
    await loginButton.scrollIntoViewIfNeeded().catch(() => {});
    await loginButton.click({ timeout: 60000 });

    await page.waitForLoadState('domcontentloaded', { timeout: CONFIG.waits?.functionalTimeoutMs || 120000 }).catch(() => {});
    await page.waitForFunction(() => ['interactive', 'complete'].includes(document.readyState), null, { timeout: CONFIG.waits?.functionalTimeoutMs || 120000 }).catch(() => {});
    await sleep(CONFIG.waits?.postActionDelayMs || 900);

    const outcome = await waitForLoginOutcome(page, attempt);

    if (outcome.status === 'success') {
      await screenshot(page, 'after-login');
      return;
    }

    if (outcome.status === 'captcha_retry') {
      await screenshot(page, `captcha-error-attempt-${attempt}`);
      if (attempt < maxAttempts) {
        log('Retrying login: re-entering Agent ID and Password, then waiting for fresh CAPTCHA entry.');
        continue;
      }
      throw new Error(`CAPTCHA error repeated after ${maxAttempts} attempt(s). Last message: ${outcome.message}`);
    }

    if (outcome.status === 'failure') {
      await screenshot(page, `login-failure-attempt-${attempt}`);
      throw new Error(`Possible login failure: ${outcome.message}`);
    }

    await screenshot(page, `login-timeout-attempt-${attempt}`);
    throw new Error(outcome.message || 'Login outcome could not be detected.');
  }
}

async function runNavigation(page) {
  for (const step of (CONFIG.navigation || []).filter(s => s.enabled !== false)) {
    await clickSmart(page, step.click, step.name, step.ready);
    await screenshot(page, `nav-${step.name || 'step'}`);
  }
}

async function fetchDepositAccounts(page, accounts) {
  const cfg = CONFIG.depositAccounts;
  await waitForFunctionalReady(page, cfg.payModeCashRadio, 'deposit account page');
  await checkSmart(page, cfg.payModeCashRadio, 'Cash');
  const inputValue = accounts.join(cfg.accountInputSeparator || ',');
  const textarea = makeLocator(page, cfg.accountTextarea).first();
  await textarea.waitFor({ state: 'visible', timeout: 60000 });
  await textarea.fill(inputValue);
  log(`Pasted comma-separated account input: ${inputValue}`);
  await screenshot(page, 'before-fetch');
  await clickSmart(page, cfg.fetchButton, 'Fetch accounts', cfg.table);
  await screenshot(page, 'after-fetch');
}

async function readDepositRows(page) {
  const cfg = CONFIG.depositAccounts;
  const table = makeLocator(page, cfg.table).first();
  await table.waitFor({ state: 'visible', timeout: 60000 });
  const rows = table.locator(cfg.rowSelector);
  const out = [];
  for (let i = 0, n = await rows.count(); i < n; i++) {
    const row = rows.nth(i);
    const link = row.locator(cfg.accountLinkInsideRow).first();
    if (await link.count() === 0) continue;
    const account = normalizeAccount(await link.innerText());
    const checkbox = row.locator(cfg.checkboxInsideRow).first();
    out.push({ row, account, checkbox });
  }
  log(`Deposit rows: ${out.map(r => r.account).join(',')}`);
  return out;
}
async function selectDepositCurrentPage(page, accounts, selected) {
  const wanted = new Set(accounts);
  const rows = await readDepositRows(page);
  for (const r of rows) {
    if (!wanted.has(r.account)) continue;
    if (await r.checkbox.count() === 0) { log(`No checkbox for ${r.account}`); continue; }
    if (await r.checkbox.isDisabled().catch(() => false)) { log(`Disabled checkbox for ${r.account}`); continue; }
    if (!(await r.checkbox.isChecked().catch(() => false))) {
      await r.checkbox.scrollIntoViewIfNeeded().catch(() => {});
      await r.checkbox.check({ timeout: 30000 }).catch(async () => r.checkbox.click({ timeout: 30000 }));
    }
    selected.add(r.account);
    log(`Selected deposit account: ${r.account}`);
  }
}
async function selectDepositAcrossPages(page, accounts) {
  const cfg = CONFIG.depositAccounts;
  const selected = new Set();
  const max = cfg.pagination.maxPagesToScan || 75;
  for (let i = 1; i <= max; i++) {
    const pageText = await getText(page, cfg.pagination.paginationText);
    log(`Deposit selection page ${i}: ${pageText || '(no page text)'}`);
    await selectDepositCurrentPage(page, accounts, selected);
    await screenshot(page, `deposit-selected-page-${i}`);
    if (cfg.pagination.stopWhenAllTargetsFound && selected.size === accounts.length) break;
    const next = await findEnabledButton(page, cfg.pagination.nextPageCandidates);
    if (!next) { log('No next deposit page.'); break; }
    await next.scrollIntoViewIfNeeded().catch(() => {});
    await next.click({ timeout: 60000 });
    await waitForFunctionalReady(page, cfg.table, 'next deposit page');
  }
  const missing = accounts.filter(a => !selected.has(a));
  if (missing.length) log(`Deposit missing after scan: ${missing.join(',')}`);
  if (missing.length && cfg.failIfAnyTargetMissing) throw new Error(`Missing accounts: ${missing.join(',')}`);
  return { selected: [...selected], missing };
}
async function firstSaveAccounts(page) {
  const cfg = CONFIG.depositAccounts;
  if (cfg.pauseBeforeFirstSave) await askEnter('Review selected accounts across all deposit pages. Ready for first Save.');
  await screenshot(page, 'before-first-save');
  await clickSmart(page, cfg.saveButton, 'First Save selected deposit accounts', cfg.readyAfterFirstSave);
  await screenshot(page, 'after-first-save');
}

async function readSavedRows(page) {
  const cfg = CONFIG.savedInstallments;
  const table = makeLocator(page, cfg.table).first();
  await table.waitFor({ state: 'visible', timeout: 60000 });
  const rows = table.locator(cfg.rowSelector);
  const out = [];
  for (let i = 0, n = await rows.count(); i < n; i++) {
    const row = rows.nth(i);
    const radio = row.locator(cfg.radioInsideRow).first();
    if (await radio.count() === 0) continue;
    const account = await row.locator(cfg.accountInsideRow).first().innerText().catch(() => `row-${i}`);
    const modified = (await row.locator(cfg.modifiedInsideRow).first().innerText().catch(() => '')).replace(/\s+/g, '').toUpperCase();
    out.push({ row, radio, account: normalizeAccount(account), modified });
  }
  log(`Saved rows: ${out.map(r => `${r.account}:${r.modified}`).join(',')}`);
  return out;
}
async function modifySavedCurrentPage(page) {
  const cfg = CONFIG.savedInstallments;
  let changed = 0;
  let guard = 0;
  while (guard++ < 200) {
    await waitForFunctionalReady(page, cfg.table, 'saved installment table');
    const rows = await readSavedRows(page);
    const target = rows.find(r => r.modified !== 'YES');
    if (!target) { log('All visible saved rows are Modified=YES.'); break; }
    log(`Modifying account ${target.account || '(unknown)'} currently ${target.modified || '(blank)'}`);
    await target.radio.scrollIntoViewIfNeeded().catch(() => {});
    await target.radio.check({ timeout: 30000 }).catch(async () => target.radio.click({ timeout: 30000 }));
    await screenshot(page, `before-row-save-${target.account || changed}`);
    await clickSmart(page, cfg.rowSaveButton, `Row Save ${target.account || changed}`, cfg.table);
    changed++;
    await screenshot(page, `after-row-save-${target.account || changed}`);
  }
  return changed;
}
async function modifySavedAcrossPages(page) {
  const cfg = CONFIG.savedInstallments;
  if (!cfg.enabled) return;
  await waitForFunctionalReady(page, cfg.table, 'saved installments page');
  const max = cfg.pagination.maxPagesToScan || 75;
  let totalChanged = 0;
  for (let i = 1; i <= max; i++) {
    const pageText = await getText(page, cfg.pagination.paginationText);
    log(`Saved installment page ${i}: ${pageText || '(no page text)'}`);
    totalChanged += await modifySavedCurrentPage(page);
    await screenshot(page, `saved-page-complete-${i}`);
    const next = await findEnabledButton(page, cfg.pagination.nextPageCandidates);
    if (!next) { log('No next saved-installment page.'); break; }
    await next.scrollIntoViewIfNeeded().catch(() => {});
    await next.click({ timeout: 60000 });
    await waitForFunctionalReady(page, cfg.table, 'next saved installment page');
  }
  log(`Saved installment modification complete. Rows saved: ${totalChanged}`);
}

function copyToClipboard(text) {
  try {
    if (process.platform === 'win32') spawnSync('cmd', ['/c', `echo ${text}| clip`]);
    else if (process.platform === 'darwin') spawnSync('pbcopy', { input: text });
    else spawnSync('sh', ['-c', 'xclip -selection clipboard || xsel -ib || true'], { input: text });
    log(`Copied to clipboard: ${text}`);
  } catch (e) { log(`Clipboard copy failed: ${e.message}`); }
}
async function payAllAndCaptureReference(page) {
  const cfg = CONFIG.savedInstallments;
  if (cfg.pauseBeforePayAll) await askEnter('All saved installments should now be Modified=YES. Ready to click Pay All Saved Installments.');
  await screenshot(page, 'before-pay-all');
  await clickSmart(page, cfg.payAllButton, 'Pay All Saved Installments', cfg.successMessage);
  const body = await page.locator('body').innerText({ timeout: 60000 }).catch(() => '');
  const match = body.match(/\bC\d{9}\b/);
  if (!match) throw new Error('Could not find payment reference C-code on success page.');
  const code = match[0];
  const refPath = path.join(resolvePath(CONFIG.debug.logFolder || './logs'), 'payment-reference.txt');
  fs.writeFileSync(refPath, code + '\n');
  copyToClipboard(code);
  log(`Payment reference captured: ${code}`);
  await screenshot(page, 'payment-success');
  return code;
}

async function searchReportAndDownload(page, code) {
  const cfg = CONFIG.reports;
  if (!cfg.enabled) return;
  await clickSmart(page, cfg.reportsSidebarLink, 'Reports sidebar', cfg.referenceInput);
  await clearAndType(page, cfg.referenceInput, code, 'List Reference No', 'fill', 0);
  await makeLocator(page, cfg.statusSelect).first().selectOption(cfg.successStatusValue);
  await screenshot(page, 'before-report-search');
  await clickSmart(page, cfg.searchButton, 'Search report', cfg.searchResults);
  await screenshot(page, 'after-report-search');
  const downloadDir = resolvePath(CONFIG.downloads?.folder || './downloads');
  ensureDir(downloadDir);
  for (const fmt of cfg.downloadFormats || []) {
    const select = makeLocator(page, cfg.downloadFormatSelect).first();
    await select.waitFor({ state: 'visible', timeout: 60000 });
    await select.selectOption(fmt.value);
    await screenshot(page, `before-download-${fmt.label}`);
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 120000 }),
      makeLocator(page, cfg.generateReportButton).first().click({ timeout: 60000 })
    ]);
    const suggested = download.suggestedFilename();
    const safeName = suggested && suggested.includes('.') ? suggested : `report-${code}.${fmt.extension}`;
    const savePath = path.join(downloadDir, `${code}-${fmt.label}-${safeName}`.replace(/[\\/:*?"<>|]/g, '_'));
    await download.saveAs(savePath);
    log(`Downloaded ${fmt.label}: ${savePath}`);
    await sleep(1000);
  }
}

async function runDepositFlow(page) {
  const accounts = loadTargetAccounts();
  await fetchDepositAccounts(page, accounts);
  await selectDepositAcrossPages(page, accounts);
  await firstSaveAccounts(page);
  await modifySavedAcrossPages(page);
  const code = await payAllAndCaptureReference(page);
  await searchReportAndDownload(page, code);
}

async function main() {
  log('Automation started.');
  if (!CONFIG.site?.startUrl || CONFIG.site.startUrl.includes('PASTE_REAL_LOGIN_URL_HERE')) throw new Error('Edit config.dop-agent-final.json and set site.startUrl.');
  const browserConfig = CONFIG.browser || {};
  const userDataDir = resolvePath(browserConfig.userDataDir || './browser-profile');
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: !!browserConfig.headless,
    slowMo: browserConfig.slowMoMs || 0,
    viewport: browserConfig.viewport || { width: 1366, height: 768 },
    acceptDownloads: true,
    downloadsPath: resolvePath(CONFIG.downloads?.folder || './downloads'),
    args: ['--start-maximized']
  });
  const page = context.pages()[0] || await context.newPage();
  page.setDefaultTimeout(60000);
  let ok = false;
  try {
    await page.goto(CONFIG.site.startUrl, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await waitForFunctionalReady(page, CONFIG.login.agentIdInput, 'initial login page');
    await screenshot(page, 'start');
    await loginIfNeeded(page);
    await runNavigation(page);
    await runDepositFlow(page);
    ok = true;
    log('Automation completed successfully.');
  } catch (err) {
    log(`ERROR: ${err.stack || err.message}`);
    await screenshot(page, 'ERROR');
  }
  if (CONFIG.debug?.keepBrowserOpenUntilEnter) {
    await askEnter(ok ? 'Task finished. Browser will close after ENTER.' : 'Task stopped with error. Browser will close after ENTER.');
  }
  await context.close();
  if (!ok) process.exit(1);
}
main();
