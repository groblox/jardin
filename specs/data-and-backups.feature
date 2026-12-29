Feature: Keep my garden safe
  As a gardener with years of notes in one file
  I want my garden saved, backed up and moved without losing anything
  So that I can trust Jardin with it

  @api
  Scenario: Changes are saved and survive a restart
    Given Jardin is running
    When I save the garden with a bed called "Rhubarb corner"
    And Jardin starts again
    Then the garden has a bed called "Rhubarb corner"

  @domain
  Scenario Outline: Files from older versions open
    Given a garden file from <version>
    When the garden is opened
    Then every bed, planting, journal entry and seed packet is still there
    And the garden can be saved again

    Examples:
      | version                                |
      | the first release, without seasons     |
      | before soil probes and seed packets    |
      | the last release, with everything in it |

  @domain
  Scenario: Details this version does not know are kept
    Given a garden file with fields from a newer version
    When the garden is opened
    Then those fields are still in the garden

  @domain
  Scenario Outline: A damaged file is refused with a reason
    Given a garden file where <damage>
    Then the garden is refused because "<reason>"

    Examples:
      | damage                        | reason      |
      | the beds are missing          | garden file |
      | a bed has no width            | damaged     |
      | the journal is a word         | journal     |
      | two beds have the same id     | same id     |
      | a tree stands nowhere         | damaged     |
      | the last frost is "sometime"  | frost       |

  @domain
  Scenario: Whatever opens can be saved
    Given 200 garden files with random parts missing or wrong
    Then each one is either refused with a reason or can be opened and saved

  @api
  Scenario: Two devices cannot overwrite each other
    Given Jardin is running
    And the garden is open on my phone and on my computer
    When I save on the phone and then on the computer
    Then the computer is told that the garden changed elsewhere
    And the phone's version is still the saved one

  @api
  Scenario: Keep mine, and keep a copy of theirs
    Given Jardin is running
    And the garden is open on my phone and on my computer
    When I save on the phone and then choose to keep the computer's version
    Then the computer's version is saved
    And the phone's version is in the backups

  @api
  Scenario: Deleting a lot at once leaves a backup
    Given Jardin is running
    When I save the garden with every bed removed
    Then a backup from before holds all the beds

  @api
  Scenario: Versions replaced within a moment of each other are all kept
    Given Jardin is running
    When 4 saves arrive one right after another
    Then the backups hold every version that was replaced

  @api
  Scenario: A file that cannot be read is never replaced
    Given the saved garden file is cut off in the middle
    When Jardin starts
    Then it refuses to start and names the file
    And the file is untouched

  @api
  Scenario: Only one Jardin per garden
    Given Jardin is running
    When a second Jardin is started on the same data
    Then the second one refuses to start and names the first

  @domain
  Scenario: Move the garden to another computer
    Given the sample yard with 2 sky photos
    When I download a full backup
    And I restore it on another computer
    Then the garden and both photos are the same
    And the file holds no passwords, keys or notification settings

  @browser
  Scenario: Download the garden and bring it back
    Given Jardin is open on "Settings"
    When I download the garden
    And I delete a bed and then restore the download
    Then the bed is back

  @browser
  Scenario: A file that is not a garden is turned away
    Given Jardin is open on "Settings"
    When I restore a file that is not a garden
    Then I am told why it was refused
    And the garden is unchanged
