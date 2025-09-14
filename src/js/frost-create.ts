import { frostKeyGen, publicKeyFromHex } from './utils'
import fs from "fs";
let { ed25519 } = require("frost-lib");
const frost = ed25519;

const {participants, pubkeyPackages, keyPackages} = frostKeyGen(3, 2);
const pubKey = publicKeyFromHex(pubkeyPackages[participants[0]]["verifying_key"])

const jsonString = JSON.stringify({
    address: pubKey.toSuiAddress(),
    participants, 
    pubkeyPackages, 
    keyPackages, 
}, null, 4);

// Write to file
fs.writeFileSync("./data/wallet-shared.json", jsonString, { flag: "wx" });

console.log("JSON file saved successfully!");