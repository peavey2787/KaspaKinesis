/**
 * Step-by-step instruction copy for the live lobby two-peer test.
 * Used by dashboard.html to show role- and state-specific instructions.
 *
 * @param {string} role - "host" | "joiner"
 * @param {string} state - Lobby state: IDLE, JOINING, HOSTING, MEMBER, CLOSED
 * @param {boolean} [ready] - Whether the engine is initialized and ready
 * @returns {string} Instruction text for the current step
 */
export function getInstructions(role, state, ready = false) {
  if (!ready) {
    return (
      "1. Select your role (Host or Joiner) above.\n" +
      "2. Load wallets (dropdown), enter password, and click Initialize.\n" +
      "3. After init, fund both wallets using the address and faucet link below."
    );
  }

  const roleLower = (role || "host").toLowerCase();
  const s = (state || "IDLE").toUpperCase();

  if (roleLower === "host") {
    switch (s) {
      case "IDLE":
        return (
          "1. Fund both wallets (Host and Joiner) if not already done.\n" +
          "2. Click Create Lobby below.\n" +
          "3. Copy the join code and share it with the Joiner (e.g. paste in chat or second device)."
        );
      case "HOSTING":
        return (
          "4. Wait for the Joiner to join. You should see them in the member list.\n" +
          "5. Send a message in Lobby chat and confirm the other peer sees it in the log.\n" +
          "6. Optionally click Send 10x to test rapid messages.\n" +
          "7. When done, click Leave Lobby (or Close Lobby) to end the test."
        );
      default:
        return "Follow the steps above. Use Leave Lobby or Close Lobby when done.";
    }
  }

  if (roleLower === "joiner") {
    switch (s) {
      case "IDLE":
        return (
          "1. Fund both wallets if not already done.\n" +
          "2. Paste the join code from the Host into the input below and click Join Lobby."
        );
      case "JOINING":
        return "3. Wait for \"In Lobby\" (may take a few seconds).";
      case "MEMBER":
        return (
          "4. You are in the lobby. Send a message in Lobby chat and confirm the Host sees it in the log.\n" +
          "5. Optionally click Send 10x to test rapid messages.\n" +
          "6. To test re-join: click Leave Lobby, paste the same join code again and click Join Lobby.\n" +
          "7. When done, click Leave Lobby."
        );
      default:
        return "Follow the steps above. Paste join code and click Join Lobby.";
    }
  }

  return "Select Host or Joiner and follow the steps above.";
}
