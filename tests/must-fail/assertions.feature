@must-fail
Feature: Assertions that must fail
  Each scenario asserts something that is not true on the test site: its last step must fail with the message its
  description announces, and a hint. The scenarios only read; tests/check-must-fail.js runs them.

  Scenario: A session that is not the account named
    Fails with: Expected the session to be "Owner Test", but it is "Developer".
    Given I am a logged in user with the "developer" user
    Then I should be logged in as "Owner Test"

  Scenario: A session when nobody is logged in
    Fails with: Expected the session to be "Developer Test", but nobody is logged in.
    Given I am not logged in
    Then I should be logged in as "Developer Test"

  Scenario: A logged in session is not a visitor's
    Fails with: Expected nobody to be logged in, but the session is "Developer"'s.
    Given I am a logged in user with the "developer" user
    Then I should not be logged in

  Scenario: A login that worked is not refused
    Fails with: Expected the login to be refused with "do not match", but the page (
    Given I am not logged in
    When I log in with the "developer" user
    Then the login should be refused with "do not match"

  Scenario: A status the conversation is not in
    Fails with: Expected the conversation to be "Closed", but it is "Active".
    Given I am a logged in user with the "developer" user
    When I open the conversation "The login page does not keep the user name"
    Then the status of the conversation should be "Closed"

  Scenario: An assignee the conversation does not have
    Fails with: Expected the conversation to be assigned to Owner Test, but it is "Developer Test".
    Given I am a logged in user with the "owner" user
    When I open the conversation "The login page does not keep the user name"
    Then the conversation should be assigned to "Owner Test"

  Scenario: A conversation that is assigned
    Fails with: Expected nobody to be assigned the conversation, but it is Developer Test.
    Given I am a logged in user with the "owner" user
    When I open the conversation "The login page does not keep the user name"
    Then the conversation should not be assigned

  Scenario: A note the thread does not hold
    Fails with: Expected the conversation's thread to show the note "Nobody wrote this" by Owner Test
    Given I am a logged in user with the "developer" user
    When I open the conversation "The login page does not keep the user name"
    Then the conversation should show the note "Nobody wrote this" by "Owner Test"

  Scenario: A conversation the user may open
    Fails with: Expected the conversation #
    Given I am a logged in user with the "developer" user
    Then I should be refused the conversation "Exported reports have no date"

  Scenario: A list that does not show a conversation
    Fails with: Expected the conversation list to show "The release checklist of the site", but it shows
    Given I am a logged in user with the "developer" user
    When I open the folder "Unassigned"
    Then the conversation list should show "The release checklist of the site"

  Scenario: A list that is not empty
    Fails with: Expected the conversation list to be empty, but it shows
    Given I am a logged in user with the "developer" user
    When I search for "export"
    Then the conversation list should be empty

  Scenario: A mailbox the user does not work
    Fails with: There is no mailbox "Webship Sales" the session can open.
    Given I am a logged in user with the "developer" user
    When I open the folder "Unassigned" of the mailbox "Webship Sales"

  Scenario: A conversation that is not there
    Fails with: There is no conversation "Webship nothing has this subject"
    Given I am a logged in user with the "developer" user
    When I open the conversation "Webship nothing has this subject"
