Feature: Keep a journal and count the harvest
  As a gardener
  I want to write down what I picked and what went wrong
  So that next year's plan is better than this year's

  @domain
  Scenario: Harvests in different units add up
    Given I picked 1 lb, 8 oz and 500 g of tomatoes this season
    Then this season's tomato harvest is 2.6 lb

  @domain
  Scenario: Each harvest counts in one season only
    Given I picked 3 lb of kale on December 28 and 2 lb of kale on January 4
    Then the two harvests are counted in different seasons
    And all seasons together hold 5 lb

  @domain
  Scenario: Things that are counted, not weighed
    Given I picked 12 radishes and 2 bunches of radishes this season
    Then the harvest shows 12 by count and 2 by the bunch
    And neither is added to the pounds

  @domain
  Scenario: A new entry starts from what makes sense
    Given I last weighed kale in ounces
    When I start a harvest entry for kale
    Then the unit is "oz"

  @domain
  Scenario: Compare the harvest with what was expected
    Given a bed of 4 tomato plants that gave 20 lb
    Then the season shows both the expected and the picked pounds

  @browser
  Scenario: Log a harvest
    Given Jardin is open on "Journal"
    When I log a harvest of 2.5 lb of "Kale"
    Then the journal shows "2.5 lb"
    And the harvest is saved with the garden
    And it is still there after a reload

  @browser
  Scenario: Take back a slip
    Given Jardin is open on "Journal"
    When I log a harvest of 2.5 lb of "Kale"
    And I press undo
    Then the harvest is gone from the journal
