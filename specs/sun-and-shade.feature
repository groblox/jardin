Feature: See the sun and the shade
  As a gardener
  I want to know which parts of my yard get sun, at any hour of any day
  So that I put each bed where its crops will thrive

  @domain
  Scenario Outline: The sun is where an almanac says it is
    Given a yard at latitude <lat> and longitude <lon>
    When I look at the sun on <when> UTC
    Then the sun stands <altitude> degrees high, give or take 0.5
    And it bears <bearing> degrees, give or take 1

    Examples: Solar noon at the solstices and the equinox, by spherical trigonometry
      | lat    | lon    | when             | altitude | bearing |
      | 39.95  | -75.16 | 2027-06-21 17:02 | 73.5     | 180     |
      | 39.95  | -75.16 | 2027-12-22 16:59 | 26.6     | 180     |
      | -33.87 | 151.21 | 2027-12-22 01:53 | 79.6     | 0       |

  @domain
  Scenario: Days are longer in June than in December
    Given a yard at latitude 39.95 and longitude -75.16
    Then June 21 has between 14.5 and 15.5 hours of daylight
    And December 21 has between 9 and 10 hours of daylight

  @domain
  Scenario: A building throws its shadow away from the sun
    Given an open yard with a 20 foot building in the middle
    When the sun stands 45 degrees high in the south
    Then a spot 10 feet north of the building is in shade
    And a spot 30 feet north of the building is in sun
    And a spot 10 feet south of the building is in sun

  @domain
  Scenario: The map can be turned away from north
    Given an open yard with a 20 foot building in the middle
    And north points to the right of the map
    When the sun stands 45 degrees high in the south
    Then a spot 10 feet to the right of the building is in shade

  @domain
  Scenario: Bare trees let winter light through
    Given a yard with a maple that loses its leaves and a spruce that does not
    Then the maple blocks less light in January than in July
    And the spruce blocks the same light in January as in July

  @domain
  Scenario: A lattice fence dims the light and a solid fence stops it
    Given a yard with a lattice fence that lets half the light through
    Then the shade behind the lattice is lighter than behind a solid fence

  @domain
  Scenario: Hours of sun across the yard
    Given an open yard with a 20 foot building in the middle
    When the sun map is worked out for the growing season
    Then the open corner gets more hours of sun than the spot just north of the building
    And no spot gets more sun than the length of the day

  @domain
  Scenario: Find the sunniest place for a bed
    Given an open yard with a 20 foot building in the middle
    When the sun map is worked out for the growing season
    And I ask for the best places for a 4 by 8 foot bed
    Then every suggestion lies inside the lot and clear of the building
    And the first suggestion is the sunniest

  @domain
  Scenario: The sun map is worked out again only when it has to be
    Given the sample yard
    When I rename a bed
    Then the sun map is still current
    When I make the garage 5 feet taller
    Then the sun map is out of date

  @domain
  Scenario: A 360 degree photo measures the sun directly
    Given a sky photo whose southern half is blocked up to 60 degrees
    Then the photo gives fewer hours of sun than an open sky

  @browser
  Scenario: Scrub through the hours on the map
    Given Jardin is open on "Site & sun"
    When I choose to see the shade at one moment
    And I move the time to 9:00 AM
    And I move the date to December 21
    Then the time shown is "9:00 AM"
    And the date shown is "Dec 21"

  @browser
  Scenario: The 3D view and the panel beside it speak of the same sun
    Given Jardin is open on "Site & sun"
    When I switch to the 3D view
    And I go to the step "Sun"
    Then the picture and the panel both show the shade at one moment
    When I ask the picture for the hours of sun
    Then the picture and the panel both show the hours of sun
