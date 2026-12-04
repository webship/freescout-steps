'use strict';

// List step definitions: a mailbox's folders (Unassigned, Mine, Assigned, Closed, …) and the search. A list shows the
// conversations the session may see.

const { When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, tidy, open, waitForValue, mailboxName, mailboxId, readRows } = require('./freescout-helpers');

/**
 * Open a folder of a mailbox (the mailbox of cucumber.js unless the step names one) by the name its menu gives it:
 * Unassigned, Mine, Starred, Assigned, Closed, Spam.
 *
 * Example #1: When I open the folder "Unassigned"
 * Example #2: When I open the folder "Mine" of the mailbox "Webship Support"
 * Example #3: And we open the folder "Closed"
 * Example #4: Given I open the folder "Assigned"
 * Example #5: When open the folder "Unassigned" of the mailbox "Webship Sales"
 *
 */
When(/^(I |we )*open the folder "([^"]*)"(?: of the mailbox "([^"]*)")?$/, async function (pronounCase, folder, which) {
  const id = await mailboxId(this, this.page, mailboxName(this, which));
  await open(this, `/mailbox/${id}`);
  const links = await this.page.$$eval(`a[href*="/mailbox/${id}/"]`, (a) => a.map((x) => ({ text: x.textContent.replace(/\s+/g, ' ').trim(), href: x.getAttribute('href') })));
  const hit = links.find((l) => new RegExp(`^${folder.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\d*$`, 'i').test(l.text));
  if (!hit) throw friendly({ message: `The mailbox has no folder "${folder}".`, hint: `Its folders: ${[...new Set(links.map((l) => l.text.replace(/\s*\d+$/, '')))].join(', ') || 'none'}.` });
  await open(this, hit.href);
});

/**
 * Search the conversations with the site's search (the mailboxes the session works).
 *
 * Example #1: When I search for "export"
 * Example #2: When I search for "user name"
 * Example #3: And we search for "checklist"
 * Example #4: When I search for "Webship nothing matches this"
 * Example #5: When search for "upload"
 *
 */
When(/^(I |we )*search for "([^"]*)"$/, async function (pronounCase, words) {
  await open(this, `/search?q=${encodeURIComponent(words)}`);
});

/**
 * Assert the list on screen shows a conversation by its subject, or does not.
 *
 * Example #1: Then the conversation list should show "Exported reports have no date"
 * Example #2: Then the conversation list should not show "The release checklist of the site"
 * Example #3: And the conversation list should show "Webship test list"
 * Example #4: But the conversation list should not show "Attachments larger than 2 MB fail"
 * Example #5: Then the conversation list should show "The login page does not keep the user name"
 *
 */
Then(/^the conversation list should( not)? show "([^"]*)"$/, async function (notCase, subject) {
  const result = await waitForValue(() => readRows(this.page), (rows) => rows.some((r) => r.subject === subject) === !notCase, budget(this));
  if (!result.ok) {
    const subjects = (result.value || []).map((r) => `"${r.subject}"`);
    throw friendly({
      message: notCase ? `Expected the conversation list not to show "${subject}", but it does.` : `Expected the conversation list to show "${subject}", but it shows ${subjects.length ? subjects.join(', ') : 'no conversation'}.`,
      hint: 'A list shows the conversations of the mailboxes the session works; a folder shows its own (Unassigned leaves out an assigned one, Closed lists the closed ones).',
    });
  }
});

/**
 * Assert the list on screen has no conversation ("There are no conversations here").
 *
 * Example #1: Then the conversation list should be empty
 * Example #2: And the conversation list should be empty
 * Example #3: Then the conversation list should be empty
 * Example #4: But the conversation list should be empty
 * Example #5: Then the conversation list should be empty
 *
 */
Then(/^the conversation list should be empty$/, async function () {
  const result = await waitForValue(() => readRows(this.page), (rows) => rows.length === 0, budget(this));
  if (!result.ok) {
    throw friendly({ message: `Expected the conversation list to be empty, but it shows ${result.value.map((r) => `"${r.subject}"`).join(', ')}.`, hint: 'An empty list says "There are no conversations here".' });
  }
  const said = tidy(await this.page.locator('body').innerText().catch(() => ''));
  if (!/There are no conversations here/i.test(said)) throw friendly({ message: 'The list has no row, but the page does not say "There are no conversations here".', hint: 'Open a folder or a search first.' });
});
