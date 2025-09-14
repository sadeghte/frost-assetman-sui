
import { Ed25519Keypair, Ed25519PublicKey } from "@mysten/sui/keypairs/ed25519";
import { getFaucetHost, requestSuiFromFaucetV0, requestSuiFromFaucetV2 } from "@mysten/sui/faucet";
import { promises as fs } from "fs";
import path from "path";
let { ed25519: frost } = require("frost-lib");
import { sha3_256 } from '@noble/hashes/sha3';

import dotenv from "dotenv"
dotenv.config({ quiet: true });

export function getEnv(keyName: string): string {
    const value = process.env[keyName];
    if (value === undefined)
        throw `Undefined env key: ${keyName}`;
    return value;
}

export const toHex = (b: Uint8Array) => Buffer.from(b).toString("hex");
export const fromHex = (h: string) => Uint8Array.from(Buffer.from(h, "hex"));

export type StoredWallet = {
    address: string;
    publicKey: string; // hex
    secretKey: string; // hex (keep secret!)
    createdAt: string;
};

export async function generateAndSaveWallet(filename: string) {
    // generate keypair (replace with mnemonic-based derivation if you prefer)
    const keypair = Ed25519Keypair.generate();

    const stored: StoredWallet = {
        address: keypair.getPublicKey().toSuiAddress(),
        publicKey: toHex(keypair.getPublicKey().toRawBytes()),
        secretKey: keypair.getSecretKey(),
        createdAt: new Date().toISOString(),
    };

    const dir = path.dirname(filename);
    await fs.mkdir(dir, { recursive: true });

    // write file with restricted permissions (note: Node fs.promises.writeFile can't set mode atomically on all platforms)
    await fs.writeFile(
        filename,
        JSON.stringify(stored, null, 4),
        { encoding: "utf8", flag: "wx" }
    );
    // try to restrict permissions (POSIX)
    try {
        await fs.chmod(filename, 0o600);
    } catch (e) {
        // ignore on platforms that don't support chmod
    }
    return stored;
}

/**
 * Load a wallet JSON file and reconstruct an Ed25519Keypair.
 */
export async function loadWalletFromFile(filePath: string) {
    const raw = await fs.readFile(filePath, { encoding: "utf8" });
    const stored: StoredWallet = JSON.parse(raw);

    // many SDKs provide fromSecretKey
    const keypair = Ed25519Keypair.fromSecretKey(stored.secretKey);

    // verify address matches
    const address = keypair.getPublicKey().toSuiAddress();
    if (address !== stored.address) {
        throw new Error("Loaded keypair does not match stored address!");
    }

    return { keypair, stored };
}

export async function airdrop(address: string, network: "localnet" | "devnet" | "testnet") {
    const faucetHost = getFaucetHost(network);
    console.log("faucet: ", faucetHost)
    await requestSuiFromFaucetV0({
        host: faucetHost,
        recipient: address,
        //amount: "1000000000",
    });
}

export function publicKeyFromHex(publicKeyHex: string): Ed25519PublicKey {
    const pubKeyBytes = Uint8Array.from(Buffer.from(publicKeyHex, "hex"))
    const pubKey = new Ed25519PublicKey(pubKeyBytes);
    return pubKey;
}

export function frostKeyGen(maxSigners: number, minSigners: number) {
    const participants = Array.from({ length: maxSigners }, (v, i) => frost.numToId(i + 1));

    const round1SecretPackages: any = {};
    const receivedRound1Packages: any = {};
    for (let participantIdentifier of participants) {
        let { secret_package, package: pkg } = frost.dkgPart1(
            participantIdentifier,
            maxSigners,
            minSigners
        )

        round1SecretPackages[participantIdentifier] = secret_package;

        for (let receiverParticipantIdentifier of participants) {
            if (receiverParticipantIdentifier == participantIdentifier) {
                continue;
            }
            if (!receivedRound1Packages[receiverParticipantIdentifier])
                receivedRound1Packages[receiverParticipantIdentifier] = {};
            receivedRound1Packages[receiverParticipantIdentifier][participantIdentifier] = pkg;
        }
    }

    const round2SecretPackages: any = {};
    const receivedRound2Packages: any = {};
    for (let participantIdentifier of participants) {
        let round1SecretPackage = round1SecretPackages[participantIdentifier]
        let round1Packages = receivedRound1Packages[participantIdentifier];

        let { secret_package, packages } = frost.dkgPart2(round1SecretPackage, round1Packages);

        round2SecretPackages[participantIdentifier] = secret_package;

        for (let [receiverIdentifier, round2Package] of Object.entries(packages)) {
            if (!receivedRound2Packages[receiverIdentifier])
                receivedRound2Packages[receiverIdentifier] = {}
            receivedRound2Packages[receiverIdentifier][participantIdentifier] = round2Package;
        }
    }

    let keyPackages: any = {};
    let pubkeyPackages: any = {};
    for (let participantIdentifier of participants) {
        let round2SecretPackage = round2SecretPackages[participantIdentifier];
        let round1Packages = receivedRound1Packages[participantIdentifier];
        let round2Packages = receivedRound2Packages[participantIdentifier];

        let { key_package, pubkey_package } = frost.dkgPart3(
            round2SecretPackage,
            round1Packages,
            round2Packages,
        );

        keyPackages[participantIdentifier] = key_package;
        pubkeyPackages[participantIdentifier] = pubkey_package;
    }

    return { participants, keyPackages, pubkeyPackages }
}

export function frostSign(message: string, keyPackages: any, pubkeyPackage: any): Uint8Array {
    const participants = Object.keys(keyPackages);

    let noncesMap: any = {};
    let commitmentsMap: any = {};
    for (let participantIdentifier of participants) {
        let keyPackage = keyPackages[participantIdentifier];

        let { nonces, commitments } = frost.round1Commit(keyPackage.signing_share);

        noncesMap[participantIdentifier] = nonces;
        commitmentsMap[participantIdentifier] = commitments;
    }

    let signatureShares: any = {};
    let signingPackage = frost.signingPackageNew(commitmentsMap, message);
    for (let participantIdentifier of Object.keys(noncesMap)) {
        let keyPackage = keyPackages[participantIdentifier];

        let nonces = noncesMap[participantIdentifier];

        let signatureShare = frost.round2Sign(signingPackage, nonces, keyPackage);
        signatureShares[participantIdentifier] = signatureShare;
    }

    let aggregtedSignature: string = frost.aggregate(signingPackage, signatureShares, pubkeyPackage);

    return Uint8Array.from(Buffer.from(aggregtedSignature, "hex"))
}

export function tweakPubkey(pubkey: string, tweakBy: any): string {
    return frost.pubkeyTweak(pubkey, tweakBy);
}

export function tweakWallet(wallet: { participants: string[], keyPackages: any, pubkeyPackages: any }, tweakBy: string) {
    const keyPackages: any = {};
    const pubkeyPackages: any = {};
    for (let identifier of wallet.participants) {
        keyPackages[identifier] = frost.keyPackageTweak(wallet.keyPackages[identifier], tweakBy);
        pubkeyPackages[identifier] = frost.pubkeyPackageTweak(wallet.pubkeyPackages[identifier], tweakBy)
    }
    return { participants: wallet.participants, keyPackages, pubkeyPackages }
}

export function hashStr(str: string): string {
    const data = Buffer.from(str, 'utf-8');
    const hash = sha3_256(data);
    // TODO: replace with curve.mod(num, CURVE_ORDER)
    hash[0] = 0;
    return Buffer.from(hash).reverse().toString('hex');
}