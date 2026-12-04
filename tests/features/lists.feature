@lists
Feature: A mailbox's folders and the search
  The folders of a mailbox show its conversations by where they stand; the search finds the conversations of the
  mailboxes a user works.

  Scenario: The Unassigned folder shows a new conversation, and leaves it once it is assigned
    Given there is a conversation "Webship test list"
    And I am a logged in user with the "developer" user
    When I open the folder "Unassigned"
    Then the conversation list should show "Webship test list"
    And the conversation list should show "Exported reports have no date"
    And the conversation list should not show "The login page does not keep the user name"
    When I open the conversation "Webship test list"
    And I assign the conversation to "Me"
    And I open the folder "Unassigned"
    Then the conversation list should not show "Webship test list"
    When I open the folder "Mine"
    Then the conversation list should show "Webship test list"

  Scenario: The Closed folder
    Given I am a logged in user with the "developer" user
    When I open the folder "Closed"
    Then the conversation list should show "Attachments larger than 2 MB fail"
    And the conversation list should not show "Exported reports have no date"

  Scenario: A search finds the conversations of the user's mailboxes
    Given I am a logged in user with the "developer" user
    When I search for "export"
    Then the conversation list should show "Exported reports have no date"
    When I search for "checklist"
    Then the conversation list should not show "The release checklist of the site"
    When I search for "Webship nothing matches this"
    Then the conversation list should be empty
