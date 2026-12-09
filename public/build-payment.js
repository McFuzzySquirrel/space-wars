export function buildPayment(design, hand) {
  const indices = [];
  const missing = [];
  for (const [resource, count] of Object.entries(design.cost)) {
    const matches = hand.resources.flatMap((card, index) => card === resource ? [index] : []);
    indices.push(...matches.slice(0, count));
    if (matches.length < count) missing.push(`${count - matches.length} ${resource}`);
  }
  const credits = design.buildCredits ?? design.credits;
  const creditsMissing = Math.max(0, credits - hand.credits);
  return { indices, missing, credits, creditsMissing, affordable: !missing.length && !creditsMissing };
}
