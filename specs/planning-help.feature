Feature: Ask for help with the plan
  As a gardener who is new to this
  I want sensible amounts and ideas for my household
  So that I grow what we eat

  @domain
  Scenario: Amounts grow with the household
    Given an empty 4 by 8 foot bed in full sun
    Then the suggested number of tomato plants for 4 people is more than for 1

  @domain
  Scenario: Only garden facts are sent to Claude
    Given a garden with notes, an address and a Home Assistant probe
    When a question for Claude is written
    Then it holds the free squares and the frost dates
    And it holds no notes, no exact address and no device names

  @domain
  Scenario: An answer is checked before it is used
    When Claude answers with "dragonfruit" and 9000 tomatoes
    Then the dragonfruit is dropped
    And the tomatoes are kept to a sane number

  @api
  Scenario: Claude is not installed
    Given Jardin is running on a computer without Claude
    When I ask Claude for a plan
    Then the answer is 503 with a message fit to read
    And the built-in estimate still works

  @domain
  Scenario: Try the season before planting it
    Given a bed planned for this season
    When the season is simulated with last year's weather
    Then every known crop has a harvest date and a yield
    And the simulated yield is lower in the shade than in the sun
