Feature: Connect Home Assistant
  As a gardener with a smart home
  I want Jardin to read my soil probes and find my valves
  So that I do not have to type anything twice

  @api
  Scenario: Try everything without Home Assistant
    Given Jardin is running
    When I ask for the state of the connection
    Then the mode is "demo"
    And there are sample probes and valves to play with

  @api
  Scenario: Connect with an address and a token
    Given Jardin is running
    When I connect it to my Home Assistant with the right token
    Then the connection is good
    And the list of devices holds "sensor.bed_moisture" and "switch.bed_valve"

  @api
  Scenario: A wrong token is explained
    Given Jardin is running
    When I connect it to my Home Assistant with a wrong token
    Then the connection is not good and the reason is given
    And the token is nowhere in the answer

  @api
  Scenario Outline: An address that is not one is refused
    Given Jardin is running
    When I connect it to Home Assistant at "<address>"
    Then the answer is 400 with a message fit to read

    Examples:
      | address            |
      | not an address     |
      | ftp://ha.example   |
      | file:///etc/passwd |

  @api
  Scenario: Home Assistant is offline
    Given Jardin is running with my Home Assistant connected
    When Home Assistant goes offline
    Then asking for the list of devices answers 502 with a message fit to read
    And the garden, the plan and the journal still work

  @api
  Scenario: Something else answers at the address
    Given Jardin is running
    When I connect it to an address where a plain web page answers
    Then the connection is not good and the reason is given

  @api
  Scenario: Only garden devices are listed
    Given Jardin is running with my Home Assistant connected
    Then the list of devices holds no lock, camera or person

  @api
  Scenario: Jardin offers no way to run other Home Assistant actions
    Given Jardin is running with my Home Assistant connected
    When I ask the server to run "lock.unlock"
    Then the answer is 404
    And Home Assistant was not asked to do anything

  @domain
  Scenario: Probes are found and numbered
    Given devices called "Soil Sensor 1" to "Soil Sensor 4", a thermostat and a phone battery
    Then the 4 soil probes are found, in order
    And the thermostat and the battery are left out

  @domain
  Scenario: One probe sits in one planting
    Given a probe in a tomato
    When I put the same probe in a pepper
    Then the pepper has the probe and the tomato does not

  @domain
  Scenario: A dry probe raises a job for its plant
    Given a probe in a tomato that reads 12 percent
    When today's list is made
    Then it says to water the tomato

  @browser
  Scenario: Connect from the settings page
    Given Jardin is open on "Settings"
    When I connect to Home Assistant from the page
    Then the page says that Home Assistant is connected
