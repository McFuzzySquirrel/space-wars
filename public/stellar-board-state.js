export const stellarWorlds = [
  { name: 'Endor', color: 0x84cc9d, position: [-6.1, -3.4], spin: .09 },
  { name: 'Hermes', color: 0xe9b57d, position: [1, -5], spin: .064 },
  { name: 'Arak', color: 0xe595aa, position: [8.6, 2.4], spin: .12 },
  { name: 'Gem', color: 0xafa3ef, position: [-3.6, 10.1], spin: .052 },
];

export function getStellarWorlds(match, seats) {
  const activeId = match?.stage === 'finished' ? null : match?.currentTurn || match?.choosing;
  return stellarWorlds.map((world) => {
    const player = match?.players.find((entry) => entry.planet === world.name);
    const seat = seats?.find((entry) => entry.id === player?.id);
    const active = !!player && !player.forfeited && player.id === activeId;
    return {
      ...world,
      owner: player ? seat?.name || 'Unknown Player' : 'Unclaimed',
      status: player?.forfeited ? 'Eliminated' : active
        ? match.choosing === player.id ? 'Choosing a Planet' : 'Current Turn'
        : player ? 'Waiting' : 'Unclaimed',
      life: player && !player.forfeited ? player.life : null,
      defense: player && !player.forfeited ? player.defense : null,
      structures: player && !player.forfeited ? player.buildLocations.flatMap((name, index) =>
        [name, player.coveredBuildLocations?.[index]].filter(Boolean)) : [],
      sites: player && !player.forfeited ? player.buildLocations.map((name, index) => ({
        structure: name,
        covered: player.coveredBuildLocations?.[index] || null,
      })) : [],
      protected: !!player && !player.forfeited &&
        (player.shielded || player.buildLocations.some((name, index) =>
          [name, player.coveredBuildLocations?.[index]].some((structure) =>
            structure === 'Ablative Plating' || structure === 'Deflector Array'))),
    };
  });
}
