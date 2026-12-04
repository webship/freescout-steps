@conversations
Feature: Working a conversation
  A user starts a conversation, adds a note, replies, assigns a conversation and takes it through its statuses. What a
  scenario makes goes after it.

  Scenario: A user starts a conversation
    Given there is no conversation "Webship test started"
    And I am a logged in user with the "developer" user
    When I start a conversation "Webship test started" with "webship.customer@example.com" with the message "The page title shows the old name."
    And I open the conversation "Webship test started"
    Then the conversation should show the reply "The page title shows the old name." by "Developer Test"

  Scenario: A developer works a conversation
    Given there is a conversation "Webship test work"
    And I am a logged in user with the "developer" user
    When I open the conversation "Webship test work"
    And I add the note "The form forgets the field" to the conversation
    Then the conversation should show the note "The form forgets the field" by "Developer Test"
    When I assign the conversation to "Me"
    Then the conversation should be assigned to "Developer Test"
    When I reply "Checked on the test site" to the conversation
    Then the conversation should show the reply "Checked on the test site" by "Developer Test"
    And the status of the conversation should be "Pending"
    When I set the status of the conversation to "Closed"
    Then the status of the conversation should be "Closed"
    When I set the status of the conversation to "Active"
    Then the status of the conversation should be "Active"

  Scenario: An owner gives a conversation to someone else, and back to nobody
    Given there is a conversation "Webship test owner"
    And I am a logged in user with the "owner" user
    When I open the conversation "Webship test owner"
    And I assign the conversation to "Developer Test"
    Then the conversation should be assigned to "Developer Test"
    When I assign the conversation to "Anyone"
    Then the conversation should not be assigned

  Scenario: The sample conversation's thread, assignee and status
    Given I am a logged in user with the "developer" user
    When I open the conversation "The login page does not keep the user name"
    Then the status of the conversation should be "Active"
    And the conversation should be assigned to "Developer Test"
    And the conversation should show the message "After a wrong password the form is empty again." by "Customer Test"
    And the conversation should show the reply "Reproduced on the test site." by "Developer Test"
    And the conversation should show the note "The session cookie is set too late." by "Owner Test"
