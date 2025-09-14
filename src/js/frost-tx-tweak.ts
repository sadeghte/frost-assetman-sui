// transfer-to-self.ts

import { SuiClient, getFullnodeUrl } from "@mysten/sui/client";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { ed25519 } from "@noble/curves/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { airdrop, frostSign, getEnv, hashStr, loadWalletFromFile, publicKeyFromHex, tweakWallet } from "./utils";
import { decodeSuiPrivateKey, messageWithIntent, ParsedKeypair, toSerializedSignature } from "@mysten/sui/cryptography";
import { blake2b } from "@noble/hashes/blake2b"
import sharedWallet from '../../data/wallet-shared.json';


// localnet | testnet | mainnet
const NETWORK = 'localnet'
const RPC_URL = getFullnodeUrl(NETWORK);
const AMOUNT_MIST = "1000000";
const DO_AIRDROP = false;

async function main() {
    // Setup client & keypair
    const client = new SuiClient({ url: RPC_URL });

    // Tweak wallet
    const tweakBy = hashStr("sample-deposit-wallet");
    const tweakedWallet = tweakWallet(sharedWallet, tweakBy)
    const { participants, keyPackages, pubkeyPackages } = tweakedWallet

    const publicKey = publicKeyFromHex(pubkeyPackages[participants[0]]["verifying_key"])
    const address = publicKey.toSuiAddress()

    console.log("Address:", address);

    if(DO_AIRDROP){
        await airdrop(address, NETWORK);
    }

    const balances = await client.getAllBalances({ owner: address });
    console.log("balances: ", balances)

    const tx = new Transaction();

    const [coin] = tx.splitCoins(tx.gas, [tx.pure("u64", AMOUNT_MIST)]);

    tx.transferObjects([coin], tx.pure("address", address));

    tx.setSenderIfNotSet(address)

    // hash transaction
    const transactionBytes = await tx.build({ client });
    const msgWithIntent = messageWithIntent("TransactionData", transactionBytes)
    const digest = blake2b(msgWithIntent, { dkLen: 32 })
    const digestHex = Buffer.from(digest).toString('hex');

    // sign
    const signature = toSerializedSignature({
        signature: frostSign(digestHex, keyPackages, pubkeyPackages[participants[0]]),
        signatureScheme: "ED25519",
        publicKey
    })

    // execute
    const result = await client.executeTransactionBlock({
        signature,
        transactionBlock: transactionBytes,
    });

    console.log("Transaction result:", result);
    console.log("Digest:", result.digest);
}

main()
    .catch((e) => {
        console.error("Error sending to self:", e);
    })
    .finally(() => {
        process.exit(0);
    })
