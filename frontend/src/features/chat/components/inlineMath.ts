export interface UnclosedInlineMath {
  prefix: string;
  expression: string;
}

export function splitUnclosedInlineMath(span: string): UnclosedInlineMath | null {
  let codeSpanOpen = false;
  let parenMathStart = -1;
  let dollarMathStart = -1;
  for (let index = 0; index < span.length; index += 1) {
    if (span[index] === "`") {
      codeSpanOpen = !codeSpanOpen;
      continue;
    }
    if (codeSpanOpen) continue;
    if (span.startsWith("\\(", index)) {
      if (dollarMathStart < 0) parenMathStart = index;
      index += 1;
    } else if (span.startsWith("\\)", index) && parenMathStart >= 0) {
      parenMathStart = -1;
      index += 1;
    } else if (span[index] === "$" && parenMathStart < 0) {
      // Ignore escaped \$ and display math $$
      if (index > 0 && span[index - 1] === "\\") continue;
      if (span[index + 1] === "$") {
        index += 1;
        continue;
      }
      if (dollarMathStart >= 0) {
        // Closing $ cannot be preceded by whitespace
        if (index > dollarMathStart + 1 && !/\s/.test(span[index - 1] ?? "")) {
          dollarMathStart = -1;
        }
      } else {
        const prevChar = index > 0 ? span[index - 1]! : "";
        const nextChar = span[index + 1] ?? "";
        const afterDollar = span.slice(index + 1);
        // "$5", "$20/month", "$5-10", "$3M"; but not "$2x" or "$10^5".
        const looksLikeCurrency = /^\d[\d,.]*[KMBT]?(?:\s|$|[,.;:!?)\]/%"'*–—-])/i.test(
          afterDollar
        );
        if (
          nextChar &&
          !/\s/.test(nextChar) &&
          !/[A-Za-z0-9]/.test(prevChar) &&
          !looksLikeCurrency
        ) {
          dollarMathStart = index;
        }
      }
    }
  }
  if (parenMathStart >= 0) {
    return { prefix: span.slice(0, parenMathStart), expression: span.slice(parenMathStart + 2) };
  }
  if (dollarMathStart >= 0) {
    return { prefix: span.slice(0, dollarMathStart), expression: span.slice(dollarMathStart + 1) };
  }
  return null;
}
