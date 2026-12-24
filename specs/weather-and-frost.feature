Feature: Watch the weather
  As a gardener
  I want the forecast turned into warnings about my own plants
  So that I cover them before the frost, not after

  @domain
  Scenario Outline: Only plants at risk raise a frost warning
    Given "<crop>" in the ground
    And a forecast of <low> °F for tonight
    When today's list is made
    Then there <is> a frost warning

    Examples:
      | crop    | low | is     |
      | tomato  | 33  | is     |
      | tomato  | 45  | is not |
      | kale    | 31  | is not |

  @domain
  Scenario: Heat makes lettuce bolt
    Given "leaf-lettuce" in the ground
    And a forecast of 95 °F for today
    When today's list is made
    Then it says to shade the lettuce

  @domain
  Scenario: A gap in the forecast is left out, not guessed
    Given the weather service sends a day without temperatures
    When the forecast is read
    Then that day is missing and the other days are there

  @domain
  Scenario: Pests follow the warmth of the season
    Given squash in the ground and a warm spring
    Then the pest outlook rises as warmth adds up

  @domain
  Scenario: Wet leaves bring disease
    Given tomatoes in the ground and three warm wet nights
    Then the disease outlook warns about the tomatoes

  @api
  Scenario: The forecast comes from the server
    Given Jardin is running
    When I ask for the forecast
    Then I get 46 days of weather around today

  @api
  Scenario: The weather service is down
    Given Jardin is running
    And the weather service cannot be reached
    When I ask for the forecast
    Then I get the last forecast Jardin kept

  @api
  Scenario: The weather service is down on the first day
    Given Jardin is running without any saved weather
    And the weather service cannot be reached
    When I ask for the forecast
    Then the answer is 502 with a message fit to read

  @api
  Scenario Outline: A place that is not on Earth has no weather
    Given Jardin is running
    When I ask for the forecast at latitude <lat> and longitude <lon>
    Then the answer is 400 with a message fit to read

    Examples:
      | lat  | lon |
      | 95   | 0   |
      | 40   | 999 |
      | here | 0   |

  @browser
  Scenario: Read the forecast
    Given Jardin is open on "Forecast"
    Then I see the coming days with their highs and lows in °F
