<p align="center"><img src="https://raw.githubusercontent.com/webship/freescout-steps/2.0.x/assets/logo.png" alt="FreeScout logo" width="200"></p>

# freescout-steps

[![Test](https://github.com/webship/freescout-steps/actions/workflows/test.yml/badge.svg)](https://github.com/webship/freescout-steps/actions/workflows/test.yml)

<!-- links:start -->
**Links:** [npm](https://www.npmjs.com/package/@webship-js/freescout-steps) · [GitHub](https://github.com/webship/freescout-steps) · [Issues](https://github.com/webship/freescout-steps/issues) · [Releases](https://github.com/webship/freescout-steps/releases) · [Docs](https://webship.co/docs/webship-js/2.0.x/freescout-step-definitions) · [Webship-js](https://webship.co/docs/webship-js/2.0.x)
<!-- links:end -->

Cucumber step definitions for testing FreeScout, the open-source help desk and shared mailbox, with
[webship-js](https://webship.co/docs/webship-js/2.0.x), a BDD browser automation harness built on Playwright and
Cucumber-js. The pack covers what the users of a help desk do:

- **logging in and out**: a user of the users registry by its handle (FreeScout logs in with the email address), the
  login form, a refused login, who the session is, logging out;
- **starting a conversation**: a mailbox's "New Conversation" form, to a customer's address;
- **one conversation**: a reply, a note, its status (Active, Pending, Closed, Spam) and its assignee, each through
  FreeScout's own buttons and menus; and what its page shows: its status, its assignee and its thread (the customer's
  messages, the users' replies, the notes);
- **the lists**: a mailbox's folders (Unassigned, Mine, Assigned, Closed …) and the search;
- **what a user may not see**: a conversation of a mailbox the user does not work ("Access denied").

FreeScout's API is a paid module, so the steps make and remove their test content the way a person does, in a browser
session of its own as the managing user: a conversation started with the mailbox's "New Conversation" form, and
deleted after the scenario with FreeScout's own Delete. The Webship Workspace's `cmd-tools-freescout-cli.sh <site>
--tidy`, or the build script's `TIDY_ONLY=1`, removes what a stopped run left (its conversations, and the customers they
made).

No step phrase names the platform: a scenario reads `When I add the note "…" to the conversation` and
`Then I should be refused the conversation "…"`.

CI builds a real FreeScout site with [DDEV](https://ddev.com) on the runner (FreeScout 1.8.253 at a pinned commit, set
up with FreeScout's own install steps, on Apache, PHP 8.3 and MariaDB 11.4, with the accounts of the suite and the
sample conversations), runs the whole suite against it twice on every push and pull request, removes what each run left
and checks the site then holds what it held before, then runs the assertions that must fail; see
[The test site](#the-test-site) and [`.github/workflows/test.yml`](.github/workflows/test.yml).

## Logging in first

Every scenario starts by logging in, so these are the steps to know first:

| Step | What it does |
| --- | --- |
| `Given I am a logged in user with the "developer" user` | Logs in as an account of the users registry, by its handle. The first time in a run through the form, then its session is put back |
| `When I log in with the "developer" user` | Fills and submits the login form with the account's email address and password, and asserts nothing: for scenarios about the login itself |
| `When I log in as "developer@example.com" with the password "wrong"` | The login form, with an email address and a password as typed |
| `Given I am not logged in` | The browser forgets its session |
| `When I log out` | Logs out through the account menu's "Log Out", and waits until the session is a visitor's |
| `Then I should be logged in as "Developer Test"` | The session is the account's: its name (the header shows the first name), or a handle |
| `Then I should not be logged in` | The session is a visitor's |
| `Then the login should be refused with "These credentials do not match our records."` | The login was refused with that message |
| `Then I should be refused with "Access denied"` | The site refused the last page with that message |

```gherkin
Scenario: A user logs in through the form and out again
  Given I am not logged in
  When I log in with the "developer" user
  Then I should be logged in as "Developer Test"
  When I log out
  Then I should not be logged in
```

## From nothing to a green run

What the machine needs: Docker, [DDEV](https://ddev.com), git, python3, and Node.js 24 or later with npm. FreeScout and
its database run in DDEV's containers.

**1. The site.** The pack's own build script (the one CI runs) makes the site in a DDEV project: FreeScout 1.8.253 at
the commit it pins (`aef194057f86`), FreeScout's own install steps, the mailboxes Webship Support and Webship Sales, the
three accounts of [Test users](#test-users) and the sample conversations (see [The test site](#the-test-site)).

```bash
git clone https://github.com/webship/freescout-steps.git
SITE_DIR="$PWD/freescout-site" freescout-steps/.github/scripts/build-ddev-site.sh
```

The site answers at `https://freescoutsteps.ddev.site`. In the
[Webship Workspace](https://github.com/webship/workspace) (container-based, DDEV by default), its FreeScout plugin
builds the same site in a sites folder, on DDEV, Docker Compose, Podman or Kubernetes, and wires this pack into the
testing setup of the site:

```bash
bash core/scripts/plugins.sh --require @webship.co/workspace-freescout
bash core/scripts/plugins.sh --activate freescout --with-needs
bash core/scripts/plugins.sh --install freescout --with-needs
bash dev/cmd-freescout-project.sh helpdesk --install --add-users --sample-content
bash dev/cmd-tools-testing.sh helpdesk --run
```

**2. A test project.**

```bash
mkdir helpdesk-tests && cd helpdesk-tests
npm init -y
npm install --save-dev webship-js @webship-js/freescout-steps
npx init-webship-js
```

**3. `cucumber.js`.** Add the pack's step definitions after webship-js's own, and give the world its parameters:

```javascript
require: [
  'node_modules/webship-js/tests/step-definitions/**/*.js',
  'node_modules/@webship-js/freescout-steps/tests/step-definitions/**/*.js',
],
tags: process.env.CUCUMBER_TAGS || 'not @wip and not @must-fail',
worldParameters: {
  launchUrl: process.env.LAUNCH_URL || 'https://freescoutsteps.ddev.site',
  // The user that makes and removes test content in a browser session of its own: one that works every mailbox.
  manager: process.env.MANAGER || 'owner',
  // The mailbox a step works in when it names none.
  mailbox: process.env.MAILBOX || 'Webship Support',
  users: {
    owner: { username: 'owner@example.com', password: process.env.FREESCOUT_OWNER_PASSWORD, name: 'Owner Test' },
    developer: { username: 'developer@example.com', password: process.env.FREESCOUT_DEVELOPER_PASSWORD, name: 'Developer Test' },
    sales: { username: 'sales@example.com', password: process.env.FREESCOUT_SALES_PASSWORD, name: 'Sales Test' },
  },
  // … webship-js's own parameters (minWaitTime, screenshot, javascript …)
},
```

This repository's own [`cucumber.js`](cucumber.js) is a whole example.

**4. Run.**

```bash
npx cucumber-js                                          # every feature
npx cucumber-js tests/features/conversations.feature     # one feature
CUCUMBER_TAGS=@permissions npx cucumber-js               # one tag
```

## Install

```bash
npm install --save-dev webship-js @webship-js/freescout-steps
```

Then add its steps to `cucumber.js`, after those of webship-js, as in [From nothing to a green run](#from-nothing-to-a-green-run).

In the [Webship Workspace](https://webship.co/docs/webship-workspace/1.0.x) (container-based, DDEV by default), the [`@webship.co/workspace-freescout`](https://webship.co/docs/webship-workspace/1.0.x/plugins/freescout) plugin builds a site and wires this pack into its tests: see [its Install section](https://github.com/webship/workspace-freescout#install).

## Steps

### Test content

| Step | What it does |
| --- | --- |
| `Given there is a conversation "Webship test reply"` | The managing user starts a conversation in the mailbox of `cucumber.js` (`in the mailbox "Webship Sales"` for another), to an address of its own. A conversation of the subject left by a stopped run goes first; it goes after the scenario |
| `Given there is no conversation "Webship test new"` | Deletes any conversation of that subject, as the managing user |

### Starting a conversation

| Step | What it does |
| --- | --- |
| `When I start a conversation "Webship test started" with "webship.customer@example.com"` | The mailbox's "New Conversation" form, as the session's user: To, Subject, the message (`with the message "…"`) and "Send"; `in the mailbox "…"` for another mailbox. It goes after the scenario |

### One conversation

| Step | What it does |
| --- | --- |
| `When I open the conversation "Exported reports have no date"` | Opens a conversation by its subject |
| `When I reply "…" to the conversation` | Its "Reply" and "Send Reply" (mailed to the customer; the conversation becomes Pending, as the reply's form says by default) |
| `When I add the note "…" to the conversation` | Its "Note" and "Add Note": the users see it, the customer is not mailed |
| `When I set the status of the conversation to "Closed"` | Its status menu: Active, Pending, Closed, Spam |
| `When I assign the conversation to "Developer Test"` | Its assignee menu: a user by name, "Me", or "Anyone" (nobody) |
| `Then the status of the conversation should be "Active"` | Its status |
| `Then the conversation should be assigned to "Developer Test"` | Its assignee (`should not be assigned` for nobody) |
| `Then the conversation should show the note "…" by "Owner Test"` | An entry of its thread: `the reply`, `the note` or `the message` (the customer's), by its author |

### The lists

| Step | What it does |
| --- | --- |
| `When I open the folder "Unassigned"` | A folder of the mailbox of `cucumber.js`: Unassigned, Mine, Starred, Assigned, Closed, Spam; `of the mailbox "…"` for another |
| `When I search for "export"` | The site's search (the mailboxes the user works) |
| `Then the conversation list should show "…"` | A conversation of the list on screen, by its subject (`should not show` for the opposite) |
| `Then the conversation list should be empty` | No conversation ("There are no conversations here") |

### What a user may not see

| Step | What it does |
| --- | --- |
| `Then I should be refused the conversation "…"` | The site refuses the conversation: "Access denied" to a user who does not work its mailbox (status 403: tag the scenario `@js-off`) |
| `Then I should be refused with "Access denied"` | The site refused the last page |

```gherkin
@js-off
Scenario: A conversation of a mailbox the user does not work
  Given I am a logged in user with the "developer" user
  Then I should be refused the conversation "The release checklist of the site"
```

## Rules of a suite

- Log in by a handle of the users registry; never write a password into a feature.
- Never create or delete an account or a mailbox in a suite: they are configuration, made by the build of the site.
- Change only what the scenario made: a reply, a note, a status and an assignee go on a conversation of
  `Given there is a conversation "…"` or one the scenario started, which goes after it. The sample conversations are
  read only.
- Name test content "Webship test …": the Workspace's `cmd-tools-freescout-cli.sh <site> --tidy` (or the build script's
  `TIDY_ONLY=1`) removes it, and the customers a test made (`webship.…@example.com`).
- Refuse the login of an account the next scenarios do not log in as (the session feature uses `nobody@example.com`).

## What FreeScout does that a suite meets

- **A reply makes the conversation Pending.** The reply's form sets the status, Pending by default, as FreeScout does.
  Set the status after the reply when a scenario needs another.
- **After a reply, a note or a status, FreeScout returns to the folder** with its notice ("Email Sent", "Note added",
  "Status updated"): the steps open the conversation again.
- **The thread names the session's own entries "you".** The steps read "you" as the session's user, so
  `by "Developer Test"` holds for the developer's own note.
- **A user sees only the mailboxes it works**, in the lists, the search and a conversation's page; an administrator
  sees every mailbox. The search covers only the user's mailboxes.
- **The site refuses a conversation with status 403**, which the browser's log reports as an error: a scenario that
  asserts a refusal has `@js-off`.
- **FreeScout's core has no customer login** (its customer portal is a paid module): customers write in by email.

## Users and roles

The accounts this suite signs in as, each with a real role of FreeScout (the build makes them with its own tools).

| User | Role in FreeScout | What they can do |
| --- | --- | --- |
| `owner` | Administrator | Every mailbox, settings |
| `developer` | User (mailbox Support) | Works Support conversations |
| `sales` | User (mailbox Sales) | Works Sales conversations |

Roles as FreeScout documents them: https://github.com/freescout-help-desk/freescout/wiki/FAQ

## Test users

The accounts the features log in as, each with the password `dD.123123ddd`:

| Handle | Email address | Name | Role | Mailboxes |
| --- | --- | --- | --- | --- |
| `owner` | `owner@example.com` | Owner Test | administrator | Every mailbox: the managing user |
| `developer` | `developer@example.com` | Developer Test | user | Webship Support |
| `sales` | `sales@example.com` | Sales Test | user | Webship Sales |

## The test site

`.github/scripts/build-ddev-site.sh` builds it; `COUNTS_ONLY=1` makes it print what the site holds (conversations,
active conversations, messages, replies, notes, users, customers, mailboxes), which CI compares before and after each
run, and `TIDY_ONLY=1` removes what a run left. The mailboxes: Webship Support (the default) and Webship Sales. The
sample conversations:

- "The login page does not keep the user name": Customer Test's, Webship Support, active, assigned to the developer,
  with the developer's reply and the owner's note;
- "Exported reports have no date": Customer Test's, Webship Support, active, unassigned;
- "Attachments larger than 2 MB fail": Customer Test's, Webship Support, closed;
- "The upload error page has no way back": Customer Test's, Webship Support, pending, assigned to the owner;
- "The release checklist of the site": Buyer Test's, Webship Sales, active, assigned to the sales user.

The build makes them with FreeScout's own models, in the web container (`site/freescout-site.php`); the features read
them and never change them.

## The assertions that must fail

`tests/must-fail/` holds scenarios that assert something that is not true on the test site; `npm run test:must-fail`
runs them and checks that each fails at its last step with the message its description announces, and a hint. A step
that cannot fail proves nothing.

## Logo

The logo is FreeScout's own, as its pages show it (`public/img/logo-300.png` of FreeScout's source). It names the
platform the pack tests.

## Sponsor

Webship-js, its step packs, Webship Workspace and its plugins are free and open source. If they help your team, please [sponsor Webship](https://webship.co/sponsor). Sponsorship keeps them working with every new release of the platforms they test.

## License

MIT (see `LICENSE`). FreeScout itself is AGPL-3.0: the pack carries none of its code (the build fetches it at its
release), and FreeScout's own tests were read for their flows only.
