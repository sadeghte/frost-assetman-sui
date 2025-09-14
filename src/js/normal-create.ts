import path from "path";
import { generateAndSaveWallet, StoredWallet, toHex } from "./utils";


const WALLET_FILE = path.resolve(process.cwd(), "data/wallet-normal.json");
console.log(WALLET_FILE)

async function main() {
    const stored = await generateAndSaveWallet(WALLET_FILE);
    console.log(`Saved wallet to ${WALLET_FILE}`);
    console.log(`Address: ${stored.address}`);
}

main()
    .catch(console.error)
    .finally(() => process.exit(0))

