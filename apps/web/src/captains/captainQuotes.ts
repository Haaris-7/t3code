import type { CaptainProfile } from "@t3tools/contracts";
import type { useGT } from "gt-react";

export function readCaptainQuotes(
  text: string,
  peers: readonly CaptainProfile[],
  gt: ReturnType<typeof useGT>,
) {
  const quotes = [];
  let start = 0;
  while (start < text.length) {
    const split = text.indexOf("\n\n", start);
    if (split < 0) break;
    const headerEnd = text.indexOf("\n", start);
    if (headerEnd === split) break;
    const from = text.slice(start, headerEnd);
    const sender = peers.find((peer) => gt`From ${{ name: peer.name }}` === from);
    if (!sender) break;
    const lines = text.slice(headerEnd + 1, split).split("\n");
    if (!lines.every((line) => line.startsWith("> "))) break;
    const end = split + 2;
    quotes.push({ sender, from, start, end, quote: text.slice(start, end) });
    start = end;
  }
  return quotes;
}
