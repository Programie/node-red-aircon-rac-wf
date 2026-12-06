# Changelog

## [1.3.0-beta1] - 2026-12-06

* Detect automatically whether the aircon speaks HTTP or HTTPS, instead of requiring the protocol to be picked by hand (fixes #17, thanks to @blues-sechseck)
* Fix setstat failing with result 2 on units with newer firmware (fixes #22)
  * Writes are now sent with the MAC address of the unit as operator ID (account management V2) if the firmware requires it, and the node registers itself with the unit (updateAccountInfo) and retries once if a write is rejected as not registered

## [1.2.0] - 2026-06-27

* Add support for aircon devices requiring HTTPS instead of HTTP (#17)

## [1.1.1] - 2023-09-20

* Fixed crashing Node-RED in case an error occurs while sending data in set-stat node

## [1.1.0] - 2023-08-25

* Use plain object instead of map in getstat
* Add icons for getstat and setstat nodes
* Allow to change node name
* Add msg.name and msg.host to node output

## [1.0.3] - 2023-07-12

* Allow to configure the Operator ID and Device ID (required for some devices)
* Updated axios to version 1.4.0

## [1.0.2] - 2023-04-07

* Fixed palette label for setstat node

## [1.0.1] - 2023-04-01

* Some cleanup
* Added palette label

## [1.0.0] - 2023-04-01

* Initial release
