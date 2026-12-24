Feature: Use it at the desk and in the garden
  As a gardener
  I want the same garden on my computer and on my phone
  So that I can plan inside and work outside

  @browser
  Scenario Outline: Every page works at every size
    Given a screen of <width> by <height>
    When I open the page "<page>"
    Then the page has a title and content
    And nothing sticks out to the side
    And the browser reports no errors

    Examples: Desktop
      | width | height | page     |
      | 1440  | 900    | today    |
      | 1440  | 900    | site     |
      | 1440  | 900    | beds     |
      | 1440  | 900    | plan     |
      | 1440  | 900    | water    |
      | 1440  | 900    | health   |
      | 1440  | 900    | forecast |
      | 1440  | 900    | journal  |
      | 1440  | 900    | settings |

    Examples: Phone
      | width | height | page     |
      | 390   | 844    | today    |
      | 390   | 844    | site     |
      | 390   | 844    | beds     |
      | 390   | 844    | plan     |
      | 390   | 844    | water    |
      | 390   | 844    | health   |
      | 390   | 844    | forecast |
      | 390   | 844    | journal  |
      | 390   | 844    | settings |

  @browser
  Scenario: Get around on a phone
    Given a screen of 390 by 844
    And Jardin is open on "Today"
    When I go to "Beds" from the bar at the bottom
    Then the page "Beds" is open
    When I open the rest of the menu
    And I go to "Settings"
    Then the page "Settings" is open

  @browser
  Scenario: Walk round the yard in 3D on a phone
    Given a screen of 390 by 844
    And Jardin is open on "Site & sun"
    When I switch to the 3D view
    Then I see the yard in 3D
    And nothing sticks out to the side

  @domain
  Scenario Outline: An address opens the page it names
    When I open the address "<address>"
    Then the page is "<page>" and the bed is "<bed>"

    Examples:
      | address              | page  | bed |
      | #/water?bed=b1       | water | b1  |
      | #/beds?bed=b2        | beds  | b2  |
      | #/journal?bed=b2     | journal | none |
      | #/no-such-page       | none  | none |
