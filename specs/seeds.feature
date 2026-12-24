Feature: Look after the seed box
  As a gardener
  I want to know which packets are still good and what to buy
  So that nothing is missing on the day I want to sow

  @domain
  Scenario Outline: Compare the seed box with the plan
    Given a plan that needs "<crop>" seed
    And a seed box with <packet>
    Then the shopping list says "<status>"

    Examples:
      | crop   | packet                            | status |
      | carrot | a full packet of carrot from now  | have   |
      | carrot | a full packet of carrot 6 years old | old  |
      | carrot | nothing                           | need   |

  @domain
  Scenario: A germination test beats the date on the packet
    Given a packet of carrot 6 years old
    When 9 of 10 seeds sprout in a test this month
    Then the packet is good to use

  @domain
  Scenario: A failed test means a new packet
    Given a full packet of carrot from now
    When 2 of 10 seeds sprout in a test this month
    Then the packet should be replaced

  @domain
  Scenario Outline: A test that cannot be right is refused
    When I enter a test with <sprouted> of <tested> seeds sprouted
    Then the test is refused

    Examples:
      | sprouted | tested |
      | 11       | 10     |
      | 1        | 0      |
      | -1       | 10     |
