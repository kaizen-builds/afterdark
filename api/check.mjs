// Vercel serves this at /api/check. A timer calls it every few minutes with a password.
// Settings: CHECK_TOKEN (the password) and CHECKER_KEY (a wallet with only a little test BNB).
import { check } from "../web/scripts/vercel.mjs";

export const GET = check, POST = check;
