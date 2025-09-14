// transfer-to-self.ts

import { SuiClient, getFullnodeUrl } from "@mysten/sui/client";
import { Ed25519Keypair } from "@mysten/sui/keypairs/ed25519";
import { ed25519 } from "@noble/curves/ed25519";
import { Transaction } from "@mysten/sui/transactions";
import { airdrop, getEnv, loadWalletFromFile } from "./utils";
import { decodeSuiPrivateKey, messageWithIntent, toSerializedSignature } from "@mysten/sui/cryptography";
import { blake2b } from "@noble/hashes/blake2b"


// localnet | testnet | mainnet
const NETWORK = 'localnet'
const RPC_URL = getFullnodeUrl(NETWORK);
const AMOUNT_MIST = "1000000";
const DO_AIRDROP = false;

async function main() {
    // Setup client & keypair
    const client = new SuiClient({ url: RPC_URL });

    const { keypair } = await loadWalletFromFile("data/wallet-normal.json");

    const address = keypair.getPublicKey().toSuiAddress();
    console.log("Address:", address);

    if(DO_AIRDROP){
        await airdrop(address, NETWORK);
    }

    const balances = await client.getAllBalances({ owner: address });
    console.log("balances: ", balances)

    const tx = new Transaction();

    const [coin] = tx.splitCoins(tx.gas, [tx.pure("u64", AMOUNT_MIST)]);

    tx.transferObjects([coin], tx.pure("address", address));

    tx.setSenderIfNotSet(keypair.toSuiAddress())

    // hash transaction
    const transactionBytes = await tx.build({ client });
    const msgWithIntent = messageWithIntent("TransactionData", transactionBytes)
    const digest = blake2b(msgWithIntent, { dkLen: 32 })

    // sign
    const { secretKey } = decodeSuiPrivateKey(keypair.getSecretKey())
    const signature = toSerializedSignature({
        signature: ed25519.sign(digest, secretKey),
        signatureScheme: "ED25519",
        publicKey: keypair.getPublicKey()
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
