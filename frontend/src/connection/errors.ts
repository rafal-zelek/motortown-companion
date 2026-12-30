// Turns a thrown value into one readable sentence for the toast.
export function sentence(error: unknown) {
  // fetch() rejects with a TypeError when the request never reached the server.
  if (error instanceof TypeError)
    return "Companion unreachable. Check that it is running on the PC.";
  const text = (error instanceof Error ? error.message : String(error)).trim();
  if (!text) return "Something went wrong.";
  return text[0].toUpperCase() + text.slice(1) + (/[.!?…]$/.test(text) ? "" : ".");
}
