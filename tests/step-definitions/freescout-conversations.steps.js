'use strict';

// Conversation step definitions: the test content a scenario makes and removes (a conversation started by the managing
// user in a mailbox, deleted after the scenario with the site's own Delete), starting a conversation, one conversation
// and what a person does on it (a reply, a note, its status, its assignee), what it shows, and what a user may not see.
//
// After a reply, a note or a status the site returns to the folder: the steps open the conversation again. The site's
// thread writes the session's own entries as "you": the steps read that as the session's user.
//
// Name test content "Webship test …": the Workspace's `cmd-tools-freescout-cli.sh <site> --tidy` removes what a stopped
// run left.

const { Given, When, Then, After, AfterAll } = require('@cucumber/cucumber');
const { smartSettle, friendly } = require('webship-js/tests/step-definitions/webship');
const {
  budget, exactly, tidy, open, pageTitle, notices, actOrExplain, waitForValue, typeInEditor, whoAmI, resolveUser,
  managerPage, managerContexts, mailboxName, findConversations, conversationNamed, remember, deleteConversation,
  startConversation, mailboxId,
} = require('./freescout-helpers');

/** FreeScout's statuses, by the name its menu gives them, and their number. */
const STATUSES = { active: 1, pending: 2, closed: 3, spam: 4 };

/** The conversation on screen, or a friendly error. */
function current(world) {
  const c = world.freescout && world.freescout.conversation;
  if (!c) throw friendly({ message: 'No conversation is open.', hint: 'Open one first with When I open the conversation "…".' });
  return c;
}

/** Open a conversation's page and wait for its thread. */
async function showConversation(world, conversation) {
  world.freescout = Object.assign(world.freescout || {}, { conversation });
  await open(world, `/conversation/${conversation.id}`).catch(async () => { await world.page.waitForTimeout(1000); await open(world, `/conversation/${conversation.id}`); });
  await world.page.locator('.thread, body').first().waitFor({ state: 'attached', timeout: budget(world) }).catch(() => {});
}

/** The assignee and the status buttons of the conversation on screen ("Anyone", "Me", a name; "Active" …). */
async function infoButtons(world) {
  return (await world.page.locator('button.conv-info-val').allInnerTexts()).map(tidy);
}

/** The thread on screen: each entry's kind (message, reply, note), its author's line and its text. */
async function thread(world) {
  return world.page.$$eval('.thread', (entries) => entries.map((e) => {
    const kind = e.classList.contains('thread-type-customer') ? 'message' : e.classList.contains('thread-type-message') ? 'reply'
      : e.classList.contains('thread-type-note') ? 'note' : 'other';
    return { kind, text: e.innerText.replace(/\s+/g, ' ').trim() };
  }).filter((e) => e.kind !== 'other'));
}

/** Does an entry's text start with a person: by name, or as "you" when the person is the session's user. */
function byPerson(entryText, who, sessionFirst) {
  const t = entryText.toLowerCase();
  const w = who.toLowerCase();
  if (t.startsWith(w + ' ') || t === w) return true;
  return t.startsWith('you ') && !!sessionFirst && w.split(' ')[0] === sessionFirst.toLowerCase();
}

/** Submit a reply or a note block and wait for the site's answer (it returns to the folder with a notice). */
async function submitBlock(world) {
  await Promise.all([
    world.page.waitForNavigation({ timeout: budget(world) * 2 }).catch(() => {}),
    world.page.locator('.btn-reply-submit:visible').first().click(),
  ]);
  return (await waitForValue(() => notices(world.page), (n) => n.length > 0, budget(world))).value || [];
}

// ---------------------------------------------------------------------------
// Test content
// ---------------------------------------------------------------------------

/**
 * Start a conversation in a mailbox (the one of cucumber.js unless the step names one) as the managing user, through the
 * mailbox's "New Conversation" form, to an address of its own: active and assigned to nobody, as a customer's new
 * conversation is. A conversation of the subject left by a stopped run goes first. It goes after the scenario.
 *
 * Example #1: Given there is a conversation "Webship test reply"
 * Example #2: Given there is a conversation "Webship test sales" in the mailbox "Webship Sales"
 * Example #3: And there is a conversation "Webship test status"
 * Example #4: Given there is a conversation "Webship test list" in the mailbox "Webship Support"
 * Example #5: Given there is a conversation "Webship test work"
 *
 */
Given(/^there is a conversation "([^"]*)"(?: in the mailbox "([^"]*)")?$/, async function (subject, which) {
  for (const old of await findConversations(this, subject)) await deleteConversation(this, old);
  remember(this, subject);
  const page = await managerPage(this);
  const id = await mailboxId(this, page, mailboxName(this, which));
  await actOrExplain('start the conversation', subject, () => startConversation(this, page, { mailboxId: id, to: 'webship.test@example.com', subject, status: STATUSES.active, assignee: -1 }),
    'The mailbox\'s "New Conversation" form (To, Subject, the message and "Send") made it.');
  const found = await waitForValue(() => findConversations(this, subject), (l) => l.length > 0, budget(this));
  if (!found.ok) throw friendly({ message: `The conversation "${subject}" was started, but the managing user does not find it.`, hint: 'The managing user must work the mailbox.' });
  this.freescout = Object.assign(this.freescout || {}, { conversation: found.value[0] });
});

/**
 * Make sure there is no conversation of the subject: one there is deleted, as the managing user.
 *
 * Example #1: Given there is no conversation "Webship test new"
 * Example #2: Given there is no conversation "Webship test started"
 * Example #3: And there is no conversation "Webship test new"
 * Example #4: Then there is no conversation "Webship test new"
 * Example #5: Given there is no conversation "Webship test started"
 *
 */
Given(/^there is no conversation "([^"]*)"$/, async function (subject) {
  for (const old of await findConversations(this, subject)) await deleteConversation(this, old);
});

// ---------------------------------------------------------------------------
// Starting a conversation
// ---------------------------------------------------------------------------

/**
 * Start a conversation as the session's user through a mailbox's "New Conversation" form (the mailbox of cucumber.js
 * unless the step names one), to an address. It goes after the scenario.
 *
 * Example #1: When I start a conversation "Webship test started" with "webship.customer@example.com"
 * Example #2: When I start a conversation "Webship test started" with "webship.customer@example.com" with the message "The page title shows the old name."
 * Example #3: When I start a conversation "Webship test sales" with "webship.buyer@example.com" in the mailbox "Webship Sales"
 * Example #4: And we start a conversation "Webship test started" with "webship.customer@example.com"
 * Example #5: When start a conversation "Webship test started" with "webship.customer@example.com"
 *
 */
When(/^(I |we )*start a conversation "([^"]*)" with "([^"]*)"(?: in the mailbox "([^"]*)")?(?: with the message "([^"]*)")?$/, async function (pronounCase, subject, to, which, message) {
  remember(this, subject);
  const id = await mailboxId(this, this.page, mailboxName(this, which));
  await actOrExplain('start the conversation', subject, () => startConversation(this, this.page, { mailboxId: id, to, subject, message }),
    'The mailbox\'s "New Conversation" form has To (type the address, then Enter), Subject, the message and "Send"; it answers "Email Sent".');
  const found = await waitForValue(() => findConversations(this, subject), (l) => l.length > 0, budget(this));
  if (found.ok) this.freescout = Object.assign(this.freescout || {}, { conversation: found.value[0] });
});

// ---------------------------------------------------------------------------
// One conversation
// ---------------------------------------------------------------------------

/**
 * Open a conversation by its subject (found by the managing user).
 *
 * Example #1: When I open the conversation "Webship test reply"
 * Example #2: When I open the conversation "The login page does not keep the user name"
 * Example #3: And we open the conversation "Exported reports have no date"
 * Example #4: Given I open the conversation "Webship test status"
 * Example #5: When open the conversation "The upload error page has no way back"
 *
 */
When(/^(I |we )*open the conversation "([^"]*)"$/, async function (pronounCase, subject) {
  const c = await conversationNamed(this, subject);
  await showConversation(this, c);
  if (/Access denied/i.test(await pageTitle(this))) throw friendly({ message: `The site refused the conversation "${subject}" (#${c.number}): Access denied.`, hint: 'To assert a refusal, use Then I should be refused the conversation "…" (and @js-off: the site answers 403).' });
});

/**
 * Reply to the open conversation: its "Reply" and "Send Reply" (mailed to the customer; the conversation becomes
 * pending, as the reply's form says by default).
 *
 * Example #1: When I reply "Checked on the test site" to the conversation
 * Example #2: When I reply "It happens in every browser" to the conversation
 * Example #3: And we reply "Fixed in the export" to the conversation
 * Example #4: When I reply "Thank you" to the conversation
 * Example #5: When reply "Checked on the test site" to the conversation
 *
 */
When(/^(I |we )*reply "([^"]*)" to the conversation$/, async function (pronounCase, text) {
  const c = current(this);
  await actOrExplain('reply to the conversation', text, async () => {
    await this.page.locator('.conv-reply').first().click();
    await typeInEditor(this, '.conv-reply-block:not(.hidden)', text);
    await submitBlock(this);
  }, 'The conversation\'s Reply opens a rich text box and "Send Reply"; the site answers in the folder with "Email Sent".');
  await smartSettle(this.page, 1000);
  await showConversation(this, c);
});

/**
 * Add a note to the open conversation: its "Note" and "Add Note" (the users see it; the customer is not mailed).
 *
 * Example #1: When I add the note "The form forgets the field" to the conversation
 * Example #2: When I add the note "Seen again today" to the conversation
 * Example #3: And we add the note "Only the team sees this" to the conversation
 * Example #4: When I add the note "Waiting for the customer" to the conversation
 * Example #5: When add the note "Checked" to the conversation
 *
 */
When(/^(I |we )*add the note "([^"]*)" to the conversation$/, async function (pronounCase, text) {
  const c = current(this);
  await actOrExplain('add the note', text, async () => {
    await this.page.locator('.conv-add-note').first().click();
    await typeInEditor(this, '.conv-reply-block:not(.hidden)', text);
    await submitBlock(this);
  }, 'The conversation\'s Note opens a rich text box and "Add Note"; the site answers in the folder with "Note added".');
  await smartSettle(this.page, 1000);
  await showConversation(this, c);
});

/**
 * Set the status of the open conversation with its status menu (Active, Pending, Closed, Spam).
 *
 * Example #1: When I set the status of the conversation to "Closed"
 * Example #2: When I set the status of the conversation to "Pending"
 * Example #3: And we set the status of the conversation to "Active"
 * Example #4: When I set the status of the conversation to "Spam"
 * Example #5: When set the status of the conversation to "Closed"
 *
 */
When(/^(I |we )*set the status of the conversation to "([^"]*)"$/, async function (pronounCase, status) {
  const c = current(this);
  const n = STATUSES[status.toLowerCase()];
  if (!n) throw friendly({ message: `"${status}" is not a status of a conversation.`, hint: 'The statuses: Active, Pending, Closed, Spam.' });
  await actOrExplain('set the status of the conversation to', status, async () => {
    await this.page.locator('button.conv-info-val').nth(1).click();
    await Promise.all([
      this.page.waitForNavigation({ timeout: budget(this) * 2 }).catch(() => {}),
      this.page.locator(`[data-status="${n}"]:visible`).first().click(),
    ]);
  }, 'The conversation\'s status button opens a menu of the statuses; the site answers in the folder with "Status updated".');
  await smartSettle(this.page, 1000);
  await showConversation(this, c);
});

/**
 * Assign the open conversation with its assignee menu: a user by the name the site shows, "Me" or "Anyone" (nobody).
 *
 * Example #1: When I assign the conversation to "Owner Test"
 * Example #2: When I assign the conversation to "Me"
 * Example #3: And we assign the conversation to "Anyone"
 * Example #4: When I assign the conversation to "Developer Test"
 * Example #5: When assign the conversation to "Owner Test"
 *
 */
When(/^(I |we )*assign the conversation to "([^"]*)"$/, async function (pronounCase, who) {
  const c = current(this);
  await actOrExplain('assign the conversation to', who, async () => {
    await this.page.locator('button.conv-info-val').nth(0).click();
    const item = this.page.locator('[data-user_id]:visible').filter({ hasText: exactly(who) }).first();
    if (!(await item.count())) {
      const offered = (await this.page.locator('[data-user_id]:visible').allInnerTexts()).map(tidy).filter(Boolean);
      throw new Error(`the assignee menu offers no "${who}" (${offered.join(', ')})`);
    }
    await Promise.all([
      this.page.waitForResponse((r) => /conversation\/ajax/.test(r.url()), { timeout: budget(this) }).catch(() => {}),
      item.click(),
    ]);
  }, 'The conversation\'s assignee button opens a menu: Anyone, Me, and the users who work the mailbox.');
  await smartSettle(this.page, 1000);
  await showConversation(this, c);
});

/**
 * Assert the status of the open conversation.
 *
 * Example #1: Then the status of the conversation should be "Active"
 * Example #2: Then the status of the conversation should be "Closed"
 * Example #3: And the status of the conversation should be "Pending"
 * Example #4: Then the status of the conversation should be "Active"
 * Example #5: Then the status of the conversation should be "Spam"
 *
 */
Then(/^the status of the conversation should be "([^"]*)"$/, async function (status) {
  current(this);
  const result = await waitForValue(() => infoButtons(this), (b) => exactly(status).test(b[1] || ''), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the conversation to be "${status}", but it is "${(result.value || [])[1] || 'not shown'}".`, hint: 'The conversation\'s status button shows its status.' });
});

/**
 * Assert who the open conversation is assigned to (the name the site shows; "Me" for the session's user), or that
 * nobody is ("Anyone").
 *
 * Example #1: Then the conversation should be assigned to "Owner Test"
 * Example #2: Then the conversation should be assigned to "Developer Test"
 * Example #3: And the conversation should not be assigned
 * Example #4: Then the conversation should be assigned to "Me"
 * Example #5: Then the conversation should not be assigned
 *
 */
Then(/^the conversation should (?:be assigned to "([^"]*)"|not be assigned)$/, async function (who) {
  current(this);
  const first = await whoAmI(this);
  const test = (b) => {
    const shown = b[0] || '';
    if (!who) return /^Anyone$/i.test(shown);
    if (exactly(who).test(shown)) return true;
    return /^Me$/i.test(shown) && !!first && who.toLowerCase().split(' ')[0] === first.toLowerCase();
  };
  const result = await waitForValue(() => infoButtons(this), test, budget(this));
  if (!result.ok) {
    const shown = (result.value || [])[0] || 'not shown';
    throw friendly({ message: who ? `Expected the conversation to be assigned to ${who}, but it is "${shown}".` : `Expected nobody to be assigned the conversation, but it is ${shown}.`, hint: 'The assignee button shows "Anyone" for nobody, "Me" for the session\'s user, else the user\'s name.' });
  }
});

/**
 * Assert the open conversation's thread shows an entry that holds the text: a reply (a user's), a note, or a message
 * (the customer's), by the person of that name ("you" stands for the session's user).
 *
 * Example #1: Then the conversation should show the reply "Checked on the test site" by "Developer Test"
 * Example #2: Then the conversation should show the note "The session cookie is set too late." by "Owner Test"
 * Example #3: And the conversation should show the message "After a wrong password the form is empty again." by "Customer Test"
 * Example #4: Then the conversation should show the reply "Reproduced on the test site." by "Developer Test"
 * Example #5: Then the conversation should show the note "Looked at it" by "Developer Test"
 *
 */
Then(/^the conversation should show the (reply|note|message) "([^"]*)" by "([^"]*)"$/, async function (kind, text, who) {
  current(this);
  const first = await whoAmI(this);
  const result = await waitForValue(() => thread(this), (list) => list.some((e) => e.kind === kind && e.text.includes(text) && byPerson(e.text, who, first)), budget(this));
  if (!result.ok) {
    const seen = (result.value || []).map((e) => `${e.kind}: ${e.text.slice(0, 120)}`).join('; ');
    throw friendly({ message: `Expected the conversation's thread to show the ${kind} "${text}" by ${who}${seen ? `, but it shows ${seen}` : ''}.`, hint: 'The thread shows the customer\'s messages, the users\' replies and the notes, each with its author\'s name ("you" for the session\'s user).' });
  }
});

/**
 * Open a conversation by its subject (found by the managing user) and assert that the site refuses it to the session
 * ("Access denied", status 403: give the scenario @js-off).
 *
 * Example #1: Then I should be refused the conversation "The release checklist of the site"
 * Example #2: Then we should be refused the conversation "Webship test sales"
 * Example #3: And I should be refused the conversation "The release checklist of the site"
 * Example #4: But I should be refused the conversation "Exported reports have no date"
 * Example #5: Then should be refused the conversation "The release checklist of the site"
 *
 */
Then(/^(I |we )*should be refused the conversation "([^"]*)"$/, async function (pronounCase, subject) {
  const c = await conversationNamed(this, subject);
  await showConversation(this, c);
  const result = await waitForValue(() => pageTitle(this), (t) => /Access denied/i.test(t), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the conversation #${c.number} ("${subject}") to be refused, but the page is "${result.value}".`, hint: 'The site refuses a conversation of a mailbox the user does not work ("Access denied").' });
});

// ---------------------------------------------------------------------------
// After a scenario
// ---------------------------------------------------------------------------

// The conversations a scenario made, deleted by the managing user with the site's own Delete. A failure to remove one is
// reported but does not fail the scenario; the Workspace's --tidy removes what is left.
After(async function () {
  const made = this.freescout && this.freescout.made;
  if (!made || !made.size) return;
  for (const subject of made) {
    try {
      for (const c of await findConversations(this, subject)) await deleteConversation(this, c);
    } catch (err) { console.warn(`The conversation "${subject}" a scenario made could not be removed: ${err.message}`); }
  }
  made.clear();
});

AfterAll(async function () {
  await managerContexts.dispose();
});

