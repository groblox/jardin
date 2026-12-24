Feature: Draw the site and walk round it in 3D
  As a gardener
  I want to place beds, trees, buildings and fences and look at them from any side
  So that the plan matches the yard I can see from the window

  @domain
  Scenario Outline: Everything on the site can be moved
    Given the sample yard
    When I move the <thing> "<name>" by 5 feet right and 3 feet down
    Then the <thing> "<name>" has moved by 5 feet right and 3 feet down
    And nothing else has moved

    Examples:
      | thing    | name       |
      | bed      | Bed 1      |
      | tree     | Oak        |
      | building | House      |
      | fence    | West fence |

  @domain
  Scenario: Resize a bed without losing plants
    Given the sample yard
    When I shrink "Bed 1" to 4 by 4 feet
    Then Jardin says which plantings no longer fit
    And the plantings that still fit stay in their squares

  @domain
  Scenario: Turn a bed on the map
    Given a 4 by 8 foot bed with a tomato in its first square
    When I turn the bed by 90 degrees
    Then the bed covers 8 by 4 feet of the map
    And the tomato is still in its first square

  @domain
  Scenario: Things that grow or leave the site
    Given the sample yard
    When I add a tree 30 feet tall at 40,50
    Then the site has one more tree
    When I remove the tree "Oak"
    Then the tree "Oak" is gone and nothing else has changed

  @domain
  Scenario: The 3D scene shows what the plan says
    Given the sample yard
    When the 3D scene is built
    Then every bed, tree, building and fence has a solid of the same size and height
    And every crop in the ground stands in its own square

  @domain
  Scenario Outline: Look from a chosen side
    Given the sample yard
    When I choose the view "<view>"
    Then the camera stands to the <side> and looks at the middle of the lot
    And the whole lot is in the picture, with everything on it

    Examples:
      | view  | side  |
      | top   | top   |
      | north | north |
      | south | south |
      | east  | east  |
      | west  | west  |

  @domain
  Scenario: Look at the yard from the sun
    Given the sample yard
    When I look from the sun at noon in June
    Then no shadow is visible from the camera

  @browser
  Scenario: Open the 3D view and look around
    Given Jardin is open on "Site & sun"
    When I switch to the 3D view
    Then I see the yard in 3D
    When I choose the camera "From the south"
    And I move the time to 5:00 PM
    Then the picture has changed

  @browser
  Scenario: Pick a bed in 3D and change it
    Given Jardin is open on "Site & sun"
    When I switch to the 3D view
    And I pick "Bed 1" from the list of things on the site
    Then the panel shows the details of "Bed 1"
    When I turn it to 30 degrees
    Then the saved bed "Bed 1" is turned 30 degrees

  @browser
  Scenario: Add a tree and take it back
    Given Jardin is open on "Site & sun"
    When I switch to the 3D view
    And I add a tree in the middle of the yard
    Then the site has one more tree than before
    When I press undo
    Then the site has as many trees as before

  @browser
  Scenario: Leaving the 3D view gives the graphics memory back
    Given Jardin is open on "Site & sun"
    When I switch between the map and the 3D view 5 times
    Then only one drawing surface is left
    And the browser reports no graphics errors

  @browser
  Scenario: A computer without 3D graphics still has the map
    Given the browser cannot draw 3D graphics
    And Jardin is open on "Site & sun"
    When I switch to the 3D view
    Then Jardin explains that 3D is not available here
    And the flat map can be opened again
