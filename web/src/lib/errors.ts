// Wallet, network and contract errors in one plain sentence.
import { BaseError, ContractFunctionRevertedError, decodeErrorResult, UserRejectedRequestError } from "viem";
import { APP_ABI, PRICE_ABI } from "./chain.ts";

const NAMED: Record<string, string> = {
  AlreadyChecked: "This order was already checked at the current price. Wait for Chainlink's next price.",
  StalePrice: "Chainlink has not posted a price for over 3 hours, so checks are paused. Your coins are safe.",
  WrongFeed: "Chainlink changed the nodes that sign its price, so this one could not be used. Your coins are safe.",
  WrongSignatures: "Chainlink's signatures on this price did not match, so it was refused. Try again.",
  BadPrice: "The price feed gave no usable price. Your coins are safe.",
  WrongState: "Someone else did this step first, maybe our checker. The page will catch up in a few seconds.",
  NotOwner: "Only the wallet that placed this order can do that.",
};
const PLAIN: [RegExp, string][] = [
  [/provider ?not ?found|connector ?not ?found/i, "No wallet was found in this browser."],
  [/user (rejected|denied|cancell?ed)|rejected the request|request rejected/i, "You said no in your wallet. Nothing was sent."],
  [/transport request timed out/i, "Your wallet did not answer in time. If you said yes on your phone, wait a minute and look at your orders before you try again."],
  [/already pending|resource unavailable/i, "Your wallet already has a request open. Answer that one first."],
  [/insufficient funds|exceeds the balance|gas required exceeds/i, "Your wallet needs a little test BNB for the network fee."],
  [/chain mismatch|does not match the target chain|chain not configured|unrecognized chain/i, "Your wallet is on another network. Switch to BNB Chain testnet."],
  [/failed to fetch|http request failed|timed? ?out|took too long|too many requests|\b429\b|network ?error/i, "The network did not answer. Wait a moment, then try again."],
  [/DelegationExpiryUnchanged/i, "It is already shared until then. Pick another end date to change it."],
  [/DelegationNotFound|DelegationExpired/i, "These orders are not shared with this wallet any more."],
  [/DelegationNotPropagated/i, "Zama has not seen the permission yet. Wait a minute, then try again."],
  [/DelegationCooldown/i, "You just changed this permission. Wait a few seconds, then try again."],
  [/nonce/i, "Your wallet has another transaction waiting. Let it finish, then try again."],
];
const nameIn = (text: string) => {
  for (const hex of text.match(/0x[0-9a-fA-F]{8,}/g) ?? [])
    try { return decodeErrorResult({ abi: [...APP_ABI, ...PRICE_ABI], data: hex as `0x${string}` }).errorName; } catch { /* not ours */ }
  return Object.keys(NAMED).find((n) => new RegExp(`\\b${n}\\b`).test(text));
};

export function explain(e: unknown): string {
  // Zama's SDK wraps the wallet's own error, so look inside for a "no" first.
  for (let x = e as { cause?: unknown; code?: number; name?: string } | null | undefined, n = 0; x && n < 8; x = x.cause as typeof x, n++)
    if (x.code === 4001 || x.name === "UserRejectedRequestError") return PLAIN[1]![1];
  if (e instanceof BaseError && e.walk((x) => x instanceof UserRejectedRequestError)) return PLAIN[1]![1];
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError);
    const n = r instanceof ContractFunctionRevertedError ? r.data?.errorName : undefined;
    if (n && NAMED[n]) return NAMED[n];
  }
  if ((e as { code?: number } | null)?.code === 4001) return PLAIN[1]![1];
  const text = e instanceof BaseError ? `${e.name} ${e.shortMessage} ${e.details ?? ""} ${e.message}` : `${(e as Error | null)?.name ?? ""} ${(e as Error | null)?.message ?? e}`;
  const n = nameIn(text);
  if (n && NAMED[n]) return NAMED[n];
  return PLAIN.find(([re]) => re.test(text))?.[1] ?? (e instanceof BaseError ? e.shortMessage : (e as Error | null)?.message || text.trim()).split("\n")[0]!;
}
