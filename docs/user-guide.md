# User Guide

## Who This Is For

This guide is for players and the person hosting a two-to-four-player Space Wars Match. The Host runs the game on a computer; everyone plays in a browser on the same local network.

## Before You Begin

The Host needs Node.js 20 or newer and the project dependencies installed, or a built Podman image. Players need a browser and network access to the host computer. See the [administrator guide](admin-guide.md) for setup and firewall guidance.

## Sign In and First Use

There are no persistent accounts. The Host starts the server with `npm start`, opens the private host-only localhost URL printed in the terminal, and shares a LAN URL or QR code from the Lobby. Do not share the host-only URL.

To play and manage the game on another device, the Host opens **Move host controls to another device** under Host controls and scans the private QR code or opens its link on that device. Use a reachable address on the same trusted network. The new device reclaims the Host Seat; the original player connection is replaced, but any open Host controls remain authorized until the host restarts. The host computer must stay running.

Open a shared LAN URL, enter a display name, and select **Request a Seat**. The Host approves or rejects the request. Names must be nonempty and unique ignoring case. After approval, keep your reconnect code private: someone with your name and code can take over your Seat. Your browser also stores the identity locally.

The Host has a Seat automatically and can change its name in the Lobby. A disconnected player keeps their Lobby Seat until the Host removes it. Rejected players can request again.

## Main Workflows

Select **How to play** in the Lobby or command table for a quick rules and controls reference.

1. The Host starts the Match when two to four seated players are connected. The roster then locks.
2. Players choose distinct Planets in the randomized order shown. Review the ability cards before choosing; the battlefield and **Planet abilities** reference show abilities during play.
3. On your Turn, choose a Main action: draw, exchange a Resource card, build, salvage, attack, or complete an eligible Structure trade. Available controls and card details explain the current choices and costs. You may play at most one Power card before your Main action. End the Turn after taking your Main action.
4. Select a card in your hand or the illustrated Structure supply to inspect it. Structures you cannot afford are grayed out but can still be inspected; their details show what you need. Select your Planet's sites for building or salvage, or use the action controls. When building, choose an affordable Structure and an empty site: the required Resource cards are selected automatically, and the required Space credits are prefilled. You may spend more credits if you wish; overpayment is spent. Attacks offer legal targets and, where applicable, a target site.
5. To trade, open **Request trade**, specify cards and/or Space credits and any Structure sites, and submit. Nothing transfers until the recipient accepts. Structure transfers require a valid open destination and the proposer's unused Main action.

The last remaining Planet wins. Forfeiting a Seat permanently eliminates it; it cannot be reclaimed or replaced in that Match.

### Watch a Match

Anyone on the trusted network can open the shared player URL and select **Watch battle** without requesting a Seat. The stellar map shows all four worlds around the sun, with missile trajectories, confirmed impacts and redirections. Telemetry follows the active Player automatically as Turns change; select any Planet to inspect it until the next Turn. Installation icons appear around each Planet's rim, and a blue field marks an installed Ablative Plating or Deflector Array, or an active Shield Power card. These defenses have different effects; see the installation details for their rules. Player readouts show the Turn order; unclaimed and eliminated worlds remain identifiable. Map positions are a diagram, not a measure of Attack range.

Pending missiles remain visible as dashed routes and in the incoming/outgoing readout, including after reconnecting; past animations are not replayed. Players can switch back to the command table without losing their Seat. The map has no action controls or private hand information. Connection, pause and winner status remain visible, and **Skip animations** or reduced-motion settings disable visual effects without hiding state or the text feed.

Ending your Turn automatically opens the stellar map after the Host confirms the Turn has advanced. You can return to the command table at any time, including to trade. When your next Turn arrives, the map announces it and the return button invites you to continue; it does not switch views until you choose to return.

Structure supply cards show the title, illustration and compact icon-and-number costs for Metal, Energy, Crystal and Space credits. Select a Structure for full rules and payment details; its tooltip also shows remaining supply and affordability.

## Offline and Reconnect Behavior

After dependencies are installed, hosting and playing do not require internet access; the LAN and host must remain available. A disconnected Seat is retained, and the Match waits when its player is needed. During Planet selection it waits for disconnected players.

Reopen the game to reconnect. If the browser does not restore your identity, open **Already have a seat?** and enter your display name and reconnect code. A successful reclaim replaces any previous connection to that Seat. If you lose your code, ask the Host to verify your identity outside the game, reset the code, and send the replacement privately.

After a host restart, the Host must explicitly load the saved Match. Reclaim your Seat with its existing name and code, or the replacement code if it was reset. Gameplay after the last completed-Turn checkpoint is rolled back; persisted Seat forfeits and code resets remain.

## Statuses and Notifications

The Lobby shows connection and roster status, pending requests, and launch readiness. The command table shows whose Turn it is, available actions, errors, and the winner when decided. The battle feed shows live events since connecting; it is not saved or replayed after reconnecting.

## Attachments or Other Data

The game has no player-upload workflow. Match saves stay on the host computer; see [storage and backups](admin-guide.md#storage-and-backups).

## Accessibility and Mobile Use

The interface supports desktop and mobile layouts, labeled controls, keyboard-operable buttons and forms, and status announcements. Planet artwork has ambient and game-event animations. **Skip animations** disables these effects; the browser's reduced-motion preference is also respected. Tips can be dismissed and that preference is remembered on the device.

## Privacy and Data Handling

Your hand and private draws are not shown to other players. Relevant trade details are visible to the participants. Display names and public gameplay are shared in the Match; the Host's save files contain Seat codes and serialized Match data. Reconnect codes are also stored in the browser's local storage, so protect shared devices and do not share screenshots containing codes. The private Host link and QR code grant Host control and must not be shared with other players; connections are unencrypted.

## Troubleshooting

- **Cannot connect:** Check that the host is running, both devices are on the same LAN, the chosen address is reachable, and the host firewall allows its port. Some networks isolate clients.
- **Cannot start:** All reserved Seats must be connected and there must be two to four players.
- **Cannot reclaim:** Check the name and current code. A reset invalidates the old code; a forfeited Seat cannot be reclaimed.
- **Match is waiting:** Reconnect the needed player, or discuss forfeiting an abandoned Seat with the Host. Forfeiture is permanent.
- **Saving failed:** Stop attempting actions; the Host should restart and load the last recoverable Match as described in the [administrator guide](admin-guide.md#recovery-and-support).

## Getting Help

For non-sensitive problems, use the [issue tracker](https://github.com/McFuzzySquirrel/space-wars/issues). Do not post host-only URLs, reconnect codes, or save contents.
