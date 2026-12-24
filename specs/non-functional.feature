Feature: Fast, safe, private and pleasant to use
  The promises Jardin keeps on every page and in every release.

  Rule: Performance

    @browser
    Scenario: The first page is quick
      Given Jardin is running
      When I open Jardin for the first time
      Then the first page is ready within 3 seconds
      And the 3D engine has not been loaded yet

    @domain
    Scenario: Sun and shade keep up with the slider
      Given the sample yard
      When the shade is drawn for 24 different hours
      Then each drawing takes less than 50 milliseconds on average

    @domain
    Scenario: A whole season of sun in a few seconds
      Given the sample yard
      When the sun map is worked out for the growing season
      Then it takes less than 5 seconds

    @browser
    Scenario: 3D rests when nothing moves
      Given Jardin is open on "Site & sun"
      When I switch to the 3D view
      And I leave it alone for a second
      Then no more pictures are drawn

  Rule: Data integrity

    @api
    Scenario: A save is all or nothing
      Given Jardin is running
      When 20 saves arrive one right after another
      Then the garden file is complete and holds the last save
      And no half-written files are left behind

    @api
    Scenario Outline: Junk is refused and nothing is harmed
      Given Jardin is running
      When I send "<body>" as the garden
      Then the answer is 400 with a message fit to read
      And the saved garden is unchanged

      Examples:
        | body                     |
        | null                     |
        | []                       |
        | {"version":1}            |
        | {not json                |
        | {"version":2,"beds":[]}  |

    @api
    Scenario: A request that is far too big is refused
      Given Jardin is running
      When I send 26 million bytes as the garden
      Then the answer is 413 with a message fit to read

  Rule: Security and privacy

    @api
    Scenario: Only this computer unless I say otherwise
      Given Jardin is running with its default settings
      Then it listens on this computer only

    @api
    Scenario: A token guards everything but the health check
      Given Jardin is running with an access token
      Then the health check answers without it
      And every other address answers 401 without it
      And the garden can be read with it

    @api
    Scenario: Guessing the token is slowed down
      Given Jardin is running with an access token
      When I try 11 wrong tokens
      Then the last answer is 429

    @api
    Scenario: Secrets never leave the server
      Given Jardin is running with my Home Assistant connected
      When I read everything the server will tell me
      Then neither the Home Assistant token nor its header appears anywhere

    @api
    Scenario Outline: Files outside the app cannot be read
      Given Jardin is running
      When I ask for the file "<path>"
      Then no secret or data file is returned

      Examples:
        | path                           |
        | /../data/secrets.json          |
        | /..%2f..%2fpackage.json        |
        | /api/backups/..%2fsecrets.json |
        | /api/photos/..%2f..%2fx.jpg    |

    @domain
    Scenario: Nothing personal in the public repository
      When every file that would be published is searched
      Then there is no personal path, private address, e-mail address or key

  Rule: Accessibility and ergonomics

    @browser
    Scenario: Get everywhere with the keyboard
      Given Jardin is open on "Today"
      When I press Tab
      Then the first stop is "Skip to content"
      And everything I can reach has a name and a visible focus ring

    @browser
    Scenario: Windows and menus behave
      Given Jardin is open on "Beds"
      When I open a menu with the keyboard
      Then the focus moves into it
      When I press Escape
      Then it closes and the focus returns to where it was

    @browser
    Scenario Outline: Text can be read in light and dark
      Given Jardin is open on "Today" in <theme> colours
      Then all text has a contrast of at least 4.5 to 1, or 3 to 1 when large

      Examples:
        | theme |
        | light |
        | dark  |

    @browser
    Scenario: Fingers can hit every button
      Given a screen of 390 by 844
      When I visit every page
      Then every main button is at least 40 pixels high

    @browser
    Scenario: No motion for those who do not want it
      Given I have asked my computer for less motion
      And Jardin is open on "Site & sun"
      When I switch to the 3D view
      And I choose the camera "From the south"
      Then the camera goes there at once

  Rule: Reliability and observability

    @api
    Scenario: The health check says how things stand
      Given Jardin is running
      Then the health check answers "ok" with the version, the start time and the features

    @api
    Scenario: An address that does not exist
      Given Jardin is running
      When I ask the server for "/api/nothing-here"
      Then the answer is 404

    @api
    Scenario: Jardin works behind a path of someone else's choosing
      Given Jardin is running
      When I ask for the garden at "/some/ingress/prefix/api/garden"
      Then I get the garden

    @domain
    Scenario: The same question always has the same answer
      Given the sample yard on March 1, 2027
      When the jobs, the water and the shade are worked out twice
      Then both answers are the same
      And the garden itself was not changed

    @domain
    Scenario: The rules of the garden know nothing of screens or servers
      When the source code is read
      Then the core uses no browser and no Node features
      And the layers only depend inwards
      And no source file is longer than 500 lines, tables of data aside
