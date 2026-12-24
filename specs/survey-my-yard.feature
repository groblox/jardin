Feature: Let public maps draw my yard
  As a gardener who does not want to measure every tree
  I want trees and houses filled in from public data
  So that the shade is right without a day of tape measuring

  @domain
  Scenario: Tree crowns are read from a height map
    Given a height map with two separate crowns of 12 and 8 metres
    When the crowns are extracted
    Then there are two trees at the right places, the taller one first

  @domain
  Scenario Outline: House heights come from the best fact there is
    Given a building tagged with "<tags>"
    Then its height is <feet> feet and it is marked as <certainty>

    Examples:
      | tags              | feet | certainty |
      | height=8          | 26   | known     |
      | building:levels=2 | 25   | known     |
      | building=yes      | 25   | a guess   |

  @domain
  Scenario: Imported things do not replace what I drew
    Given the sample yard
    When the survey finds a tree where I already drew the oak
    Then the survey marks it as already there

  @domain
  Scenario: A laser scan shades like the trees it saw
    Given a laser scan of a flat yard with one solid block 20 feet high
    Then the scan and a drawn building of the same size cast the same shade

  @api
  Scenario: The map service is down
    Given Jardin is running
    And the map services cannot be reached
    When I search for an address
    Then the answer is 502 with a message fit to read

  @api
  Scenario: Searching for nothing finds nothing
    Given Jardin is running
    When I search for an empty address
    Then I get an empty list
