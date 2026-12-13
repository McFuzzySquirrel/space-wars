# Hosting a local Lobby

Install Node.js 20 or newer. From this directory, run `npm install` once to
install dependencies, then start the host with:

```sh
npm start
```

Alternatively, install the repository's CLI globally using `npm install --global .`,
then run `space-wars setup`. It builds and starts Podman, asks for a host password,
and leaves the server running when the terminal closes. Open the ordinary player
URL to unlock Host controls. See the [Podman instructions](admin-guide.md#podman)
for IP/URL and port options, supported-platform prerequisites, and lifecycle commands.

For direct Node hosting, open the **host-only** localhost link printed in the
terminal on the host computer. Keep that link private: it grants access to the separate Host
controls. The Host is automatically assigned a Seat and can change the
default name `Host` in the Lobby.
To play and manage the game from another device on the same trusted network,
open **Move host controls to another device** under Host controls and scan the
private QR code or open its link on that device. This reclaims the Host Seat
there if it is still reserved; the host computer must keep running. Anyone with the private link can
manage the game, and connections are unencrypted. Do not share that link or
QR code with other players. Restarting the host invalidates old host links.
Share a LAN URL or QR code (not the host-only link) with other devices on the
same network. If several addresses are listed, use one reachable from the
other device. **Copy invite link** copies only the player address for pasting into
your own messaging app. If the browser blocks clipboard access, select and copy
the displayed address manually. Never include a host password or private link.

Password-enabled servers let anyone with the password unlock Host controls from
the default URL, including after several days or a device change. Multiple
controllers remain authorized, but there is at most one Host Seat. Use **New game /
return to Lobby** and confirm to start again without restarting the server.
Everyone gets a fresh Seat; existing saves stay available for explicit recovery.
Browser disconnects preserve live state; server restarts still use checkpoint recovery.

Human players request Seats by name; the Host approves or rejects each request.
Names are trimmed and must be unique without regard to case. A rejected
Player can request again. Each approved Player should keep their private
reconnect code. The browser also saves it locally for reconnecting; anyone
with the name and code can reclaim that Seat, replacing its prior connection.
Disconnected Lobby Players keep their Seats until the Host removes them.

The Host can fill open Seats with up to three computer players using
**Computer players** and **Set computer players**. The Host can start with two
to four human or computer Players when all human Players are connected.
Starting locks the roster and randomizes the Turn order. The Lobby shows
connected and open seats and tells the Host when the crew is ready. Players
choose distinct Planets in that order; computers choose automatically.
Selection pauses if a remaining human Player disconnects and resumes on
reconnection. A Player or the Host can permanently forfeit a Seat during
selection. If only one Player remains, that Player wins immediately.
Anyone with the shared LAN link can select **Watch battle** without occupying a
Seat. Players can switch between this public view and the command table.
Planet selection shows each ability and whether the Planet is available; your
own Planet's ability remains visible on the battlefield. The Planet abilities
section contains a reference for all Planets.

Once selection is complete, the first Player draws their Turn-start cards.
Select a card in your hand or the Structure supply to inspect its rules and
cost. Power cards can be played from their detail view. Select your Planet's
sites to build or salvage, or select an in-range opponent and target site when
attacking; the action controls also provide selection alternatives.
Dismissible tips are remembered on the current device. Use **Skip animations**
to disable match effects; the browser's reduced-motion preference is also
respected. Use **Exit session** to release a Lobby Seat or, during a Match,
leave with a saved reconnect code or permanently forfeit. Exiting clears this
browser's Seat identity and this tab's Host access; it does not stop the
server. A Host who releases their Lobby Seat can later sign in and choose
**Join the Lobby as Host** if there is room. The public battle chronicle is available on reconnect and in the
Lobby after a Match while the host remains running. Starting another Match,
loading a save, or stopping the server clears it; a loaded Match begins an
incomplete chronicle. Other Players cannot see your private card draws or trade
details.
Use the action controls to build, Salvage, exchange a Resource card, draw instead,
use a Greenhouse, attack, or propose a trade. You may play at most one Power card
before your Main action. Computer players take Turns automatically and decline
trade proposals. Space credit draws add their printed value to a fungible
balance; drawn cards return to the credit discard pile.
When building, the required Resource cards are selected automatically and the
required Space credits are prefilled; any overpayment is spent. Paid Resource
cards remain with the Structure until it leaves play. On Salvage, choose the
refunded cards from that payment; the rest
enter the Resource/Power discard pile. Recycling Centres add one Resource
refund each, capped at the original payment. Trade
proposals stay pending until the recipient accepts, and Structure transfers
carry their paid Resource cards, require an open destination and the proposer's
unused Main action. Regular card and credit trades do not use a Main action.
End the Turn after taking a Main action. Survey Array
choices are private. Attacks and Planet-specific abilities are available
according to their in-game rules. When an Arak strike succeeds and the actual
target has a Defense, Arak's Player chooses which Defense to ignore after any
redirection. The Match waits for that choice, including after a reconnect.
If the attacker has been eliminated, the strike resolves without that bypass.

A disconnected Match Player keeps their Seat; the Match waits when their Turn
arrives. If a code is lost, the Host should verify the Player's identity
outside the game, reset the code in Host controls, and share the new code
privately. The old code stops working immediately. Host controls use their own
connection and remain available if the Host's Player connection disconnects.
Stopping the host notifies connected Players. Matches are saved on the host
computer in `~/.space-wars/saves`. After restarting, open Host controls and
explicitly select a saved Match; the host never loads one automatically.
The Host can rename its label. Players reclaim their Seats using the same
names and codes. Gameplay since the last completed Turn is rolled back, while
Seat forfeits and code resets are retained.

After dependencies are installed, hosting and joining do not use the internet.
If another device cannot connect, check that both devices are on the same LAN,
that the host firewall allows inbound TCP connections on port 3000, and that
the network does not isolate clients. Set the `PORT` environment variable before
starting to use another port. Stop the host with Ctrl+C.
