# node-red-aircon-rac-wf

This node is based on the [ioBroker implementation from wolkeSoftware](https://github.com/wolkeSoftware/ioBroker.woso_mitsu_aircon_rac).

**IMPORTANT**

As of now, this project does not support the latest Smart M-Air firmware (Nov/Dec 2026). See [issue #22](https://github.com/Programie/node-red-aircon-rac-wf/issues/22) for details.

## Nodes

Currently, there are two nodes available.

Both nodes require at least the target host of the aircon to be configured (i.e. by hostname or IP address).

Optionally, you can specify the operator ID and device ID if that is required by your device.

Modules ship with one of two firmware branches: older ones speak plain HTTP on port 51443, newer ones TLS. The protocol setting defaults to detecting which one applies on the first request, and can be set to HTTP or HTTPS to skip that.

### mitsubishi-aircon-getstat

This node is used to retrieve the current state of the aircon.

Any input is ignored. The decoded state is written to the `payload` property of the message.

### mitsubishi-aircon-setstat

This node is used to change the current state of the aircon.

The payload sent to this node is encoded and transferred to the aircon.

You may specify any property contained in the `payload` property returned by the `mitsubishi-aircon-getstat` node.

Example payload (changes operation mode to cooling and turns on the device):

```json
{
  "operationMode": 1,
  "operation": true
}
```

## Aircon Stat

| Field                | Values                                                       | Changeable? | Description              |
|----------------------|--------------------------------------------------------------|-------------|--------------------------|
| airFlow              | 0: Auto, 1-4: Fan speed                                      | yes         | Fan speed                |
| coolHotJudge         |                                                              | yes         | Vacant Property Mode     |
| electric             |                                                              | no          |                          |
| entrust              |                                                              | no          |                          |
| errorCode            |                                                              | no          |                          |
| indoorTemp           |                                                              | no          | Room temperature         |
| isAutoHeating        |                                                              | no          |                          |
| isSelfCleanOperation |                                                              | no          |                          |
| isSelfCleanReset     |                                                              | no          |                          |
| isVacantProperty     |                                                              | no          |                          |
| modelNo              |                                                              | no          |                          |
| operation            | 0: Off, 1: On                                                | yes         | Power state (on/off)     |
| operationMode        | 0: Auto, 1: Cooling, 2: Heating, 3: Fan, 4: Dry              | yes         | Current operation mode   |
| outdoorTemp          |                                                              | no          | Outdoor temperature      |
| presetTemp           |                                                              | yes         | Target temperature       |
| windDirectionLR      | 0: Auto, 1-6 (Left, Middle, Right), 6: Left + Right, 7: Spot | yes         | Horizontal fan direction |
| windDirectionUD      | 0: Auto, 1-4 (Top, Middle, Down)                             | yes         | Vertical fan direction   |
