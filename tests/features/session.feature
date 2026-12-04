@session
Feature: Logging in and out
  The users of the help desk log in with their email address, a wrong password is refused, and logging out ends the
  session.

  Scenario: A user logs in through the form and out again
    Given I am not logged in
    When I log in with the "developer" user
    Then I should be logged in as "Developer Test"
    When I log out
    Then I should not be logged in

  Scenario: A wrong password is refused
    Given I am not logged in
    When I log in as "nobody@example.com" with the password "not-the-right-password"
    Then the login should be refused with "These credentials do not match our records."
    And I should not be logged in

  Scenario: A session of the registry is put back for the next scenario
    Given I am a logged in user with the "owner" user
    Then I should be logged in as "owner"
    Given I am a logged in user with the "developer" user
    Then I should be logged in as "Developer Test"
