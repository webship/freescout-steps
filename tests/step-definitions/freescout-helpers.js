'use strict';

// Shared helpers for the step files of this pack.
//
// Not a step file: it registers no step definitions and no hooks. It holds the plumbing the steps use and that
// another pack can require instead of copying: the wait budget, friendly errors, URL building, the users registry,
// signing in (the form, and a session put back), the site's rich text box, and the managing user's browser session of
// its own for the test content a scenario makes and removes (the site's API is a paid module: the managing user uses
// the site's own pages).
//
// Everything here builds on webship-js's own helpers (`gotoUrl`, `smartSettle`, `waitForPageLoad`, `friendly`) so the
// steps behave like the core webship-js steps.

const { gotoUrl, smartSettle, waitForPageLoad, friendly } = require('webship-js/tests/step-definitions/webship');

/** The per-assertion wait budget: `minWaitTime.page` from cucumber.js, at least 10 seconds. */
function budget(world) {
  return Math.max((world && world.minWaitTime && world.minWaitTime.page) || 0, 10000);
}

/** Escape a literal string for use in a RegExp. */
function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A RegExp that matches the whole text (ignoring surrounding space and case). */
function exactly(text) {
  return new RegExp('^\\s*' + escapeRegExp(text) + '\\s*$', 'i');
}

/** Collapse runs of white space and trim. */
function tidy(text) {
  return String(text === null || text === undefined ? '' : text).replace(/\s+/g, ' ').trim();
}

/** Run an action and rethrow its failure as a friendly error. */
async function actOrExplain(label, target, fn, hint) {
  try {
    return await fn();
  } catch (err) {
    if (err && err.stack === err.message && /Hint:/.test(err.message)) throw err;
    throw friendly({ action: label, target, cause: err, hint });
  }
}

/** Poll a reader until its value satisfies a test, and return the last value read. */
async function waitForValue(read, test, timeout) {
  const deadline = Date.now() + timeout;
  let value;
  for (;;) {
    try { value = await read(); } catch { value = undefined; }
    if (value !== undefined && test(value)) return { ok: true, value };
    if (Date.now() >= deadline) return { ok: false, value };
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
}

/** The site root without a trailing slash. */
function siteRoot(world) {
  return String(world.launchUrl).replace(/\/+$/, '');
}

/** Join the site root and a path with exactly one slash. Absolute URLs pass through. */
function siteUrl(world, url) {
  if (!url) return siteRoot(world);
  if (/^https?:\/\//i.test(url)) return url;
  return siteRoot(world) + '/' + String(url).replace(/^\/+/, '');
}

/** Accept the "leave this page?" question the site's forms ask once they were edited. */
function acceptLeaving(page) {
  if (page.__freescoutDialogs) return;
  page.__freescoutDialogs = true;
  page.on('dialog', (d) => { if (d.type() === 'beforeunload') d.accept().catch(() => {}); });
}

/** Open a page of the site and wait for it to settle. */
async function open(world, url) {
  acceptLeaving(world.page);
  await gotoUrl(world.page, siteUrl(world, url));
  await world.page.waitForSelector('body', { state: 'attached', timeout: budget(world) });
  await waitForPageLoad(world.page, (world.minWaitTime && world.minWaitTime.page) || 3000);
}

/** The title of the page on screen. */
async function pageTitle(world) {
  return tidy(await world.page.title().catch(() => ''));
}

/** The notices the site shows on a page ("Note added", "Status updated", "Conversation deleted"). */
async function notices(page) {
  return (await page.locator('.alert').allInnerTexts().catch(() => [])).map(tidy).filter(Boolean);
}

/**
 * A user of the `users` registry in cucumber.js: its email address (the site logs in with it), its password and the
 * full name the site shows.
 *
 * @returns {{username: string, password: string, name: string}}
 */
function resolveUser(world, handle) {
  const users = (world.parameters && world.parameters.users) || {};
  const entry = users[handle];
  if (!entry) {
    throw friendly({
      message: `The account "${handle}" is not in the users registry. Known accounts: ${Object.keys(users).join(', ') || '(none)'}.`,
      hint: `Add it to worldParameters.users in cucumber.js: users: { ${handle}: { username: '${handle}@example.com', password: process.env.FREESCOUT_${handle.toUpperCase()}_PASSWORD, name: '...' } }. The account itself is made once by the build of the site, never by a feature.`,
    });
  }
  const password = typeof entry === 'string' ? entry : entry.password;
  if (!password) {
    throw friendly({ message: `The account "${handle}" has no password in the users registry.`, hint: `Set worldParameters.users.${handle}.password in cucumber.js, from an environment variable.` });
  }
  return { username: entry.username || handle, password, name: entry.name || '' };
}

/**
 * Who the browser's session is, asked of the site without moving the page: the first name its header shows
 * (`<span class="nav-user">`); '' for a visitor (the site sends a visitor to its login page).
 *
 * @returns {Promise<string>}
 */
async function whoAmI(world, context) {
  const ctx = context || world.context;
  const r = await ctx.request.get(siteUrl(world, '/'), { ignoreHTTPSErrors: true, failOnStatusCode: false, maxRedirects: 0 }).catch(() => null);
  if (!r || r.status() !== 200) return '';
  const html = await r.text().catch(() => '');
  const m = html.match(/<span class="nav-user">([^<]*)<\/span>/);
  return m ? tidy(m[1].replace(/&nbsp;/g, ' ')) : '';
}

/** Does a session's first name stand for an account: its full name's first word, or its email address. */
function isAccount(first, user) {
  const name = tidy(first).toLowerCase();
  return !!name && (name === tidy(user.name).toLowerCase().split(' ')[0] || name === user.username.toLowerCase());
}

/** Forget the browser's session. */
async function dropSession(world) {
  if (world.page.url() !== 'about:blank') await world.page.goto('about:blank').catch(() => {});
  await world.context.clearCookies();
}

/** Fill and submit the login form with an email address and a password. It asserts nothing. */
async function submitLogin(world, email, password) {
  const page = world.page;
  await open(world, '/login');
  await actOrExplain('fill in the login form for', email, async () => {
    await page.locator('input#email').waitFor({ state: 'visible', timeout: budget(world) });
    await page.locator('input#email').fill(email);
    await page.locator('input#password').fill(password);
    await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), page.locator('form [type="submit"]').first().click()]);
  }, 'The login form (Email Address, Password and its "Login" button) did not show at /login.');
  await smartSettle(page, 2000);
}

const sessions = new Map();

/**
 * Sign in with an account of the users registry and make sure the session is that account's. The first time in a run
 * through the form; after that its session is put back.
 */
async function signInAs(world, handle) {
  const user = resolveUser(world, handle);
  const key = siteRoot(world) + '|' + handle;
  if (isAccount(await whoAmI(world), user)) {
    if (!world.page.url().startsWith(siteRoot(world))) await open(world, '/');
    return;
  }
  await dropSession(world);
  const saved = sessions.get(key);
  if (saved) {
    await world.context.addCookies(saved);
    if (isAccount(await whoAmI(world), user)) { await open(world, '/'); return; }
    sessions.delete(key);
    await dropSession(world);
  }
  await submitLogin(world, user.username, user.password);
  const result = await waitForValue(() => whoAmI(world), (first) => isAccount(first, user), budget(world));
  if (!result.ok) {
    const said = tidy(await world.page.locator('.help-block').first().innerText({ timeout: 1000 }).catch(() => ''));
    throw friendly({
      message: `Logging in as "${handle}" (email address "${user.username}") did not work${said ? `: the site says "${said}"` : `; the page is ${world.page.url()} ("${await pageTitle(world)}")`}.`,
      hint: 'Check the email address and the password of this account in worldParameters.users of cucumber.js, and that the account exists on the site and is active.',
    });
  }
  sessions.set(key, await world.context.cookies());
}

// ---------------------------------------------------------------------------
// The site's rich text box
// ---------------------------------------------------------------------------

/**
 * Type into the site's rich text box (a reply, a note, a new conversation) inside a form or block, and wait until the
 * text is in it.
 */
async function typeInEditor(world, scope, text) {
  const page = world.page;
  const box = page.locator(`${scope} .note-editable`).first();
  await box.waitFor({ state: 'visible', timeout: budget(world) });
  await box.click();
  await page.keyboard.type(text);
  const r = await waitForValue(() => box.innerText(), (v) => String(v).includes(text), 3000);
  if (!r.ok) throw new Error(`the text did not reach the editor (${scope})`);
  await syncEditor(page, text);
}

/**
 * The form sends the editor's hidden field (#body), which the editor fills a word behind the typing: wait until it holds
 * the whole text, and if it does not, have the editor write its content into it, as it does on a change.
 */
async function syncEditor(page, text) {
  const field = () => page.evaluate(() => { const b = document.querySelector('#body'); return b ? b.value : ''; });
  const r = await waitForValue(field, (v) => String(v).replace(/&nbsp;/g, ' ').includes(text), 1500);
  if (r.ok) return;
  await page.evaluate(() => { const $ = window.jQuery; if ($ && $('#body').summernote) $('#body').val($('#body').summernote('code')); });
  const again = await waitForValue(field, (v) => String(v).replace(/&nbsp;/g, ' ').includes(text), 1500);
  if (!again.ok) throw new Error('the editor did not pass the whole text to its form');
}

// ---------------------------------------------------------------------------
// The managing user: a browser session of its own, through the site's own pages
// ---------------------------------------------------------------------------

const managers = new Map();

/** The managing users' browser contexts of a run, all of them, and their end. */
const managerContexts = {
  async dispose() {
    for (const m of managers.values()) await m.context.close().catch(() => {});
    managers.clear();
  },
};

/**
 * A page of its own for the managing user (`worldParameters.manager`), signed in: it makes and removes the test
 * content and finds the conversations the steps name. It never touches the browser's session.
 *
 * @returns {Promise<import('playwright').Page>}
 */
async function managerPage(world) {
  const handle = (world.parameters && world.parameters.manager) || 'owner';
  const key = siteRoot(world) + '|' + handle;
  const known = managers.get(key);
  if (known && !known.page.isClosed()) return known.page;
  const user = resolveUser(world, handle);
  const context = await world.context.browser().newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  acceptLeaving(page);
  page.setDefaultTimeout(budget(world) * 2);
  await page.goto(siteUrl(world, '/login'));
  await page.fill('#email', user.username);
  await page.fill('#password', user.password);
  await Promise.all([page.waitForLoadState('domcontentloaded').catch(() => {}), page.locator('form [type="submit"]').first().click()]);
  const ok = await waitForValue(() => whoAmI(world, context), (first) => isAccount(first, user), budget(world) * 2);
  if (!ok.ok) {
    await context.close();
    throw friendly({
      message: `The managing user "${handle}" could not log in on ${siteRoot(world)} for the test content.`,
      hint: 'Check worldParameters.manager and its account in worldParameters.users of cucumber.js. The managing user works every mailbox (the owner of the Workspace\'s site does).',
    });
  }
  managers.set(key, { context, page });
  return page;
}

/** The mailbox a step names, else the one of cucumber.js. */
function mailboxName(world, which) {
  return String(which || (world.parameters && world.parameters.mailbox) || 'Webship Support');
}

/**
 * The conversations of a subject the managing user finds with the site's search (it reads the database as it is, so a
 * conversation made a moment ago is found): their number, their id, their subject, their mailbox. A deleted
 * conversation is not found.
 *
 * @returns {Promise<Array<{number: string, id: string, subject: string, mailbox: string}>>}
 */
async function findConversations(world, subject) {
  const page = await managerPage(world);
  await page.goto(siteUrl(world, `/search?q=${encodeURIComponent(subject)}`));
  await page.locator('table, .empty-content').first().waitFor({ state: 'attached', timeout: budget(world) }).catch(() => {});
  const rows = (await readRows(page)).filter((r) => r.subject === subject);
  // The search finds deleted conversations too (FreeScout keeps them in the mailbox's Deleted folder, with a Restore):
  // they are not there any more for a scenario.
  const live = [];
  for (const r of rows) {
    const res = await page.request.get(siteUrl(world, `/conversation/${r.id}`), { failOnStatusCode: false }).catch(() => null);
    const html = res ? await res.text().catch(() => '') : '';
    if (!html.includes('conv-restore-trigger')) live.push({ id: r.id, number: r.number, subject: r.subject, mailbox: r.mailbox });
  }
  return live;
}

/**
 * The rows of a list of conversations on a page (a folder, the search): each row's id, its number, its subject and
 * (in the search) its mailbox, as the site's table carries them.
 */
async function readRows(page) {
  return page.$$eval('table tbody tr.conv-row', (trs) => trs.map((tr) => {
    const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const subject = tr.querySelector('.conv-subject p:not(.conv-preview)');
    const preview = tr.querySelector('.conv-subject p.conv-preview');
    const number = tr.querySelector('.conv-number a');
    const mailbox = preview ? (norm(preview.textContent).match(/^\[([^\]]+)\]/) || [])[1] || '' : '';
    return { id: tr.getAttribute('data-conversation_id'), number: number ? norm(number.textContent).replace(/^#/, '') : '', subject: subject ? norm(subject.textContent) : '', mailbox };
  }));
}

/** The one conversation of a subject, as the managing user finds it. */
async function conversationNamed(world, subject) {
  const found = await findConversations(world, subject);
  if (!found.length) throw friendly({ message: `There is no conversation "${subject}" the managing user can find.`, hint: 'Make it first with Given there is a conversation "…", or name a conversation of the sample content.' });
  return found[0];
}

/** Remember a conversation a scenario made, by its subject, so it goes after the scenario. */
function remember(world, subject) {
  world.freescout = world.freescout || {};
  world.freescout.made = world.freescout.made || new Set();
  world.freescout.made.add(String(subject));
}

/** Delete a conversation with the site's own Delete (its "Delete this conversation?" question), as the managing user. */
async function deleteConversation(world, conversation) {
  const page = await managerPage(world);
  await page.goto(siteUrl(world, `/conversation/${conversation.id}`));
  const link = page.locator('a.conv-delete').first();
  await link.waitFor({ state: 'attached', timeout: budget(world) * 2 });
  await link.evaluate((a) => a.click());
  const modal = page.locator('.modal:visible').first();
  await modal.waitFor({ timeout: budget(world) });
  await Promise.all([page.waitForNavigation({ timeout: budget(world) * 2 }).catch(() => {}), modal.locator('button', { hasText: /^\s*Delete\s*$/ }).first().click()]);
}

/**
 * Start a conversation in a mailbox through its "New Conversation" form (To, Subject, the message, "Send"), on a page
 * of a session that may.
 */
async function startConversation(world, page, { mailboxId, to, subject, message, status, assignee }) {
  await page.goto(siteUrl(world, `/mailbox/${mailboxId}/new-ticket`));
  // To looks the address up among the customers as it is typed: wait for the suggestion that holds it and pick it (Enter
  // when the list offers none), and type it again when it did not land.
  const toField = page.locator('.select2-search__field, .select2-selection').first();
  await toField.waitFor({ timeout: budget(world) });
  const chosenTo = () => page.$eval('select[name="to[]"]', (s) => [...s.selectedOptions].map((o) => o.value));
  let chosen = { ok: false };
  for (let attempt = 0; attempt < 3 && !chosen.ok; attempt++) {
    await toField.click();
    await page.keyboard.press('Control+A').catch(() => {});
    await page.keyboard.type(to);
    const option = page.locator('.select2-results__option', { hasText: to }).first();
    const offered = await option.waitFor({ state: 'visible', timeout: budget(world) }).then(() => true).catch(() => false);
    if (offered) await option.click(); else await page.keyboard.press('Enter');
    chosen = await waitForValue(chosenTo, (v) => v.includes(to), 3000);
  }
  if (!chosen.ok) throw new Error(`the address ${to} did not reach the To field`);
  await page.fill('input[name="subject"]', subject);
  // The form's Status (the mailbox's default, Pending) and "Assign to" (Me): set when the caller names them, as a person
  // picks them under the editor.
  const pick = (name, value) => page.$eval(`select[name="${name}"]`, (sel, v) => { sel.value = String(v); sel.dispatchEvent(new Event('change', { bubbles: true })); }, value);
  if (status !== undefined) await pick('status', status);
  if (assignee !== undefined) await pick('user_id', assignee);
  const box = page.locator('.note-editable').first();
  await box.click();
  const said0 = message || 'Made by a test scenario; it goes after the scenario.';
  await page.keyboard.type(said0);
  await syncEditor(page, said0);
  await Promise.all([page.waitForNavigation({ timeout: budget(world) * 2 }).catch(() => {}), page.locator('form button', { hasText: /^\s*Send\s*$/ }).first().click()]);
  const said = await waitForValue(() => notices(page), (n) => n.length > 0, budget(world));
  if (!(said.value || []).some((n) => /Email Sent|Conversation created|created/i.test(n))) throw new Error(`the site answered "${(said.value || []).join(' ')}"`);
}

/** The id of a mailbox by its name, among the mailboxes a page's session sees (the links of its dashboard). */
async function mailboxId(world, page, name) {
  await page.goto(siteUrl(world, '/'));
  const links = await page.$$eval('a[href*="/mailbox/"]', (a) => a.map((x) => ({ text: x.textContent.replace(/\s+/g, ' ').trim(), href: x.getAttribute('href') })));
  const hit = links.find((l) => l.text === name && /\/mailbox\/\d+$/.test(l.href));
  if (!hit) throw friendly({ message: `There is no mailbox "${name}" the session can open.`, hint: 'The mailboxes of the Workspace\'s site: Webship Support, Webship Sales; a user sees the mailboxes it works.' });
  return hit.href.match(/\/mailbox\/(\d+)$/)[1];
}

module.exports = {
  budget,
  escapeRegExp,
  exactly,
  tidy,
  actOrExplain,
  waitForValue,
  siteRoot,
  siteUrl,
  acceptLeaving,
  open,
  pageTitle,
  notices,
  resolveUser,
  whoAmI,
  isAccount,
  dropSession,
  submitLogin,
  signInAs,
  typeInEditor,
  managerPage,
  managerContexts,
  mailboxName,
  findConversations,
  conversationNamed,
  remember,
  deleteConversation,
  startConversation,
  mailboxId,
  readRows,
};
