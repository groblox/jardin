Feature: Know what to do and when
  As a gardener
  I want one calendar worked out from my plan and my frost dates
  So that I start seeds, plant out and harvest at the right time

  @domain
  Scenario: The plan becomes a list of jobs
    Given a bed with 2 tomato plants planned for this season
    When the season's jobs are listed
    Then there is a job to start the seeds indoors about 6 weeks before the last frost
    And there is a job to harden the seedlings off before they go out
    And there is a job to plant them out after the last frost
    And the jobs are in date order

  @domain
  Scenario: Doing a job takes it off the list
    Given a bed with 2 tomato plants planned for this season
    When I mark the tomatoes as planted today
    Then the job to plant them out is done

  @domain
  Scenario: Repeat a row every two weeks
    Given an empty 4 by 4 foot bed
    When I sow "radish" in succession in 3 squares
    Then the sowings are at least 7 days apart

  @domain
  Scenario: Today shows the most urgent things first
    Given crops in the ground that frost would kill
    And a forecast of 30 °F for tomorrow night
    When today's list is made
    Then the frost warning comes first
    And every item says what to do

  @domain
  Scenario: Hold back planting when frost is forecast
    Given a bed with a tomato due to be planted out today
    And a forecast of 30 °F for tomorrow night
    When today's list is made
    Then it says to wait before planting the tomato out

  @domain
  Scenario Outline: Say what happened to a job
    Given a job on today's list
    When I mark it as "<answer>"
    Then it is hidden today
    And it <returns>

    Examples:
      | answer        | returns                      |
      | done          | returns tomorrow if still due |
      | snooze 3 days | returns in 3 days            |
      | not this year | returns next January         |

  @domain
  Scenario: Put the season in my own calendar
    Given a bed with 2 tomato plants planned for this season
    When I export the season to a calendar file
    Then the file is a valid calendar with one event per job

  @domain
  Scenario: Next year's plan does not hide this year's jobs
    Given a garden with crops in the ground now and a plan for next spring
    When today's list is made
    Then it covers both this season and next

  @browser
  Scenario: See the season as a calendar and a list
    Given Jardin is open on "Plan"
    Then I see the season's jobs
    And I can download the calendar
