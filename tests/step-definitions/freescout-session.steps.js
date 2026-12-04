'use strict';

// Session step definitions: logging in with the users registry, the login form and its refusal, logging out, who the
// session is, and a refusal of the site (its "Access denied" page).
//
// The other step files: freescout-conversations.steps.js (test content, a new conversation, one conversation and what
// a person does on it, what a user may not see) and freescout-lists.steps.js (a mailbox's folders, the search).

const { Given, When, Then } = require('@cucumber/cucumber');
const { friendly } = require('webship-js/tests/step-definitions/webship');
const { budget, tidy, open, pageTitle, waitForValue, resolveUser, whoAmI, isAccount, dropSession, submitLogin, signInAs } = require('./freescout-helpers');

/**
 * Log in with an account of the users registry in cucumber.js (`worldParameters.users`), by its handle, and make sure
 * the session is that account's. The first time in a run the account goes through the login form; after that its
 * session is put back.
 *
 * Example #1: Given I am a logged in user with the "developer" user
 * Example #2: Given I am a logged in user with the "owner" user
 * Example #3: Given we are a logged in user with the "sales" user
 * Example #4: And I am a logged in user with the "developer" user
 * Example #5: When I am a logged in user with the "owner" user
 *
 */
Given(/^(I am|we are) a logged in user with the "([^"]*)" user$/, async function (pronounCase, handle) {
  await signInAs(this, handle);
});

/**
 * Log in through the form with the email address and the password of an account of the users registry, and assert
 * nothing: the step to use when the scenario is about the login itself.
 *
 * Example #1: When I log in with the "developer" user
 * Example #2: When I log in with the "owner" user
 * Example #3: When we log in with the "sales" user
 * Example #4: And I log in with the "developer" user
 * Example #5: When log in with the "owner" user
 *
 */
When(/^(I |we )*log in with the "([^"]*)" user$/, async function (pronounCase, handle) {
  const user = resolveUser(this, handle);
  await dropSession(this);
  await submitLogin(this, user.username, user.password);
});

/**
 * Fill in the login form with an email address and a password as typed in the step, and submit it. It asserts nothing.
 *
 * Example #1: When I log in as "developer@example.com" with the password "not-the-right-password"
 * Example #2: When I log in as "nobody@example.com" with the password "whatever"
 * Example #3: When we log in as "sales@example.com" with the password "wrong"
 * Example #4: And I log in as "owner@example.com" with the password "wrong-password"
 * Example #5: When log in as "developer@example.com" with the password "x"
 *
 */
When(/^(I |we )*log in as "([^"]*)" with the password "([^"]*)"$/, async function (pronounCase, email, password) {
  await dropSession(this);
  await submitLogin(this, email, password);
});

/**
 * Forget the browser's session: a visitor.
 *
 * Example #1: Given I am not logged in
 * Example #2: Given we are not logged in
 * Example #3: And I am not logged in
 * Example #4: When I am not logged in
 * Example #5: Given I am not logged in
 *
 */
Given(/^(I am|we are) not logged in$/, async function (pronounCase) {
  await dropSession(this);
});

/**
 * Log out through the site (the account menu's "Log Out"), and wait until the session is a visitor's.
 *
 * Example #1: When I log out
 * Example #2: When we log out
 * Example #3: And I log out
 * Example #4: Then I log out
 * Example #5: When log out
 *
 */
When(/^(I |we )*log out$/, async function (pronounCase) {
  if (!(await whoAmI(this))) return;
  await open(this, '/');
  await this.page.locator('a.dropdown-toggle-account').first().click();
  await Promise.all([this.page.waitForURL(/\/login/, { timeout: budget(this) }).catch(() => {}), this.page.locator('a', { hasText: /^\s*Log Out\s*$/ }).first().click()]);
  const result = await waitForValue(() => whoAmI(this), (w) => !w, budget(this));
  if (!result.ok) throw friendly({ message: 'Logged out, but the session is still an account\'s.', hint: 'The account menu (the user\'s name in the header) has "Log Out".' });
});

/**
 * Assert who the session is: an account's full name or first name (the header shows the first name), or a handle of the
 * users registry.
 *
 * Example #1: Then I should be logged in as "Developer Test"
 * Example #2: Then I should be logged in as "owner"
 * Example #3: And I should be logged in as "Developer"
 * Example #4: Then we should be logged in as "sales"
 * Example #5: Then should be logged in as "Owner Test"
 *
 */
Then(/^(I |we )*should be logged in as "([^"]*)"$/, async function (pronounCase, who) {
  const users = (this.parameters && this.parameters.users) || {};
  const user = users[who] ? resolveUser(this, who) : { name: who, username: who };
  const result = await waitForValue(() => whoAmI(this), (first) => isAccount(first, user), budget(this));
  if (!result.ok) {
    throw friendly({
      message: result.value ? `Expected the session to be "${who}", but it is "${result.value}".` : `Expected the session to be "${who}", but nobody is logged in.`,
      hint: 'The header shows the user\'s first name ("Developer").',
    });
  }
});

/**
 * Assert that nobody is logged in.
 *
 * Example #1: Then I should not be logged in
 * Example #2: Then we should not be logged in
 * Example #3: And I should not be logged in
 * Example #4: But I should not be logged in
 * Example #5: Then should not be logged in
 *
 */
Then(/^(I |we )*should not be logged in$/, async function (pronounCase) {
  const result = await waitForValue(() => whoAmI(this), (w) => !w, budget(this));
  if (!result.ok) throw friendly({ message: `Expected nobody to be logged in, but the session is "${result.value}"'s.`, hint: 'Use Given I am not logged in, or log out first.' });
});

/**
 * Assert that the login just submitted was refused with a message ("These credentials do not match our records.").
 *
 * Example #1: Then the login should be refused with "These credentials do not match our records."
 * Example #2: Then the login should be refused with "do not match"
 * Example #3: And the login should be refused with "These credentials do not match our records."
 * Example #4: Then the login should be refused with "credentials"
 * Example #5: Then the login should be refused with "These credentials do not match our records."
 *
 */
Then(/^the login should be refused with "([^"]*)"$/, async function (text) {
  const read = async () => tidy(await this.page.locator('.help-block, .alert').allInnerTexts().then((t) => t.join(' ')).catch(() => ''));
  const result = await waitForValue(read, (v) => v.toLowerCase().includes(text.toLowerCase()), budget(this));
  if (!result.ok || !/\/login/.test(this.page.url())) {
    throw friendly({
      message: `Expected the login to be refused with "${text}", but the page ("${await pageTitle(this)}") does not say so (${this.page.url()}).`,
      hint: 'Use it right after "I log in as … with the password …". A login that worked shows no refusal.',
    });
  }
});

/**
 * Assert that the site refused the last page with a message: its "Access denied" page (status 403, so give the
 * scenario @js-off), or a message on the page.
 *
 * Example #1: Then I should be refused with "Access denied"
 * Example #2: Then we should be refused with "Access denied"
 * Example #3: And I should be refused with "Access denied"
 * Example #4: But I should be refused with "Access denied"
 * Example #5: Then should be refused with "Access denied"
 *
 */
Then(/^(I |we )*should be refused with "([^"]*)"$/, async function (pronounCase, text) {
  const read = async () => `${await pageTitle(this)} ${tidy(await this.page.locator('body').innerText({ timeout: 1000 }).catch(() => ''))}`;
  const result = await waitForValue(read, (v) => v.toLowerCase().includes(text.toLowerCase()), budget(this));
  if (!result.ok) throw friendly({ message: `Expected the site to refuse with "${text}", but the page "${await pageTitle(this)}" does not say so.`, hint: 'The site answers a conversation or a mailbox the user may not open with "Access denied".' });
});
