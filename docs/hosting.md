# Hosting a local Lobby

Install Node.js 20 or newer. From this directory, run `npm install` once to
install dependencies, then start the host with:

```sh
npm start
```

Open the localhost URL printed in the terminal on the host computer. Share one
of the printed LAN URLs or QR codes with another device on the same network;
the Lobby also displays them. If several addresses are listed, use the one
reachable from the other device. Both browsers show the number of connected
browsers as reported by the host. Connections are not yet Seats.

After dependencies are installed, hosting and joining do not use the internet.
If another device cannot connect, check that both devices are on the same LAN,
that the host firewall allows inbound TCP connections on port 3000, and that
the network does not isolate clients. Set the `PORT` environment variable before
starting to use another port. Stop the host with Ctrl+C.
