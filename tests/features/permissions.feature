@permissions
Feature: What each user may see
  A user sees the conversations of the mailboxes it works and nothing else; an administrator sees every mailbox.

  @js-off
  Scenario: A conversation of a mailbox the user does not work
    Given I am a logged in user with the "developer" user
    Then I should be refused the conversation "The release checklist of the site"
    Given I am a logged in user with the "sales" user
    Then I should be refused the conversation "Exported reports have no date"
    When I open the conversation "The release checklist of the site"
    Then the conversation should be assigned to "Sales Test"

  Scenario: An administrator sees every mailbox
    Given I am a logged in user with the "owner" user
    When I search for "checklist"
    Then the conversation list should show "The release checklist of the site"
    When I open the conversation "Exported reports have no date"
    Then the status of the conversation should be "Active"
