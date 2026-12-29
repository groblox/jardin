Feature: Hear about it on my phone
  As a gardener who is not always looking at the app
  I want one message a day and a warning before frost
  So that I do not miss anything that matters

  @api
  Scenario: Send myself a test message
    Given Jardin is running with my Home Assistant connected
    When I send a test message
    Then Home Assistant shows a message about the garden

  @domain
  Scenario: The daily message holds what matters
    Given a day with a frost warning, a dry bed and an idea for next month
    When the daily message is written
    Then it counts the urgent things in its title
    And it leaves the idea out

  @domain
  Scenario Outline: A message opens the right page
    Given a message about <subject>
    Then tapping it opens "<page>"

    Examples:
      | subject       | page     |
      | one dry bed   | water    |
      | a frost night | forecast |
      | many things   | today    |

  @api
  Scenario: Pushover keys go in and never come out
    Given Jardin is running
    When I save my Pushover keys
    Then Jardin says that Pushover is set up
    And the keys are in no answer from the server

  @api
  Scenario: Notifications without a service set up
    Given Jardin is running
    When I choose Pushover without keys and send a test message
    Then the answer is an error that says what to set up
