export function endTurnState(match, connected) {
  const own = match?.players.find((player) => player.id === match.viewerId && !player.forfeited);
  if (!own) return { enabled: false, reason: 'A living Seat is required to end a Turn.' };
  if (match.stage === 'finished') return { enabled: false, reason: 'This Match has finished.' };
  if (match.stage !== 'ready') return { enabled: false, reason: 'Complete Planet selection before taking Turns.' };
  if (!connected) return { enabled: false, reason: 'Reconnect to end your Turn.' };
  if (match.paused) return { enabled: false, reason: 'The Match is paused for a disconnected Player.' };
  if (match.currentTurn !== match.viewerId) return { enabled: false, reason: 'End Turn becomes available on your Turn.' };
  if (match.defenseChoice) return { enabled: false, reason: 'Resolve the required Defense choice first.' };
  if (match.surveyCandidates?.length) return { enabled: false, reason: 'Choose your Survey Array card first.' };
  if (!match.turnStarted) return { enabled: false, reason: 'Your Turn is still starting.' };
  if (!match.mainActionTaken) return { enabled: false, reason: 'Take one Main action before ending your Turn.' };
  return { enabled: true, reason: 'Main action complete. End your Turn when ready; optional trades remain available.' };
}
