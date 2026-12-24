Feature: Water the beds through Home Assistant
  As a gardener
  I want Jardin to open my valves when the soil is dry, and always to close them
  So that nothing dries out and nothing floods

  Background:
    Given Jardin is running with my Home Assistant connected
    And "Bed 1" is watered by "switch.bed_valve"

  @api
  Scenario: Water a bed by hand
    When I water "Bed 1" for 10 minutes
    Then "switch.bed_valve" is on
    And "Bed 1" is shown as being watered
    When I stop watering "Bed 1"
    Then "switch.bed_valve" is off
    And the watering is in the log

  @api
  Scenario: The valve closes by itself when the time is up
    When I water "Bed 1" for 10 minutes
    And 10 minutes pass
    Then "switch.bed_valve" is off
    And the watering is in the log

  @api
  Scenario Outline: Only things that can hold back water may be opened
    Given "Bed 1" is watered by "<entity>" in an old garden file
    When I water "Bed 1" for 10 minutes
    Then the answer is 400 with a message fit to read
    And Home Assistant was not asked to do anything

    Examples:
      | entity           |
      | lock.front_door  |
      | cover.garage     |
      | light.porch      |
      | script.open_all  |
      | switch           |

  @api
  Scenario Outline: Switches, valves and helpers may be opened
    Given "Bed 1" is watered by "<entity>"
    When I water "Bed 1" for 10 minutes
    Then Home Assistant was asked for "<service>"

    Examples:
      | entity               | service               |
      | switch.bed_valve     | switch.turn_on        |
      | valve.bed            | valve.open_valve      |
      | input_boolean.bed    | input_boolean.turn_on |

  @api
  Scenario: A bed cannot be pointed at something that is not a valve
    When I save the garden with "Bed 1" watered by "lock.front_door"
    Then the answer is 400 with a message fit to read
    And the saved garden is unchanged

  @api
  Scenario Outline: Nonsense times are refused
    When I water "Bed 1" for <minutes> minutes
    Then the answer is 400 with a message fit to read
    And Home Assistant was not asked to do anything

    Examples:
      | minutes |
      | 0       |
      | -5      |
      | lots    |

  @api
  Scenario: No run is longer than two hours
    When I water "Bed 1" for 600 minutes
    Then the run is planned for 120 minutes

  @api
  Scenario: Two beds cannot share a valve at the same time
    Given "Bed 2" is watered by "switch.bed_valve"
    When I water "Bed 1" for 10 minutes
    And I water "Bed 2" for 10 minutes
    Then the answer is 400 with a message fit to read

  @api
  Scenario: Home Assistant drops out while the valve is open
    When I water "Bed 1" for 10 minutes
    And Home Assistant goes offline
    And I stop watering "Bed 1"
    Then the answer is 502 with a message fit to read
    When Home Assistant comes back
    And 15 seconds pass
    Then "switch.bed_valve" is off

  @api
  Scenario: A start that fails never leaves the valve open
    Given Home Assistant opens valves but answers with an error
    When I water "Bed 1" for 10 minutes
    Then the answer is 502 with a message fit to read
    And "switch.bed_valve" is off
    And no watering is in the log

  @api
  Scenario: Stopping Jardin closes the valves
    When I water "Bed 1" for 10 minutes
    And Jardin is shut down
    Then "switch.bed_valve" is off

  @api
  Scenario: A run that was cut off by a crash is closed at the next start
    Given a watering of "Bed 1" was cut off by a crash an hour ago
    When Jardin starts again
    Then "switch.bed_valve" is off
    And the watering is in the log

  @domain
  Scenario Outline: Automatic watering decides once a day, in its window
    Given a dry bed set to water itself between 5 and 9 in the morning
    And it is <hour> o'clock with <rain> inches of rain on the way
    Then automatic watering decides to "<decision>"

    Examples:
      | hour | rain | decision |
      | 6    | 0    | water    |
      | 6    | 0.5  | skip     |
      | 12   | 0    | wait     |
      | 4    | 0    | wait     |

  @domain
  Scenario: A probe that went silent does not decide
    Given a bed whose moisture probe last reported 10 hours ago
    Then its reading is ignored and the water model decides

  @domain
  Scenario: The water model follows the weather
    Given a planted bed after two weeks without rain
    Then the bed needs water
    When an inch of rain falls
    Then the bed does not need water

  @api
  Scenario: Log water given with a can
    When I log 15 minutes of watering by hand on "Bed 1"
    Then the watering is in the log
    And Home Assistant was not asked to do anything

  @browser
  Scenario: Water a bed from the page
    Given Jardin is open on "Water"
    When I press "Water now" for "Bed 1"
    Then the page shows that "Bed 1" is being watered
    When I press "Stop now"
    Then the page shows that "Bed 1" is no longer being watered
