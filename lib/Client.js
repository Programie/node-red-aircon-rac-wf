"use strict";

const axios = require("axios");
const https = require("https");

const AirconStatClass = require("./AirconStat.js");
const AirconStatCoderClass = require("./AirconStatCoder.js");

// Account management of the module firmware:
// V1 identifies a client by its own operator ID, newer firmware (V2) expects
// the MAC address of the unit instead on writes and registrations.
const ACCOUNT_V1 = "V1";
const ACCOUNT_V2 = "V2";

// Commands which are sent in the V2 format on V2 firmware (reads stay V1).
const V2_COMMANDS = ["setAirconStat", "updateAccountInfo", "deleteAccountInfo"];

// Raw model number of the ZT series, which is judged by the firmware of its
// wireless module instead of the one of the indoor unit's MCU.
const ZT_MODEL_NO_RAW = 3;
const ZT_WIRELESS_V2_MIN = 40;
// MCU firmware ranges shipping with V2 account management.
const MCU_V2_RANGES = [[140, 199], [220, 299]];

// Registration results which may mean "wrong account format".
const FORMAT_REFUSALS = [10, 20];
// Results meaning "declined, try again later" (write lock of another client).
const WRITE_LOCK_RESULTS = [1, 11, 12];

const RESULT_DESCRIPTIONS = {
    1: "another client holds the write lock, or the indoor unit declined",
    2: "operator ID not registered with the unit, or the request was rejected",
    10: "internal error in the air conditioner",
    11: "another client holds the write lock, or the indoor unit declined",
    12: "another client holds the write lock, or the indoor unit declined",
    20: "firmware update required",
    99: "the unit did not confirm the command within 30s",
    429: "too many requests"
};

function parseFirmwareNumber(value) {
    return /^\s*[+-]?\d+\s*$/.test(String(value ?? "")) ? parseInt(value, 10) : null;
}

function getResultCode(data) {
    const code = Number(data?.result);

    return Number.isInteger(code) ? code : null;
}

class Client {
    constructor(node, config) {
        this.node = node;
        // "auto", "http" or "https". Nodes created before the protocol became
        // a choice only carry the useHttps checkbox: an explicit tick means
        // HTTPS was picked on purpose and is kept, while its unticked default
        // was never a decision and is better served by detection.
        this.configuredProtocol = config.protocol || (config.useHttps ? "https" : "auto");
        // Protocol known to work, learned on the first successful request.
        this.protocol = this.configuredProtocol === "auto" ? null : this.configuredProtocol;
        this.host = config.host;
        this.operatorId = config.operatorId || "";
        this.deviceId = config.deviceId || "";
        this.airconId = "";

        // Account management (V1/V2), detected from the firmware in getAirconStat()
        this.accountVersion = ACCOUNT_V1;
        // Set once a registration only worked in the other format than the
        // firmware suggests. The format which worked is kept from then on.
        this.accountFallbackUsed = false;
        this.deviceMac = null;
        this.timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";

        // Ignore self-signed certificate (in case HTTPS is used)
        this.httpsAgent = new https.Agent({
            rejectUnauthorized: false
        });

        this.airconStat = new AirconStatClass();
        this.airconStatCoder = new AirconStatCoderClass();
    }

    async post(command, contents = null, accountVersion = ACCOUNT_V1) {
        let now = Date.now();
        let timestamp = Math.floor(now / 1000);

        const useV2 = accountVersion === ACCOUNT_V2 && V2_COMMANDS.includes(command) && this.deviceMac;

        let data = {
            "apiVer": useV2 ? "2.0" : "1.0",
            "command": command,
            // Under V2 every client of the unit shares its MAC address as operator ID
            "operatorId": useV2 ? this.deviceMac : this.operatorId,
            "deviceId": this.deviceId,
            "timestamp": timestamp
        };

        if (useV2 && command === "setAirconStat") {
            data["opemode"] = 0;
        }

        if (contents !== null) {
            data["contents"] = contents;
        }

        this.node.debug(`Sending data: ${JSON.stringify(data)}`);

        if (this.protocol !== null) {
            return await this.request(this.protocol, command, data).catch((error) => {
                if (this.configuredProtocol === "auto") {
                    // The module may have been updated to the other firmware
                    // branch, so allow detection to run again on the next
                    // request instead of failing from here on.
                    this.protocol = null;
                }

                throw error;
            });
        }

        // Modules ship with one of two firmware branches: older ones speak
        // plain HTTP on port 51443, newer ones TLS. Asking the wrong one ends
        // in a dropped connection ("socket hang up") or a TLS error rather
        // than an answer, so try both and remember what works.
        const protocols = ["http", "https"];

        for (const [index, protocol] of protocols.entries()) {
            try {
                const response = await this.request(protocol, command, data);

                this.node.log(`Detected ${protocol.toUpperCase()} as the protocol of ${this.host}`);
                this.protocol = protocol;

                return response;
            } catch (error) {
                if (index === protocols.length - 1) {
                    throw error;
                }

                this.node.debug(`Request via ${protocol.toUpperCase()} failed, trying ${protocols[index + 1].toUpperCase()}: ${error}`);
            }
        }
    }

    async request(protocol, command, data) {
        return await axios.post(`${protocol}://${this.host}:51443/beaver/command/${command}`, data, {
            headers: {
                "Connection": "close",
                "Content-Type": "application/json;charset=UTF-8",
                "Access-Control-Allow-Origin": "*",
                "accept": "application/json"
            },
            httpsAgent: this.httpsAgent,
            timeout: 5000
        }).then((response) => {
            let data = response.data;

            this.node.debug(`Response: ${JSON.stringify(data)}`);
            return data;
        });
    }

    setNodeStatus(success) {
        this.node.status({
            fill: success ? "green" : " red",
            shape: "dot",
            text: success ? "success" : "error"
        });
    }

    handleError(error) {
        this.setNodeStatus(false);
        this.node.error(error);
    }

    async getAirconStat() {
        return await this.post("getAirconStat")
            .then((data) => {
                this.setNodeStatus(true);

                this.airconId = data.contents.airconId;
                this.airconStatCoder.fromBase64(this.airconStat, data.contents.airconStat);
                this.detectAccountManagement(data.contents);

                return this.airconStat;
            });
    }

    /**
     * Raw model number (first data byte & 127) of an airconStat string.
     * The decoded airconStat only keeps the grouped model number (0/1/2).
     */
    getRawModelNo(airconStat) {
        const bytes = Buffer.from(String(airconStat).replace("\n", ""), "base64");

        if (bytes.length <= 18) {
            return null;
        }

        const dataStart = bytes[18] * 4 + 21;

        return dataStart < bytes.length ? bytes[dataStart] & 127 : null;
    }

    /**
     * Decide from the firmware strings of a getAirconStat answer which account
     * management the unit speaks (same rule as the official app).
     */
    detectAccountManagement(contents) {
        if (this.accountFallbackUsed) {
            // The unit already showed which format it takes, which outranks the firmware strings
            return;
        }

        const modelNoRaw = this.getRawModelNo(contents.airconStat);
        const mcu = parseFirmwareNumber(contents.mcu?.firmVer);
        const wireless = parseFirmwareNumber(contents.wireless?.firmVer);

        let version = ACCOUNT_V1;

        if (modelNoRaw === ZT_MODEL_NO_RAW) {
            if (wireless !== null && wireless >= ZT_WIRELESS_V2_MIN) {
                version = ACCOUNT_V2;
            }
        } else if (mcu !== null && MCU_V2_RANGES.some(([low, high]) => mcu >= low && mcu <= high)) {
            version = ACCOUNT_V2;
        }

        if (version !== this.accountVersion) {
            this.node.log(`Using ${version} account management for ${this.host} (MCU firmware: ${mcu}, wireless firmware: ${wireless}, model: ${modelNoRaw})`);
        }

        this.accountVersion = version;
    }

    /**
     * The MAC address of the unit as reported by getDeviceInfo (fetched once and kept).
     * Returns null if the unit did not report one.
     */
    async getDeviceMac() {
        if (this.deviceMac === null) {
            try {
                const data = await this.post("getDeviceInfo");
                const mac = data?.contents?.macAddress;

                if (typeof mac === "string" && mac !== "") {
                    this.deviceMac = mac;
                }
            } catch (error) {
                this.node.debug(`Unable to get the MAC address of ${this.host}: ${error}`);
            }
        }

        return this.deviceMac;
    }

    /**
     * Whether writes and registrations can be made in the given format:
     * V2 needs the MAC address of the unit, V1 an operator ID.
     */
    async canUseAccountVersion(version) {
        if (version === ACCOUNT_V2) {
            return await this.getDeviceMac() !== null;
        }

        return this.operatorId !== "";
    }

    getAccountId(version) {
        return version === ACCOUNT_V2 && this.deviceMac !== null ? this.deviceMac : this.operatorId;
    }

    /**
     * The format to write in: V2 only if the unit speaks it and told us its MAC address.
     */
    async getWriteAccountVersion() {
        if (this.accountVersion === ACCOUNT_V2 && await this.getDeviceMac() === null) {
            this.node.debug("V2 account management without a known MAC address, sending as V1");

            return ACCOUNT_V1;
        }

        return this.accountVersion;
    }

    async registerOnce(version) {
        const data = await this.post("updateAccountInfo", {
            "accountId": this.getAccountId(version),
            "airconId": this.airconId,
            "remote": 0,
            "timezone": this.timeZone
        }, version);

        return getResultCode(data);
    }

    /**
     * Register this client with the unit (updateAccountInfo).
     *
     * Returns the result code of the registration or null if no registration was possible.
     * A refusal which may be about the account format is tried once more in the other
     * format. If that is accepted, it is kept, as the firmware strings do not always
     * tell which account management a unit really has.
     */
    async register() {
        const other = this.accountVersion === ACCOUNT_V2 ? ACCOUNT_V1 : ACCOUNT_V2;
        const versions = [];

        for (const version of [this.accountVersion, other]) {
            if (await this.canUseAccountVersion(version)) {
                versions.push(version);
            }
        }

        let code = null;

        for (const [index, version] of versions.entries()) {
            code = await this.registerOnce(version);

            if (code === 0) {
                if (version !== this.accountVersion) {
                    this.node.log(`Registration only worked as ${version}, staying on it`);

                    this.accountVersion = version;
                    this.accountFallbackUsed = true;
                }

                return code;
            }

            // A full account table (2) or the write lock of another client cannot be fixed by the other format
            if (code === 2 || WRITE_LOCK_RESULTS.includes(code)) {
                return code;
            }

            if (index < versions.length - 1) {
                this.node.debug(`Registration as ${version} was refused (result ${code}), trying ${versions[index + 1]}`);
            }
        }

        return code;
    }

    async setAirconStat() {
        const contents = {
            "airconId": this.airconId,
            "airconStat": this.airconStatCoder.toBase64(this.airconStat)
        };

        let data = await this.post("setAirconStat", contents, await this.getWriteAccountVersion());

        if (getResultCode(data) === 2) {
            // Not registered (or the unit rejected the request): register once and send the same data again
            const registrationResult = await this.register();

            if (registrationResult === 0) {
                data = await this.post("setAirconStat", contents, await this.getWriteAccountVersion());
            } else if (registrationResult === 2) {
                this.node.warn("Unable to register with the unit: All four account slots of the unit are taken");
            } else if (registrationResult !== null) {
                this.node.warn(`Unable to register with the unit: Registration answered with result ${registrationResult}`);
            }
        }

        const resultCode = getResultCode(data);

        this.setNodeStatus(resultCode === 0);

        if (resultCode !== 0) {
            this.node.warn(`setAirconStat answered with result ${resultCode} (${RESULT_DESCRIPTIONS[resultCode] ?? "meaning unknown"})`);
        }

        return data;
    }
}

module.exports = Client;
