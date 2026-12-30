// The server's terse refusals, reworded to say why.
const reasons: Record<string, string> = {
  "Waypoint pending":
    "The game is still setting the previous destination. Try again in a moment",
  "Game command pending":
    "The game is still setting the previous destination. Try again in a moment",
  "Cannot stage waypoint": "The destination could not be passed to the game mod",
  "Cannot queue waypoint": "The destination could not be passed to the game mod",
  "Game did not confirm the marker":
    "The game did not place the marker. Try again",
  "No marker confirmation from game":
    "The game mod did not answer, so the marker may not be set",
  "No road elevation": "There is no road near that point",
  "Outside Jeju": "That point is outside Jeju",
};

// Turns a thrown value into one readable sentence for the toast.
export function sentence(error: unknown) {
  // fetch() rejects with a TypeError when the request never reached the server.
  if (error instanceof TypeError)
    return "Companion unreachable. Check that it is running on the PC.";
  const raw = (error instanceof Error ? error.message : String(error)).trim();
  const text = reasons[raw] ?? raw;
  if (!text) return "Something went wrong.";
  return text[0].toUpperCase() + text.slice(1) + (/[.!?…]$/.test(text) ? "" : ".");
}
