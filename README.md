# Afterdark

**A stop-loss and a take-profit in one order, hidden until it sells.**

![Afterdark](web/public/og.png)

A stop-loss sells your coin if the price falls too far. A take-profit sells it if the price rises high enough.
On a public blockchain, others can see both and trade against you. Afterdark encrypts both prices and the
amount in your browser with [Zama FHE](https://docs.zama.org/protocol). The contract compares them with the
Chainlink price without opening them. Whichever price is reached first sells the coins.

BNB Chain testnet only. Test money only. Unaudited.

## How it works

1. **Set your prices.** `place` stores a stop-loss price, a take-profit price and an amount, all encrypted, and
   locks your coins. If you use only one price, the other is sent as an encrypted value that never sells, so
   nobody can tell.
2. **It is checked in secret.** When Chainlink has a new price, anyone can call `check`. The contract computes
   `select(or(stop reached, profit reached), amount, 0)` on encrypted values.
3. **It sells for you.** Zama's network decrypts that single number. `0` means not yet. Anything else is the amount,
   and `resolve` sells it on PancakeSwap. The dollars go back to the owner as a private balance.

The two prices are never sent for public decryption.

## What is private and what is not

| | Waiting | After it sells |
| --- | --- | --- |
| Stop-loss price | Encrypted | Encrypted. If it was reached, anyone can tell it was between the last two checks |
| Take-profit price | Encrypted | Encrypted. The same applies |
| Your amount | Encrypted | Public |
| Whether you set one price or both | Encrypted | Encrypted |
| Which price was reached | | Often easy to guess from the market |
| Dollars received | | Public |
| Address, coin, that an order exists | Public | Public |

Coins are visible when you first move them into the private balance. A small number of users makes guessing easier.

## Where the Zama SDK is used

| Step | Call | File |
| --- | --- | --- |
| Encrypt the two prices and the amount in the browser | `sdk.encrypt` | [`web/src/app/Ticket.tsx`](web/src/app/Ticket.tsx) |
| Let only the owner read their orders and balance | `sdk.permits.grantPermit`, `sdk.decryption.decryptValues` | [`web/src/app/use.tsx`](web/src/app/use.tsx) |
| Get the signed answer to a check: wait or sell | `sdk.decryption.decryptPublicValues` | [`web/src/app/Orders.tsx`](web/src/app/Orders.tsx) |
| The same steps in the testnet script | `@zama-fhe/sdk` for Node | [`web/scripts/run-order.mjs`](web/scripts/run-order.mjs) |

The contract uses `@fhevm/solidity` for the comparison and OpenZeppelin's ERC-7984 for private balances.

## Contracts on BNB Chain testnet

| Coin | Afterdark |
| --- | --- |
| BTC | [`0x77154eaedfd682b787feeab5c621368a09f28375`](https://testnet.bscscan.com/address/0x77154eaedfd682b787feeab5c621368a09f28375) |
| BNB | [`0x238690791925aec66e5c317d37e0dcec4edda772`](https://testnet.bscscan.com/address/0x238690791925aec66e5c317d37e0dcec4edda772) |
| ETH | [`0xbe476248a84b3247ae2042135c4f93c2593e976d`](https://testnet.bscscan.com/address/0xbe476248a84b3247ae2042135c4f93c2593e976d) |

There is no owner, no pause and no upgrade. The other addresses are in
[`contracts/deployments/bsc-testnet.json`](contracts/deployments/bsc-testnet.json).

## Proof

For each coin we placed three orders, each with a hidden stop-loss and a hidden take-profit. A second wallet
ran the checks, then tried to decrypt the hidden prices and was refused.

| Coin | No price reached | Stop-loss reached | Take-profit reached | Check to sale |
| --- | --- | --- | --- | --- |
| BTC | [waited](https://testnet.bscscan.com/tx/0xc20ace52ab7bb9a229ff3517d6a381e3673e2d1e88628847ae5412333fc17349) | [sold 0.5 for $22,923.85](https://testnet.bscscan.com/tx/0x2e8b05452a45be2757150a3d424aa2a0c50dff080a62c642894c4d68383088f5) | [sold 0.25 for $11,594.67](https://testnet.bscscan.com/tx/0xeb8a5a8686d91410edde52ff98d7fe92773db9e4e558ffa4295c64a3f29b6851) | 9.6 s, 9.1 s |
| BNB | [waited](https://testnet.bscscan.com/tx/0x0f3760ac34a6f5b1f902f1b488139725a8a479f52855b5353bac128ed921a3b9) | [sold 0.5 for $225.69](https://testnet.bscscan.com/tx/0x3a19b0361416b54248209caa70322217a707eb0222c215b7a1a760760a549107) | [sold 0.25 for $112.86](https://testnet.bscscan.com/tx/0xedd0d0e219a92a65a1cf4d61fb08fdacfec19b20abb0e1a8e58e1c4be5492026) | 9.6 s, 9.4 s |
| ETH | [waited](https://testnet.bscscan.com/tx/0xab32a92cc813e9845fab2211b1e4c7d73d16e0fdab45370d4181770bd9d6b284) | [sold 0.5 for $761.47](https://testnet.bscscan.com/tx/0xf76efa1f4751cf2c282b4de5ab4d70c13c77231bc57dc3dbc1261c71afc5d617) | [sold 0.25 for $380.88](https://testnet.bscscan.com/tx/0x0d7133c1dd20a66b8cd65eea0d50404fc2d59f9e71dd3a00c595e3817c31eb60) | 9.5 s, 8.8 s |

The selling orders were set 4% past the market, so one price was already reached when they were placed. They do
not show a real market move. Every step is in `contracts/deployments/order-run-*.json`.

## Limits

- An order sells only after a check. The checker below runs on a schedule, and anyone can press "Check price" in the app. Between checks, a price can come and go unseen.
- Each order is checked at most once per Chainlink price. On testnet that can be more than an hour apart.
- The test coins and the PancakeSwap pools are ours. A helper contract moves the pool to the Chainlink price before a sale.
- A sale is refused if it would pay less than 97% of the Chainlink price. The owner can retry or cancel and get the coins back.
- Zama's network holds the decryption key in pieces. You trust that network, not us.

## The checker

`npm run checker` in `web` does one round: it checks every waiting order that a new high or low could reach, brings
back Zama's answer, and sells what was reached. It uses only functions anyone may call, so its wallet has no
special rights and holds only test BNB for fees.

In one testnet run it checked 6 waiting orders, [sold the one that was reached](https://testnet.bscscan.com/tx/0xe7c02a094aa8e7c8e7c6a0c7b0c565d3e111994073364eb5352c46726b73af33)
and left the other 5 waiting, in 41 seconds. That order was placed with its stop-loss already reached.

[`.github/workflows/checker.yml`](.github/workflows/checker.yml) runs it every few minutes once the repository has a
`CHECKER_KEY` secret. GitHub can start scheduled runs late.

## Run it

```
cd contracts && npm ci && npx hardhat test
cd web && npm ci && npm test && npm run dev
```

| Folder | What is in it |
| --- | --- |
| [`contracts/contracts/Afterdark.sol`](contracts/contracts/Afterdark.sol) | The order contract |
| [`contracts/test/Afterdark.ts`](contracts/test/Afterdark.ts) | Its tests |
| [`web/src/site`](web/src/site) | The website |
| [`web/src/app`](web/src/app) | The app |
| [`web/scripts`](web/scripts) | Deployment and the testnet order run |

Built for the BNB Privacy Hackathon, Zama track. Apache 2.0.
