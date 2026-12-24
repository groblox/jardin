Feature: Plan the beds square by square
  As a gardener
  I want to put each crop in a square and see how it goes with its neighbours
  So that nothing is crowded, shaded or planted at the wrong time

  @domain
  Scenario Outline: The right number of plants per square
    Given an empty 4 by 4 foot bed
    When I plant "<crop>" in the first square
    Then the square holds <count> plants

    Examples:
      | crop    | count |
      | carrot  | 16    |
      | lettuce | 4     |
      | tomato  | 1     |

  @domain
  Scenario: A big plant takes more than one square
    Given an empty 4 by 4 foot bed
    When I plant "zucchini" in the first square
    Then its neighbours to the right and below are taken

  @domain
  Scenario: No planting outside the bed
    Given an empty 4 by 4 foot bed
    Then "carrot" cannot go in column 5 of row 1

  @domain
  Scenario: One crop after another in the same square
    Given an empty 4 by 4 foot bed
    When I plan "radish" in the first square for spring
    And I plan "bean" in the first square after it
    Then the bean goes in when the radish comes out
    And the two never share the square on the same day

  @domain
  Scenario: Good and bad neighbours
    Given an empty 4 by 4 foot bed
    When I plant "tomato" next to "basil"
    Then the bed check finds good company
    When I plant "tomato" next to "potato"
    Then the bed check warns about bad company

  @domain
  Scenario: The same family two years running
    Given a bed that grew potatoes last year
    When I plant "tomato" in the same squares
    Then the bed check warns about rotation

  @domain
  Scenario: Too little sun for the crop
    Given a bed that gets 3 hours of sun a day
    When I plant "tomato" in the first square
    Then the bed check warns about too little sun

  @domain
  Scenario: A tall crop shades a short one
    Given a bed with trellised crops on its south side and lettuce to their north
    Then the bed check warns about shading

  @domain
  Scenario: A crop Jardin does not know is kept and shown
    Given a saved garden with a planting of "moon-melon"
    When the garden is opened
    Then the planting of "moon-melon" is still there
    And the bed check names it as a crop this version does not know
    And every page's numbers can still be worked out

  @domain
  Scenario: Copy last year's plan
    Given a bed planned for this season
    When I copy the plan to next season
    Then next season has the same crops in the same squares
    And none of them is marked as planted

  @domain
  Scenario: Fill a bed for me
    Given an empty 4 by 8 foot bed in full sun
    When I ask for tomatoes, basil, carrots and lettuce
    Then every crop I asked for has at least one square
    And no two plantings overlap
    And the bed check finds no serious problem

  @browser
  Scenario: Plant a crop and take it out again
    Given Jardin is open on "Beds"
    When I plant "Carrot" in an empty square
    Then the garden has one more "carrot" than before
    When I remove that planting
    Then the garden has as many "carrot" as before

  @browser
  Scenario: Add a bed
    Given Jardin is open on "Beds"
    When I add a bed called "Herb bed"
    Then "Herb bed" is saved with the garden
    And "Herb bed" is still there after a reload
