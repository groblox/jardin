Feature: Set up the garden
  As a gardener
  I want Jardin to know where my lot is, how big it is and when frost comes
  So that every date and every hour of sun it shows me is right for my yard

  @domain
  Scenario: A new gardener starts with a sample yard
    Given I have never used Jardin before
    Then the garden is a sample yard of 80 by 100 feet
    And it has beds, trees, buildings and fences to explore
    And the site steps say the sample has not been replaced yet

  @domain
  Scenario: Clear the sample and begin with my own lot
    Given the sample yard
    When I clear the sample
    Then there are no beds, trees, buildings or fences left
    And the location and the frost dates are kept
    And the first open step is "yard"

  @domain
  Scenario: Work through the five steps
    Given the sample yard
    When I clear the sample
    And I confirm the step "yard"
    Then the first open step is "trees"
    When I confirm the step "trees"
    And I confirm the step "heights"
    And I confirm the step "sun"
    Then the first open step is "beds"

  @domain
  Scenario: Trace the lot from its corners
    Given the sample yard
    When I trace a lot with corners at 10,10 and 70,10 and 70,90 and 10,90
    Then the lot is 60 by 80 feet
    And the lot covers 4800 square feet
    And the beds keep their place relative to the trees

  @domain
  Scenario: Moving the lot moves the sun and the weather with it
    Given the sample yard
    When the aerial photo is placed at latitude 45.52 and longitude -122.68
    Then the garden's location is within 1 km of latitude 45.52 and longitude -122.68
    And the frost dates are marked as needing a check

  @domain
  Scenario: Frost dates are estimated from past winters
    Given ten years of weather whose last freeze is on April 10 and first freeze is on October 28
    When the frost dates are estimated for latitude 40
    Then the last frost is "04-10" and the first frost is "10-28"

  @domain
  Scenario: Frost dates south of the equator
    Given ten years of weather whose last freeze is on September 12 and first freeze is on May 20
    When the frost dates are estimated for latitude -37
    Then the last frost is "09-12" and the first frost is "05-20"

  @domain
  Scenario: New frost dates move the plan, not the past
    Given a bed with a tomato planned for May 1 and a kale planted on March 20
    When the last frost moves from April 15 to April 25
    Then the tomato is planned for May 11
    And the kale is still planted on March 20

  @domain
  Scenario Outline: A location that is not on Earth is refused
    Given the sample yard
    When the location is changed to latitude <lat> and longitude <lon>
    Then the garden is refused because "<reason>"

    Examples:
      | lat | lon  | reason    |
      | 95  | 0    | latitude  |
      | 40  | 200  | longitude |

  @browser
  Scenario: Type a location by hand
    Given Jardin is open on "Site & sun"
    When I type the location 45.52, -122.68
    Then the garden is saved with latitude 45.52 and longitude -122.68
    And I can undo the change
